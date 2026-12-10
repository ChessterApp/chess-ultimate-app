"""The student's words while they are being said: a streaming recogniser the page talks to itself, with a
one-minute key from this server (10.12).

Alexander, 09.12: «3 секунды на распознание речи + 2 секунды на раздумья тренера… край 1.5 секунды». Measured on
production 10.12 after the question began to go ahead of its words (src/voice_turns.py): from the last word to the
first sound 4.2 s — 0.3 s of quiet before the page sends the phrase, 0.4 s for the recording to cross to this
server, 0.9 s for OpenRouter to transcribe it (src/voice_stt.py takes a finished recording — there is nothing to
do with it until the phrase has ended), then the answer. The 1.3 s between «the page sent the phrase» and «the
words are known» is the largest piece that is not the model.

A streaming recogniser hears the phrase as it is spoken: the page streams the microphone's frames of an utterance
to it and, at the same 0.3 s of quiet, says «finalize» — the finished words are back 0.2–0.3 s later, before the
page is even sure the student has finished (0.7 s of quiet). The question then goes with its words, as a typed
one does. Measured 10.12 on 50 recordings of local-preview/voice-test/speech-1117, one phrase at a time, the same
end of phrase and the chess words as context (stt_soniox_1210.py):

    Soniox stt-rt-v6, from Almaty      words ready 0.27 s after «finalize» (p90 0.32, max 0.40), 50 of 50
    the same from a data centre        0.18 s (max 0.21), 50 of 50
    wrong words                        Russian 0 % (30 of 30 phrases exact), Kazakh 2.3 %
    (openai/gpt-transcribe, 18.11      Russian 0.4 %, Kazakh 11.9 %; its request 0.9–1.2 s after the phrase)

(The «one in five phrases waits two seconds and more» of 01.12 was that measurement's own four parallel streams,
not the road from Almaty.) Opening the connection takes 0.8 s from Almaty, so the page opens it when the voice
starts and keeps it — several phrases go through one connection, with a keepalive in the quiet between them.

This server's part is the key and the settings: the provider's key (SONIOX_API_KEY in .env) never leaves it — the
page gets a temporary one, good for opening one connection within a minute, and the whole first message of that
connection (model, audio format, language hints, the chess words), so the model and the words change here,
without a release of the site or the app. The page that gets no ticket, cannot connect, or does not get its words
in time sends the recording to POST /api/coach/voice/stt as before — nothing depends on the stream.

COACH_VOICE_STT_STREAM=off switches it off without a deploy (GET /api/coach/voice/mode then names no `stream`).
"""

from __future__ import annotations

import logging
import os
import time
from typing import Optional

import httpx
from fastapi.responses import JSONResponse

from src.voice_stt import KEYTERMS, stt_ready
from src.voice_tts import language_of

logger = logging.getLogger(__name__)

PROVIDER = "soniox"
KEY_URL = "https://api.soniox.com/v1/auth/temporary-api-key"
SOCKET_URL = "wss://stt-rt.soniox.com/transcribe-websocket"
DEFAULT_MODEL = "stt-rt-v6"
# The temporary key opens a connection for this long; the connection itself lives on after it.
KEY_TTL_S = 60
TIMEOUT_S = 8.0
SAMPLE_RATE = 16000
LANGUAGES = ("ru", "kk", "en")


def stream_model() -> str:
    return (os.environ.get("COACH_VOICE_STT_STREAM_MODEL") or "").strip() or DEFAULT_MODEL


def stream_ready() -> bool:
    """The page may hear through the streaming recogniser: this server hears for the page at all (the recording's
    road is the fallback of every phrase), it has the provider's key, and the road is not switched off."""
    if (os.environ.get("COACH_VOICE_STT_STREAM") or "").strip().lower() in ("off", "0", "false"):
        return False
    return stt_ready() and bool((os.environ.get("SONIOX_API_KEY") or "").strip())


def first_message(temporary_key: str, locale: Optional[str]) -> dict:
    """What the page sends as the connection opens. The language named first is the talk's; the other two stay
    as hints — a student answers in Kazakh in the middle of a Russian lesson."""
    spoken = language_of(locale) or "ru"
    return {
        "api_key": temporary_key,
        "model": stream_model(),
        "audio_format": "pcm_s16le",
        "sample_rate": SAMPLE_RATE,
        "num_channels": 1,
        "language_hints": [spoken] + [code for code in LANGUAGES if code != spoken],
        "context": {
            "general": [
                {"key": "domain", "value": "chess lesson"},
                {"key": "topic", "value": "a student talks to a chess coach: moves, squares like e4, pieces"},
            ],
            "terms": list(KEYTERMS),
        },
    }


async def mint(key: str) -> httpx.Response:
    """The upstream call for a temporary key. Replaced in tests."""
    from src import voice_http

    return await voice_http.client().post(
        KEY_URL, json={"usage_type": "transcribe_websocket", "expires_in_seconds": KEY_TTL_S},
        timeout=httpx.Timeout(TIMEOUT_S, connect=5.0),
        headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"})


async def ticket(locale: Optional[str]):
    """The FastAPI response for one connection: {"provider", "url", "config", "expires_in"} — or a JSON error the
    page reads as «no stream now» and goes on with the recording's road: 503 when the stream is not set up or is
    switched off, 429 and 402 kept apart from a failure (502), as the recording's are."""
    if not stream_ready():
        return JSONResponse({"error": "Streaming STT is off"}, status_code=503)
    key = (os.environ.get("SONIOX_API_KEY") or "").strip()
    started = time.monotonic()
    try:
        resp = await mint(key)
    except Exception as exc:  # noqa: BLE001 — the network, the timeout
        logger.warning("voice stream: the provider is unreachable: %s", exc)
        return JSONResponse({"error": "Streaming STT unreachable"}, status_code=502)
    ms = int((time.monotonic() - started) * 1000)
    if resp.status_code not in (200, 201):
        logger.warning("voice stream: key refused %s %s", resp.status_code, (resp.text or "")[:200])
        status = 429 if resp.status_code == 429 else 402 if resp.status_code == 402 else 502
        return JSONResponse({"error": f"Streaming STT failed: {resp.status_code}"}, status_code=status)
    try:
        temporary = str((resp.json() or {}).get("api_key") or "").strip()
    except Exception:  # noqa: BLE001 — not JSON
        temporary = ""
    if not temporary:
        logger.warning("voice stream: the provider's answer has no key")
        return JSONResponse({"error": "Streaming STT failed: bad answer"}, status_code=502)
    logger.info("voice stream: a key for %s in %d ms", stream_model(), ms)
    return JSONResponse(
        {"provider": PROVIDER, "url": SOCKET_URL, "config": first_message(temporary, locale), "expires_in": KEY_TTL_S},
        headers={"Cache-Control": "no-store"})
