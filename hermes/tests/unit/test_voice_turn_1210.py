"""The spoken question that travels while its words are still being heard (src/voice_turns.py, 10.12)."""

import asyncio
import json

import pytest
from fastapi.responses import JSONResponse, StreamingResponse

from src import server, voice_turns


def _run(coro):
    return asyncio.run(coro)


def test_the_words_are_waited_for_and_given_once():
    async def scenario():
        asked = asyncio.create_task(voice_turns.words("u1", "tok_12345678", arrival_s=1, words_s=1))
        await asyncio.sleep(0.01)           # the question came first
        voice_turns.arrived("u1", "tok_12345678")
        await asyncio.sleep(0.01)
        voice_turns.settle("u1", "tok_12345678", 200, " конь эф три ", 850)
        heard = await asked
        again = await voice_turns.words("u1", "tok_12345678", arrival_s=0.05, words_s=0.05)
        return heard, again

    heard, again = _run(scenario())
    assert (heard.outcome, heard.text, heard.stt_ms) == (voice_turns.HEARD, "конь эф три", 850)
    assert again.outcome == voice_turns.UNKNOWN  # one question per phrase


def test_a_phrase_settled_before_the_question_is_there_at_once():
    async def scenario():
        voice_turns.arrived("u1", "tok_early_0001")
        voice_turns.settle("u1", "tok_early_0001", 200, "привет")
        return await voice_turns.words("u1", "tok_early_0001", arrival_s=0.05, words_s=0.05)

    assert _run(scenario()).text == "привет"


def test_no_words_a_refusal_and_an_audio_that_never_came():
    async def scenario():
        voice_turns.settle("u1", "tok_silent_001", 200, "  ")
        voice_turns.settle("u1", "tok_failed_001", 402, "")
        voice_turns.arrived("u1", "tok_slow_00001")
        return (await voice_turns.words("u1", "tok_silent_001", 0.05, 0.05),
                await voice_turns.words("u1", "tok_failed_001", 0.05, 0.05),
                await voice_turns.words("u1", "tok_never_0001", 0.05, 0.05),
                await voice_turns.words("u1", "tok_slow_00001", 0.05, 0.05))

    silent, failed, never, slow = _run(scenario())
    assert silent.outcome == voice_turns.SILENT
    assert (failed.outcome, failed.status) == (voice_turns.FAILED, 402)
    assert (never.outcome, never.status) == (voice_turns.UNKNOWN, 404)
    assert (slow.outcome, slow.status) == (voice_turns.FAILED, 504)


def test_another_users_phrase_is_nobodys():
    async def scenario():
        voice_turns.settle("owner", "tok_owner_0001", 200, "мой вопрос")
        return await voice_turns.words("thief", "tok_owner_0001", 0.05, 0.05)

    assert _run(scenario()).outcome == voice_turns.UNKNOWN


def test_the_token_is_checked():
    assert voice_turns.valid("a1b2c3d4-e5f6_7")
    for bad in ("", None, "short", "has space 12", "x" * 65, "кириллица1234"):
        assert not voice_turns.valid(bad)


class _Request:
    def __init__(self, headers, body=b""):
        self.headers = {k.lower(): v for k, v in headers.items()}
        self._body = body
        self.client = None
        self.url = type("U", (), {"path": "/api/coach/voice/stt"})()
        self.state = type("S", (), {})()

    async def body(self):
        return self._body


async def _frames(response):
    out = []
    async for chunk in response.body_iterator:
        for line in str(chunk).splitlines():
            if line.startswith("data:"):
                out.append(json.loads(line[5:]))
    return out


def test_the_chat_asks_the_phrases_words(monkeypatch):
    seen = {}

    async def turn(body, request):
        seen["message"], seen["voice_turn"] = body.message, body.voice_turn
        return StreamingResponse(server._heard_stream([{"delta": "Ответ."}, {"done": True}]), media_type="text/event-stream")

    monkeypatch.setattr(server, "_coach_chat_turn", turn)

    async def scenario():
        voice_turns.settle("u1", "tok_chat_00001", 200, "какой здесь план", 900)
        body = server.CoachChatRequest(voice_turn="tok_chat_00001", speech=True)
        response = await server.coach_chat(body, _Request({"X-User-Id": "u1"}))
        return await _frames(response)

    frames = _run(scenario())
    assert seen == {"message": "какой здесь план", "voice_turn": None}
    assert frames[0]["heard"] == "какой здесь план" and frames[0]["heard_ms"]["stt"] == 900
    assert frames[1:] == [{"delta": "Ответ."}, {"done": True}]


def test_a_phrase_without_words_asks_nothing(monkeypatch):
    async def turn(body, request):  # pragma: no cover — must not be reached
        raise AssertionError("a turn began for a phrase with no words")

    monkeypatch.setattr(server, "_coach_chat_turn", turn)
    monkeypatch.setattr(voice_turns, "WAIT_ARRIVAL_S", 0.05)

    async def scenario():
        voice_turns.settle("u1", "tok_noise_0001", 200, "")
        voice_turns.settle("u1", "tok_refuse_001", 429, "")
        out = []
        for token in ("tok_noise_0001", "tok_refuse_001", "tok_absent_001"):
            body = server.CoachChatRequest(voice_turn=token, session_id="s1")
            out.append(await _frames(await server.coach_chat(body, _Request({"X-User-Id": "u1"}))))
        return out

    noise, refused, absent = _run(scenario())
    assert (noise[0]["heard"], noise[0]["voice_turn"]) == ("", "silent") and noise[-1] == {"done": True, "session_id": "s1"}
    assert (refused[0]["voice_turn"], refused[0]["status"]) == ("failed", 429)
    assert (absent[0]["voice_turn"], absent[0]["status"]) == ("unknown", 404)


def test_a_question_with_its_words_is_as_before(monkeypatch):
    async def turn(body, request):
        return "the turn itself"

    monkeypatch.setattr(server, "_coach_chat_turn", turn)
    body = server.CoachChatRequest(message="привет")
    assert _run(server.coach_chat(body, _Request({"X-User-Id": "u1"}))) == "the turn itself"
    with pytest.raises(Exception):
        _run(server.coach_chat(server.CoachChatRequest(voice_turn="bad token!"), _Request({"X-User-Id": "u1"})))


def test_the_audio_settles_its_phrase(monkeypatch):
    from src import voice_stt

    async def transcribe(audio, content_type, locale):
        return JSONResponse({"text": "ладья дэ один", "model": "m", "ms": 640})

    async def no_limit(request, limiter=None):
        return None

    monkeypatch.setattr(voice_stt, "transcribe", transcribe)
    monkeypatch.setattr(server, "enforce_rate_limit", no_limit)

    async def scenario():
        request = _Request({"X-User-Id": "u1", "X-Voice-Turn": "tok_audio_0001", "Content-Type": "audio/wav"}, b"x" * 5000)
        response = await server.coach_voice_stt(request)
        heard = await voice_turns.words("u1", "tok_audio_0001", 0.05, 0.05)
        plain = await server.coach_voice_stt(_Request({"X-User-Id": "u1", "Content-Type": "audio/wav"}, b"x" * 5000))
        return json.loads(response.body), heard, json.loads(plain.body)

    answer, heard, plain = _run(scenario())
    assert answer["text"] == "ладья дэ один"            # the page still gets the words, as before
    assert (heard.outcome, heard.text, heard.stt_ms) == (voice_turns.HEARD, "ладья дэ один", 640)
    assert plain["text"] == "ладья дэ один"             # an audio with no token is heard as before


def test_the_audio_refused_settles_its_phrase_as_failed(monkeypatch):
    from src import voice_stt

    async def transcribe(audio, content_type, locale):
        return JSONResponse({"error": "STT failed: 402"}, status_code=402)

    async def no_limit(request, limiter=None):
        return None

    monkeypatch.setattr(voice_stt, "transcribe", transcribe)
    monkeypatch.setattr(server, "enforce_rate_limit", no_limit)

    async def scenario():
        await server.coach_voice_stt(_Request({"X-User-Id": "u1", "X-Voice-Turn": "tok_audio_0002"}, b"x" * 5000))
        return await voice_turns.words("u1", "tok_audio_0002", 0.05, 0.05)

    heard = _run(scenario())
    assert (heard.outcome, heard.status) == (voice_turns.FAILED, 402)


def test_the_page_is_told_it_may_ask_by_token(monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "k")
    monkeypatch.delenv("COACH_VOICE_TURN", raising=False)

    async def no_limit(request, limiter=None):
        return None

    monkeypatch.setattr(server, "enforce_rate_limit", no_limit, raising=False)
    answer = _run(server.coach_voice_mode(_Request({"X-User-Id": "u1"})))
    assert answer.get("turn") == "token"
    monkeypatch.setenv("COACH_VOICE_TURN", "off")
    assert "turn" not in _run(server.coach_voice_mode(_Request({"X-User-Id": "u1"})))
