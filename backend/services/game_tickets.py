"""
Daily start tickets for Puzzle Rush and Tug of War.

Both games run client-side from public packs, so the server caps them at the
start: the client asks for a ticket before a game begins and the backend books
the start in `game_daily_starts` (migration 060), keyed (user, game, Almaty
date). Students on the Chess Empire `school` plan get SCHOOL_DAILY_STARTS per
game per Almaty day (UTC+5, reset at Almaty midnight); everyone else is
unlimited (starts are still booked). A frozen/expired member without a
personal subscription is refused, like every other gated route.

Plan resolution mirrors the frontend (`subscription-tier.ts`): a user is on
the school plan when they hold a verified, unexpired `chess_empire` link and NO
active personal subscription — VIP or any paid plan wins over school. A
verified Chess Empire coach (`role = 'coach'`) is never on the school plan:
every CE coach is unlimited (Alex, 2026-12-09).

The plan and membership are read fresh on every ticket (never cached): a ticket
is one request per game, and a thaw must apply at once. Counters are never
reset on freeze/thaw.

Fail-open: if the lookup or the claim RPC fails (Supabase down, migration 060
not applied yet) the start is allowed and the failure logged, so an outage
never locks students out of a game.
"""

import logging
from datetime import date, datetime, time, timedelta, timezone

from utils.auth import (
    _has_active_personal_subscription,
    _member_row_state,
    _membership_supabase,
    _MEMBER_SOURCES,
    _pick_primary_membership_state,
)

logger = logging.getLogger(__name__)

GAMES = ('puzzle_rush', 'tug_of_war')
SCHOOL_DAILY_STARTS = 3
ALMATY = timezone(timedelta(hours=5))
CLAIM_RPC = 'claim_game_start'


class TicketError(Exception):
    def __init__(self, code: str, status: int, **payload):
        super().__init__(code)
        self.code = code
        self.status = status
        self.payload = payload


def almaty_date(now: datetime) -> date:
    """The Almaty calendar day (UTC+5) of an aware datetime."""
    return now.astimezone(ALMATY).date()


def next_almaty_midnight(now: datetime) -> datetime:
    """The next Almaty midnight as an aware UTC datetime — when the day's starts reset."""
    day = almaty_date(now) + timedelta(days=1)
    return datetime.combine(day, time(0), tzinfo=ALMATY).astimezone(timezone.utc)


def resolve_plan(supabase, user_id: str) -> dict:
    """{'restricted': bool, 'reason': str|None, 'school': bool} for a user, read fresh."""
    res = (
        supabase.table('organization_members')
        .select('external_student_id, link_status, access_expires_at, external_source, role')
        .eq('user_id', user_id)
        .in_('external_source', list(_MEMBER_SOURCES))
        .order('id', desc=False)
        .execute()
    )
    rows = res.data or []
    states = [_member_row_state(r) for r in rows]
    primary = _pick_primary_membership_state(states) if rows else 'no_link'
    sub_active = _has_active_personal_subscription(supabase, user_id)
    restricted = primary in ('frozen', 'expired') and not sub_active
    ce_links = [row for state, row in zip(states, rows)
                if state == 'verified' and row.get('external_source') == 'chess_empire']
    coach = any(row.get('role') == 'coach' for row in ce_links)
    school = bool(ce_links) and not sub_active and not coach
    return {'restricted': restricted, 'reason': primary if restricted else None, 'school': school}


def _iso(dt: datetime) -> str:
    return dt.isoformat().replace('+00:00', 'Z')


def claim_start(user_id: str, game: str, now: datetime | None = None) -> dict:
    """Book one start of `game` for `user_id`, or raise TicketError.

    Returns {'allowed': True, 'plan', 'used', 'limit', 'remaining', 'resets_at'}
    (`limit`/`remaining` None when unlimited). Raises 400 invalid_game, 403
    MEMBERSHIP_RESTRICTED, or 429 daily_limit_reached (with used/limit/resets_at).
    """
    if game not in GAMES:
        raise TicketError('invalid_game', 400)
    now = now or datetime.now(timezone.utc)
    resets_at = _iso(next_almaty_midnight(now))
    try:
        supabase = _membership_supabase()
        plan = resolve_plan(supabase, user_id)
    except Exception as exc:
        logger.warning('[tickets] plan lookup failed for %s (fail-open): %s', user_id, exc)
        return {'allowed': True, 'plan': 'standard', 'used': None, 'limit': None,
                'remaining': None, 'resets_at': resets_at}

    if plan['restricted']:
        raise TicketError('MEMBERSHIP_RESTRICTED', 403, reason=plan['reason'])

    limit = SCHOOL_DAILY_STARTS if plan['school'] else None
    plan_name = 'school' if plan['school'] else 'standard'
    try:
        rows = supabase.rpc(CLAIM_RPC, {
            'p_user_id': user_id,
            'p_game': game,
            'p_almaty_date': almaty_date(now).isoformat(),
            'p_limit': limit,
        }).execute().data
        row = rows[0] if isinstance(rows, list) else rows
        allowed, used = bool(row['allowed']), int(row['starts'])
    except Exception as exc:
        logger.warning('[tickets] %s failed for %s/%s (fail-open): %s', CLAIM_RPC, user_id, game, exc)
        return {'allowed': True, 'plan': plan_name, 'used': None, 'limit': limit,
                'remaining': None, 'resets_at': resets_at}

    if not allowed:
        raise TicketError('daily_limit_reached', 429, game=game, used=used, limit=limit,
                          resets_at=resets_at)
    return {
        'allowed': True,
        'plan': plan_name,
        'used': used,
        'limit': limit,
        'remaining': None if limit is None else max(0, limit - used),
        'resets_at': resets_at,
    }
