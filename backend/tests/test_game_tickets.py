"""School plan daily start tickets (services/game_tickets.py + POST
/api/puzzles/start-ticket): plan resolution, the 3-per-Almaty-day cap and its
reset at Almaty midnight, frozen students refused, counters kept across
freeze/thaw, guests and other plans unlimited."""

from datetime import datetime, timezone
from unittest.mock import patch

import pytest
from flask import Flask

from api.game_tickets import game_tickets_bp
from services import game_tickets
from services.game_tickets import TicketError, almaty_date, claim_start, next_almaty_midnight


class FakeDb:
    """organization_members + subscriptions + the claim_game_start RPC (same
    semantics as migration 060), all in memory."""

    def __init__(self):
        self.members = {}   # user_id -> [row]
        self.subs = {}      # user_id -> row
        self.starts = {}    # (user, game, date) -> count
        self.rpc_fails = False

    def table(self, name):
        db = self

        class Query:
            user = None

            def select(self, *_a, **_k):
                return self

            def eq(self, col, value):
                if col in ('user_id', 'clerk_user_id'):
                    self.user = value
                return self

            def in_(self, *_a, **_k):
                return self

            def order(self, *_a, **_k):
                return self

            def limit(self, *_a, **_k):
                return self

            def execute(self):
                if name == 'organization_members':
                    rows = db.members.get(self.user, [])
                else:
                    rows = [db.subs[self.user]] if self.user in db.subs else []
                return type('R', (), {'data': rows})()

        return Query()

    def rpc(self, name, params):
        db = self
        assert name == 'claim_game_start'

        class Call:
            def execute(self):
                if db.rpc_fails:
                    raise RuntimeError('function claim_game_start does not exist')
                key = (params['p_user_id'], params['p_game'], params['p_almaty_date'])
                count = db.starts.get(key, 0)
                limit = params['p_limit']
                allowed = limit is None or count < limit
                if allowed:
                    count += 1
                    db.starts[key] = count
                return type('R', (), {'data': [{'allowed': allowed, 'starts': count}]})()

        return Call()


def ce_member(link_status='verified', source='chess_empire', expires=None, role='student'):
    return {'external_student_id': 'stu-1', 'link_status': link_status,
            'access_expires_at': expires, 'external_source': source, 'role': role}


def sub(plan='monthly', status='active'):
    return {'plan_type': plan, 'status': status, 'current_period_end': '2099-01-01T00:00:00Z'}


@pytest.fixture
def db():
    fake = FakeDb()
    with patch('services.game_tickets._membership_supabase', return_value=fake):
        yield fake


# 2026-12-09 12:00 UTC = 17:00 Almaty, still Dec 9 there.
NOON = datetime(2026, 12, 9, 12, 0, tzinfo=timezone.utc)


def starts(user, game, n, now=NOON):
    out = []
    for _ in range(n):
        try:
            out.append(claim_start(user, game, now)['used'])
        except TicketError as e:
            out.append(e.code)
    return out


# ── Almaty day ──────────────────────────────────────────────────────────────

def test_almaty_day_turns_at_19_utc():
    assert str(almaty_date(datetime(2026, 12, 9, 18, 59, 59, tzinfo=timezone.utc))) == '2026-12-09'
    assert str(almaty_date(datetime(2026, 12, 9, 19, 0, tzinfo=timezone.utc))) == '2026-12-10'
    assert next_almaty_midnight(NOON) == datetime(2026, 12, 9, 19, 0, tzinfo=timezone.utc)


# ── School plan resolution ──────────────────────────────────────────────────

def test_active_ce_student_is_on_the_school_plan(db):
    db.members['u1'] = [ce_member()]
    assert claim_start('u1', 'puzzle_rush', NOON)['plan'] == 'school'


@pytest.mark.parametrize('plan', ['vip', 'monthly', 'yearly'])
def test_vip_or_personal_subscription_wins_over_school(db, plan):
    db.members['u1'] = [ce_member()]
    db.subs['u1'] = sub(plan)
    assert starts('u1', 'tug_of_war', 5) == [1, 2, 3, 4, 5]
    assert claim_start('u1', 'tug_of_war', NOON)['plan'] == 'standard'


def test_paid_ce_student_school_plus_has_unlimited_starts(db):
    # school_plus (coach tier, subscription-tier.ts): a CE student who also pays — games stay unlimited
    db.members['u1'] = [ce_member()]
    db.subs['u1'] = sub('yearly')
    assert game_tickets.resolve_plan(db, 'u1')['school'] is False
    for game in ('puzzle_rush', 'tug_of_war'):
        assert starts('u1', game, 10) == list(range(1, 11))
        ticket = claim_start('u1', game, NOON)
        assert (ticket['plan'], ticket['limit'], ticket['remaining']) == ('standard', None, None)


def test_ce_coach_is_never_on_the_school_plan(db):
    db.members['coach'] = [ce_member(role='coach')]
    assert game_tickets.resolve_plan(db, 'coach') == {'restricted': False, 'reason': None, 'school': False}
    assert starts('coach', 'puzzle_rush', 5) == [1, 2, 3, 4, 5]
    # a coach row beside a student row on one account still wins
    db.members['fam'] = [ce_member(), ce_member(role='coach')]
    assert game_tickets.resolve_plan(db, 'fam')['school'] is False


def test_no_link_and_online_trial_are_unlimited(db):
    db.members['u2'] = [ce_member(source='online')]
    assert starts('u1', 'puzzle_rush', 5) == [1, 2, 3, 4, 5]
    assert starts('u2', 'puzzle_rush', 5) == [1, 2, 3, 4, 5]


# ── Daily cap ───────────────────────────────────────────────────────────────

def test_fourth_start_of_the_almaty_day_is_refused_and_allowed_after_midnight(db):
    db.members['u1'] = [ce_member()]
    assert starts('u1', 'puzzle_rush', 4) == [1, 2, 3, 'daily_limit_reached']
    with pytest.raises(TicketError) as refused:
        claim_start('u1', 'puzzle_rush', NOON)
    assert refused.value.status == 429
    assert refused.value.payload == {'game': 'puzzle_rush', 'used': 3, 'limit': 3,
                                     'resets_at': '2026-12-09T19:00:00Z'}
    # 23:59 Almaty: still the same day.
    late = datetime(2026, 12, 9, 18, 59, tzinfo=timezone.utc)
    assert starts('u1', 'puzzle_rush', 1, late) == ['daily_limit_reached']
    # 00:00 Almaty the next day.
    midnight = datetime(2026, 12, 9, 19, 0, tzinfo=timezone.utc)
    assert starts('u1', 'puzzle_rush', 4, midnight) == [1, 2, 3, 'daily_limit_reached']


def test_each_game_has_its_own_cap(db):
    db.members['u1'] = [ce_member()]
    assert starts('u1', 'puzzle_rush', 4) == [1, 2, 3, 'daily_limit_reached']
    assert starts('u1', 'tug_of_war', 4) == [1, 2, 3, 'daily_limit_reached']


def test_remaining_is_reported(db):
    db.members['u1'] = [ce_member()]
    ticket = claim_start('u1', 'tug_of_war', NOON)
    assert (ticket['used'], ticket['limit'], ticket['remaining']) == (1, 3, 2)


# ── Freeze / thaw ───────────────────────────────────────────────────────────

def test_frozen_student_is_refused_and_counters_continue_after_thaw(db):
    db.members['u1'] = [ce_member()]
    assert starts('u1', 'puzzle_rush', 2) == [1, 2]
    db.members['u1'] = [ce_member('frozen')]
    with pytest.raises(TicketError) as refused:
        claim_start('u1', 'puzzle_rush', NOON)
    assert (refused.value.status, refused.value.code, refused.value.payload) == \
        (403, 'MEMBERSHIP_RESTRICTED', {'reason': 'frozen'})
    # Thaw: the very next ticket sees Active, and the day's count was kept.
    db.members['u1'] = [ce_member()]
    assert starts('u1', 'puzzle_rush', 2) == [3, 'daily_limit_reached']


def test_expired_member_is_refused_unless_they_pay(db):
    db.members['u1'] = [ce_member(source='online', expires='2020-01-01T00:00:00Z')]
    assert starts('u1', 'tug_of_war', 1) == ['MEMBERSHIP_RESTRICTED']
    db.subs['u1'] = sub()
    assert starts('u1', 'tug_of_war', 1) == [1]


# ── Failures ────────────────────────────────────────────────────────────────

def test_claim_failure_fails_open(db):
    db.members['u1'] = [ce_member()]
    db.rpc_fails = True
    ticket = claim_start('u1', 'puzzle_rush', NOON)
    assert ticket['allowed'] is True and ticket['used'] is None


def test_unknown_game_is_rejected(db):
    with pytest.raises(TicketError) as bad:
        claim_start('u1', 'chess960', NOON)
    assert bad.value.status == 400


# ── HTTP ────────────────────────────────────────────────────────────────────

@pytest.fixture
def client():
    app = Flask(__name__)
    app.register_blueprint(game_tickets_bp)
    return app.test_client()


def post(client, body, user=None):
    headers = {'Authorization': 'Bearer t'} if user else {}
    with patch('utils.auth._decode_clerk_token', return_value={'sub': user}):
        return client.post('/api/puzzles/start-ticket', json=body, headers=headers)


def test_endpoint_caps_a_school_student(client, db):
    db.members['u1'] = [ce_member()]
    codes = [post(client, {'game': 'tug_of_war'}, 'u1').status_code for _ in range(4)]
    assert codes == [200, 200, 200, 429]
    body = post(client, {'game': 'tug_of_war'}, 'u1').get_json()
    assert (body['error'], body['used'], body['limit']) == ('daily_limit_reached', 3, 3)


def test_endpoint_refuses_a_frozen_student(client, db):
    db.members['u1'] = [ce_member('frozen')]
    res = post(client, {'game': 'puzzle_rush'}, 'u1')
    assert res.status_code == 403
    assert res.get_json() == {'error': 'MEMBERSHIP_RESTRICTED', 'reason': 'frozen'}


def test_endpoint_grants_guests_and_rejects_bad_input(client, db):
    assert post(client, {'game': 'puzzle_rush'}).get_json()['plan'] == 'guest'
    assert post(client, {'game': 'nope'}, 'u1').status_code == 400
    with patch('utils.auth._decode_clerk_token', side_effect=ValueError('bad')):
        res = client.post('/api/puzzles/start-ticket', json={'game': 'puzzle_rush'},
                          headers={'Authorization': 'Bearer bad'})
    assert res.status_code == 401
