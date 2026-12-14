"""Coach text-chat time ledger — per-user metering per calendar month (UTC) or per Almaty day.

Text chat is metered by ACTIVE time, counted from the gaps between a
student's messages: each user message adds the time since their previous one,
but only when that gap is at most ``IDLE_CAP_SECONDS``. The first message of
a period and the first message after a longer (idle) pause add a fixed
``MIN_MESSAGE_SECONDS`` instead, so occasional messages are still metered. Spoken turns (``speech``) are voice and are metered by
``src/voice_quota.py`` instead.

Only Chess Empire students have a limit by default: the ``school`` tier (branch
students) 300 minutes a calendar month, the ``school_plus`` tier (branch
students who also pay for a personal plan) 120 minutes an Almaty calendar day
(UTC+5, resets 19:00 UTC — like backend/services/game_tickets.py). Every other
tier is unlimited. Ops can change a tier's minutes without a deploy via
``TEXT_MINUTES_<TIER>`` (``0``/``unlimited`` = no cap); the period is fixed.

Storage is Supabase (``coach_text_usage`` table + ``record_coach_text_activity``
RPC, chesster migrations 060 + 061): one row per ``(user_id, month_key)``; the RPC adds
the gap atomically. ``month_key`` is free text: a monthly tier books under
``YYYY-MM``, a daily tier under ``dYYYY-MM-DD``, so the two never collide. Fail-open like the voice ledger: if Supabase is
unconfigured or a call fails, an in-process ledger is used and the failure
logged, so an outage never blocks the coach.
"""

import logging
import os
import threading
import time
from datetime import datetime, time as dtime, timedelta, timezone
from typing import Callable, Optional

import httpx

from src.voice_quota import month_key

logger = logging.getLogger("hermes.text_quota")

# A pause between two messages longer than this is idle and not counted.
IDLE_CAP_SECONDS = 300

# What the first message of a period, or the first after an idle pause, adds.
MIN_MESSAGE_SECONDS = 60

# Default allowance, in minutes per period, per tier; a tier not listed is unlimited.
_DEFAULT_MINUTES = {"school": 300, "school_plus": 120}

# Tiers metered per Almaty day; every other tier is metered per calendar month.
_DAILY_TIERS = frozenset({"school_plus"})

ALMATY = timezone(timedelta(hours=5))

_RPC = "record_coach_text_activity"
_HTTP_TIMEOUT = 5.0


def tier_period(tier: str) -> str:
    """``"day"`` (Almaty calendar day) or ``"month"`` (UTC calendar month)."""
    return "day" if tier in _DAILY_TIERS else "month"


def period_key(tier: str, now: datetime) -> str:
    """The usage bucket of ``now``: ``dYYYY-MM-DD`` (Almaty day) for a daily tier, else ``YYYY-MM``."""
    if tier_period(tier) == "day":
        return f"d{now.astimezone(ALMATY):%Y-%m-%d}"
    return month_key(now)


def period_resets_at(tier: str, now: datetime) -> str:
    """When the bucket of ``now`` ends, as an ISO UTC timestamp (``...Z``)."""
    if tier_period(tier) == "day":
        day = now.astimezone(ALMATY).date() + timedelta(days=1)
        end = datetime.combine(day, dtime(0), tzinfo=ALMATY)
    else:
        utc = now.astimezone(timezone.utc)
        end = datetime(utc.year + utc.month // 12, utc.month % 12 + 1, 1, tzinfo=timezone.utc)
    return end.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def tier_limit_seconds(tier: str) -> Optional[int]:
    """A tier's text-chat allowance per period, in seconds; ``None`` when unlimited."""
    raw = os.environ.get(f"TEXT_MINUTES_{tier.upper()}")
    if raw is None:
        minutes = _DEFAULT_MINUTES.get(tier)
        return None if minutes is None else minutes * 60
    raw = raw.strip().lower()
    if raw in ("unlimited", "0"):
        return None
    try:
        minutes = int(raw)
    except ValueError:
        minutes = _DEFAULT_MINUTES.get(tier, 0)
    return minutes * 60 if minutes > 0 else None


def _supabase_creds() -> Optional[tuple[str, str]]:
    url = os.environ.get("SUPABASE_URL", "")
    key = os.environ.get("SUPABASE_SERVICE_KEY", "")
    return (url, key) if url and key else None


def _headers(key: str) -> dict:
    return {"apikey": key, "Authorization": f"Bearer {key}", "Content-Type": "application/json"}


class TextQuotaLedger:
    """Active text-chat seconds per user and period; Supabase first, memory fallback."""

    def __init__(self, clock: Callable[[], float] = time.time) -> None:
        self._clock = clock
        # (user_id, period key) -> {"seconds": int, "last": float}
        self._mem: dict[tuple[str, str], dict] = {}
        self._lock = threading.Lock()

    # ── In-memory fallback ────────────────────────────────────────────────
    def _mem_record(self, user_id: str, mk: str) -> int:
        now = self._clock()
        with self._lock:
            entry = self._mem.setdefault((user_id, mk), {"seconds": 0, "last": None})
            gap = None if entry["last"] is None else now - entry["last"]
            if gap is not None and 0 <= gap <= IDLE_CAP_SECONDS:
                entry["seconds"] += int(gap)
            else:
                entry["seconds"] += MIN_MESSAGE_SECONDS
            entry["last"] = now
            return entry["seconds"]

    def _mem_used(self, user_id: str, mk: str) -> int:
        with self._lock:
            return self._mem.get((user_id, mk), {"seconds": 0})["seconds"]

    # ── Supabase-backed store ─────────────────────────────────────────────
    def _sb_record(self, url: str, key: str, user_id: str, mk: str) -> int:
        with httpx.Client(timeout=_HTTP_TIMEOUT) as client:
            resp = client.post(
                f"{url}/rest/v1/rpc/{_RPC}",
                json={"p_user_id": user_id, "p_month_key": mk, "p_idle_cap_seconds": IDLE_CAP_SECONDS,
                      "p_min_seconds": MIN_MESSAGE_SECONDS},
                headers=_headers(key),
            )
            resp.raise_for_status()
            return int(resp.json() or 0)

    def _sb_used(self, url: str, key: str, user_id: str, mk: str) -> int:
        with httpx.Client(timeout=_HTTP_TIMEOUT) as client:
            resp = client.get(
                f"{url}/rest/v1/coach_text_usage",
                params={"user_id": f"eq.{user_id}", "month_key": f"eq.{mk}", "select": "seconds"},
                headers=_headers(key),
            )
            resp.raise_for_status()
            return sum(int(r.get("seconds") or 0) for r in resp.json())

    def _now(self) -> datetime:
        return datetime.fromtimestamp(self._clock(), timezone.utc)

    # ── Public API ────────────────────────────────────────────────────────
    def record_message(self, user_id: str, tier: str = "") -> None:
        """Book one user text message in ``tier``'s current period (the gap since the previous one, or the minimum
        after a pause). Never raises."""
        mk = period_key(tier, self._now())
        creds = _supabase_creds()
        if creds is None:
            self._mem_record(user_id, mk)
            return
        try:
            self._sb_record(*creds, user_id, mk)
        except Exception:
            logger.warning("text usage Supabase write failed; using in-memory fallback", exc_info=True)
            self._mem_record(user_id, mk)

    def get_quota(self, user_id: str, tier: str) -> dict:
        """``{limit_seconds, used_seconds, remaining_seconds, month_key, period, resets_at, unlimited}``; ``month_key``
        is the period's bucket (``dYYYY-MM-DD`` for a daily tier). Never raises."""
        now = self._now()
        mk = period_key(tier, now)
        bucket = {"month_key": mk, "period": tier_period(tier), "resets_at": period_resets_at(tier, now)}
        limit = tier_limit_seconds(tier)
        creds = _supabase_creds()
        if creds is None:
            used = self._mem_used(user_id, mk)
        else:
            try:
                used = self._sb_used(*creds, user_id, mk)
            except Exception:
                logger.warning("text usage Supabase read failed; using in-memory fallback", exc_info=True)
                used = self._mem_used(user_id, mk)
        if limit is None:
            return {"limit_seconds": None, "used_seconds": used, "remaining_seconds": None,
                    **bucket, "unlimited": True}
        return {"limit_seconds": limit, "used_seconds": used, "remaining_seconds": max(0, limit - used),
                **bucket, "unlimited": False}

    @staticmethod
    def is_limited(tier: str) -> bool:
        """Whether ``tier`` has a text allowance (unlimited tiers are never read or booked)."""
        return tier_limit_seconds(tier) is not None

    def check_exhausted(self, user_id: str, tier: str) -> Optional[dict]:
        """The quota when the user is out of text time this period, else ``None``."""
        if not self.is_limited(tier):
            return None
        quota = self.get_quota(user_id, tier)
        return quota if quota["remaining_seconds"] <= 0 else None


# Global instance shared by the server endpoints.
text_quota_ledger = TextQuotaLedger()
