"""Coach text-chat time ledger (src/text_quota.py) and its enforcement on
/api/coach/chat: active time from gaps between messages, the first message of
the month or after an idle pause counts a fixed minimum, 300 min/month for the
school tier, other tiers unlimited, spoken turns not metered."""

import pytest
from fastapi.testclient import TestClient

from src import server, text_quota
from src.text_quota import IDLE_CAP_SECONDS, MIN_MESSAGE_SECONDS, TextQuotaLedger, tier_limit_seconds


@pytest.fixture(autouse=True)
def _no_supabase(monkeypatch):
    """Force the in-memory fallback and the default allowances."""
    monkeypatch.delenv("SUPABASE_URL", raising=False)
    monkeypatch.delenv("SUPABASE_SERVICE_KEY", raising=False)
    for tier in ("FREE", "PREMIUM", "PRO", "SCHOOL"):
        monkeypatch.delenv(f"TEXT_MINUTES_{tier}", raising=False)


class Clock:
    def __init__(self):
        self.now = 1_000_000.0

    def __call__(self):
        return self.now


@pytest.mark.unit
class TestTierLimits:
    def test_school_gets_300_minutes(self):
        assert tier_limit_seconds("school") == 300 * 60

    @pytest.mark.parametrize("tier", ["free", "premium", "pro", "enterprise"])
    def test_other_tiers_are_unlimited(self, tier):
        assert tier_limit_seconds(tier) is None

    def test_env_override_and_unlimited(self, monkeypatch):
        monkeypatch.setenv("TEXT_MINUTES_SCHOOL", "60")
        assert tier_limit_seconds("school") == 3600
        monkeypatch.setenv("TEXT_MINUTES_SCHOOL", "unlimited")
        assert tier_limit_seconds("school") is None


@pytest.mark.unit
class TestActiveTime:
    def test_gaps_between_messages_add_up(self):
        clock = Clock()
        led = TextQuotaLedger(clock=clock)
        for gap in (0, 30, 60, 120):
            clock.now += gap
            led.record_message("u1")
        assert led.get_quota("u1", "school")["used_seconds"] == MIN_MESSAGE_SECONDS + 210

    def test_idle_gaps_count_the_minimum_not_the_gap(self):
        clock = Clock()
        led = TextQuotaLedger(clock=clock)
        led.record_message("u1")
        clock.now += IDLE_CAP_SECONDS
        led.record_message("u1")  # exactly the cap: counted
        clock.now += IDLE_CAP_SECONDS + 1
        led.record_message("u1")  # idle: the minimum, not the gap
        clock.now += 40
        led.record_message("u1")
        assert led.get_quota("u1", "school")["used_seconds"] == 2 * MIN_MESSAGE_SECONDS + IDLE_CAP_SECONDS + 40

    def test_first_message_of_the_month_counts_the_minimum(self):
        led = TextQuotaLedger(clock=Clock())
        led.record_message("u1")
        assert led.get_quota("u1", "school")["used_seconds"] == MIN_MESSAGE_SECONDS == 60

    def test_short_gaps_count_the_real_gap(self):
        clock = Clock()
        led = TextQuotaLedger(clock=clock)
        led.record_message("u1")
        clock.now += 5
        led.record_message("u1")
        assert led.get_quota("u1", "school")["used_seconds"] == MIN_MESSAGE_SECONDS + 5

    def test_one_message_every_six_minutes_uses_up_the_month(self):
        clock = Clock()
        led = TextQuotaLedger(clock=clock)
        for _ in range(299):
            led.record_message("u1")
            clock.now += 6 * 60
        assert led.check_exhausted("u1", "school") is None
        led.record_message("u1")  # 300th message: 300 x 60 s = 300 min
        assert led.check_exhausted("u1", "school") is not None

    def test_users_are_separate(self):
        clock = Clock()
        led = TextQuotaLedger(clock=clock)
        led.record_message("u1")
        led.record_message("u2")
        clock.now += 50
        led.record_message("u1")
        assert led.get_quota("u1", "school")["used_seconds"] == MIN_MESSAGE_SECONDS + 50
        assert led.get_quota("u2", "school")["used_seconds"] == MIN_MESSAGE_SECONDS


def _use_up(led: TextQuotaLedger, clock: Clock, seconds: int) -> None:
    led.record_message("u1")
    seconds -= MIN_MESSAGE_SECONDS
    while seconds > 0:
        step = min(seconds, IDLE_CAP_SECONDS)
        clock.now += step
        led.record_message("u1")
        seconds -= step


@pytest.mark.unit
class TestSupabaseCall:
    def test_rpc_sends_the_minimum(self, monkeypatch):
        sent = {}

        class Resp:
            def raise_for_status(self):
                pass

            def json(self):
                return 60

        class Client:
            def __init__(self, *a, **k):
                pass

            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False

            def post(self, url, json, headers):
                sent.update(url=url, json=json)
                return Resp()

        monkeypatch.setattr(text_quota.httpx, "Client", Client)
        TextQuotaLedger()._sb_record("https://sb", "k", "u1", "2026-12")
        assert sent["url"].endswith("/rest/v1/rpc/record_coach_text_activity")
        assert sent["json"]["p_min_seconds"] == MIN_MESSAGE_SECONDS
        assert sent["json"]["p_idle_cap_seconds"] == IDLE_CAP_SECONDS


@pytest.mark.unit
class TestExhaustion:
    def test_school_is_exhausted_at_300_minutes(self):
        clock = Clock()
        led = TextQuotaLedger(clock=clock)
        _use_up(led, clock, 300 * 60 - 1)
        assert led.check_exhausted("u1", "school") is None
        clock.now += 1
        led.record_message("u1")
        quota = led.check_exhausted("u1", "school")
        assert quota is not None and quota["remaining_seconds"] == 0

    @pytest.mark.parametrize("tier", ["free", "premium", "pro"])
    def test_other_tiers_are_never_exhausted(self, tier):
        clock = Clock()
        led = TextQuotaLedger(clock=clock)
        _use_up(led, clock, 1000 * 60)
        assert led.check_exhausted("u1", tier) is None


class _Stop(Exception):
    """Raised past the quota gate so the turn never reaches the model."""


@pytest.fixture
def chat(monkeypatch):
    clock = Clock()
    led = TextQuotaLedger(clock=clock)
    monkeypatch.setattr(server, "text_quota_ledger", led)

    def stop(*_a, **_k):
        raise _Stop()

    monkeypatch.setattr(server.analytics_tracker, "track_chat", stop)
    client = TestClient(server.app)

    def post(tier, speech=None):
        body = {"message": "hi", **({"speech": True} if speech else {})}
        try:
            return client.post("/api/coach/chat", json=body,
                               headers={"x-user-id": "u1", "x-subscription-tier": tier})
        except _Stop:
            return "passed"

    return led, clock, post


@pytest.mark.unit
class TestChatEnforcement:
    def test_school_turn_is_refused_once_the_month_is_used_up(self, chat):
        led, clock, post = chat
        _use_up(led, clock, 300 * 60)
        res = post("school")
        assert res.status_code == 429
        detail = res.json()["detail"]
        assert detail["error"] == "text_quota_exceeded"
        assert (detail["limit_seconds"], detail["used_seconds"]) == (18000, 18000)

    def test_school_turn_within_the_allowance_passes_and_is_booked(self, chat):
        led, clock, post = chat
        assert post("school") == "passed"
        clock.now += 20
        assert post("school") == "passed"
        assert led.get_quota("u1", "school")["used_seconds"] == MIN_MESSAGE_SECONDS + 20

    def test_spoken_turns_are_not_text_metered(self, chat):
        led, clock, post = chat
        _use_up(led, clock, 300 * 60)
        assert post("school", speech=True) == "passed"

    @pytest.mark.parametrize("tier", ["free", "premium", "pro"])
    def test_other_tiers_are_unchanged(self, chat, tier):
        led, clock, post = chat
        _use_up(led, clock, 400 * 60)
        assert post(tier) == "passed"


def test_module_ledger_is_a_text_quota_ledger():
    assert isinstance(text_quota.text_quota_ledger, TextQuotaLedger)
