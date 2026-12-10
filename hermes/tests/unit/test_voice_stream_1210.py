"""10.12: the student's words while they are being said (src/voice_stream.py).

The page streams an utterance to a streaming recogniser itself and has its words 0.2–0.3 s after the phrase ends,
instead of sending a recording here and waiting 1.3 s. This server gives the ticket: a one-minute key and the
connection's first message. Its own key never leaves it, and whatever goes wrong the page is told «no stream» —
the recording's road (POST /api/coach/voice/stt) is the fallback of every phrase.
"""

import json

import pytest
from fastapi.testclient import TestClient

from src import voice_stream
from src.middleware.rate_limiter import rate_limiter, voice_tts_rate_limiter
from src.server import app
from src.voice_stt import KEYTERMS

pytestmark = pytest.mark.unit

H = {"X-User-Id": "stream-user"}


class _Resp:
    def __init__(self, status=201, body=None, text=None):
        self.status_code = status
        self._body = body if body is not None else {"api_key": "temp:one-minute", "expires_at": "2026-12-10T11:43:41Z"}
        self.text = text if text is not None else json.dumps(self._body) if not isinstance(self._body, Exception) else "<html>"

    def json(self):
        if isinstance(self._body, Exception):
            raise self._body
        return self._body


@pytest.fixture
def provider(monkeypatch):
    calls = []
    state = {"resp": _Resp()}

    async def fake_mint(key):
        calls.append(key)
        if isinstance(state["resp"], Exception):
            raise state["resp"]
        return state["resp"]

    monkeypatch.setattr(voice_stream, "mint", fake_mint)
    monkeypatch.setenv("OPENROUTER_API_KEY", "sk-or-test")
    monkeypatch.setenv("SONIOX_API_KEY", "the-servers-own-key")
    for k in ("COACH_VOICE_STT", "COACH_VOICE_STT_STREAM", "COACH_VOICE_STT_STREAM_MODEL", "COACH_VOICE_MODE", "COACH_VOICE_TURN"):
        monkeypatch.delenv(k, raising=False)
    rate_limiter.reset(); voice_tts_rate_limiter.reset()
    yield calls, state
    rate_limiter.reset(); voice_tts_rate_limiter.reset()


def _ticket(locale="ru", headers=H):
    return TestClient(app).post("/api/coach/voice/stt-stream", json={"locale": locale}, headers=headers)


def _mode():
    return TestClient(app).get("/api/coach/voice/mode", headers=H).json()


def test_the_ticket_is_a_temporary_key_and_the_whole_first_message(provider):
    calls, _ = provider
    r = _ticket()
    assert r.status_code == 200 and r.headers["cache-control"] == "no-store"
    body = r.json()
    assert (body["provider"], body["url"], body["expires_in"]) == ("soniox", voice_stream.SOCKET_URL, 60)
    cfg = body["config"]
    assert cfg["api_key"] == "temp:one-minute"
    assert (cfg["model"], cfg["audio_format"], cfg["sample_rate"], cfg["num_channels"]) == ("stt-rt-v6", "pcm_s16le", 16000, 1)
    assert cfg["context"]["terms"] == KEYTERMS                       # the chess words the measurement was made with
    assert calls == ["the-servers-own-key"]                          # asked of the provider with the server's key…
    assert "the-servers-own-key" not in r.text                       # …which the page never sees


@pytest.mark.parametrize("locale, hints", [
    ("ru", ["ru", "kk", "en"]), ("kk", ["kk", "ru", "en"]), ("kz", ["kk", "ru", "en"]),
    ("en-US", ["en", "ru", "kk"]), ("", ["ru", "kk", "en"]), ("de", ["ru", "kk", "en"]),
])
def test_the_talks_language_is_named_first_and_the_other_two_stay(provider, locale, hints):
    assert _ticket(locale).json()["config"]["language_hints"] == hints


def test_the_model_is_a_setting(provider, monkeypatch):
    monkeypatch.setenv("COACH_VOICE_STT_STREAM_MODEL", "stt-rt-v7")
    assert _ticket().json()["config"]["model"] == "stt-rt-v7"


def test_nobody_gets_a_ticket_without_a_user(provider):
    calls, _ = provider
    assert _ticket(headers={}).status_code in (401, 403)
    assert calls == []


@pytest.mark.parametrize("env", [
    {"COACH_VOICE_STT_STREAM": "off"}, {"COACH_VOICE_STT_STREAM": "0"}, {"SONIOX_API_KEY": ""},
    {"COACH_VOICE_STT": "off"},        # the recording's road is every phrase's fallback: without it, no stream
    {"OPENROUTER_API_KEY": ""},
])
def test_switched_off_or_not_set_up_the_mode_names_no_stream_and_no_ticket_is_given(provider, monkeypatch, env):
    calls, _ = provider
    for k, v in env.items():
        monkeypatch.setenv(k, v)
    assert "stream" not in _mode()
    r = _ticket()
    assert r.status_code == 503 and calls == []


def test_the_mode_names_the_stream_beside_what_it_named_before(provider):
    assert _mode() == {"mode": "pipeline", "stt": "server", "turn": "token", "stream": "soniox"}


@pytest.mark.parametrize("resp, status", [
    (_Resp(429, {"error": "slow down"}), 429),
    (_Resp(402, {"error": "balance exhausted"}), 402),
    (_Resp(401, {"error": "bad key"}), 502),
    (_Resp(500, {"error": "oops"}), 502),
    (_Resp(201, {"expires_at": "soon"}), 502),             # an answer without a key
    (_Resp(201, ValueError("not json")), 502),
    (RuntimeError("no route to host"), 502),
])
def test_a_provider_that_refuses_is_no_stream_not_a_broken_voice(provider, resp, status):
    _, state = provider
    state["resp"] = resp
    r = _ticket()
    assert r.status_code == status and "config" not in r.json()


def test_tickets_are_counted_with_the_voices_other_calls(provider):
    codes = [_ticket().status_code for _ in range(400)]
    assert codes[0] == 200 and 429 in codes
