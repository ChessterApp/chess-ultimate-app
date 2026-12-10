"""The spoken question that travels while its words are still being heard (10.12).

A spoken turn was two requests one after the other: the page sent the phrase's audio, waited for its text to come
back, and only then sent the text as a chat message. The student is in Kazakhstan, the servers in the United States,
both requests go through the site — so between «the text is known here» and «the model starts» lay a whole trip
there and back and the site's checks twice: about a second of the five Alexander counted on his phone (09.12:
«3 секунды на распознание речи + 2 секунды на раздумья»).

Now the page names the phrase by a token of its own making. The audio comes with it (``X-Voice-Turn`` on
``POST /api/coach/voice/stt``); the question comes without a text and with the same token (``voice_turn`` on
``POST /api/coach/chat``) as soon as the page is sure the student has finished — while the phrase is still at the
transcriber. The chat waits here for the words and goes on as if they had been sent: nothing is started ahead of
them and nothing has to be undone, the turn is the same turn. The page still gets the text from the audio's own
answer, as before, and a first ``{"heard": …}`` frame of the chat's stream carries it too.

One process serves the coach (ecosystem.config.js: ``python -m src.server``), so the phrases in flight are kept in
its memory: nothing of them is worth a table.
"""

from __future__ import annotations

import asyncio
import re
import time
from dataclasses import dataclass, field
from typing import Optional

TOKEN = re.compile(r"^[A-Za-z0-9_-]{8,64}$")
# The question overtook its audio on the way (the audio is the bigger upload): how long it waits for it to arrive.
WAIT_ARRIVAL_S = 4.0
# …and for the words once it has (src/voice_stt.TIMEOUT_S and a little).
WAIT_WORDS_S = 22.0
# A phrase nobody asked about is forgotten after this long.
KEEP_S = 90.0
MAX_TURNS = 2000

UNKNOWN = "unknown"   # the audio never came
FAILED = "failed"     # the transcriber refused or did not answer
SILENT = "silent"     # no words in the phrase (a cough, a noise)
HEARD = "heard"


@dataclass
class Heard:
    """What became of a phrase: its words, or why there are none."""
    outcome: str
    text: str = ""
    status: int = 200
    stt_ms: Optional[int] = None
    waited_ms: int = 0


@dataclass
class _Turn:
    at: float
    arrived: asyncio.Event = field(default_factory=asyncio.Event)
    done: asyncio.Event = field(default_factory=asyncio.Event)
    heard: Optional[Heard] = None


_turns: dict[tuple[str, str], _Turn] = {}


def valid(token: Optional[str]) -> bool:
    return bool(token) and bool(TOKEN.match(token or ""))


def _turn(user_id: str, token: str) -> _Turn:
    now = time.monotonic()
    if len(_turns) > MAX_TURNS // 2:
        for key in [k for k, t in _turns.items() if now - t.at > KEEP_S]:
            _turns.pop(key, None)
        if len(_turns) > MAX_TURNS:
            _turns.clear()
    turn = _turns.get((user_id, token))
    if turn is None:
        turn = _turns[(user_id, token)] = _Turn(at=now)
    return turn


def arrived(user_id: str, token: str) -> None:
    """The phrase's audio is here and goes to the transcriber."""
    _turn(user_id, token).arrived.set()


def settle(user_id: str, token: str, status: int, text: str = "", stt_ms: Optional[int] = None) -> None:
    """The transcriber's answer for the phrase: its words (maybe none), or the status of a refusal."""
    turn = _turn(user_id, token)
    text = (text or "").strip()
    outcome = FAILED if status != 200 else (HEARD if text else SILENT)
    turn.heard = Heard(outcome=outcome, text=text, status=status, stt_ms=stt_ms)
    turn.arrived.set()
    turn.done.set()


async def words(user_id: str, token: str, arrival_s: float = WAIT_ARRIVAL_S, words_s: float = WAIT_WORDS_S) -> Heard:
    """The phrase's words for the question that names it — waited for, never guessed. A token of another user is
    a token nobody knows: the phrases are kept by (user, token)."""
    started = time.monotonic()

    def _waited() -> int:
        return int((time.monotonic() - started) * 1000)

    turn = _turn(user_id, token)
    try:
        await asyncio.wait_for(turn.arrived.wait(), timeout=arrival_s)
    except asyncio.TimeoutError:
        _turns.pop((user_id, token), None)
        return Heard(outcome=UNKNOWN, status=404, waited_ms=_waited())
    try:
        await asyncio.wait_for(turn.done.wait(), timeout=words_s)
    except asyncio.TimeoutError:
        _turns.pop((user_id, token), None)
        return Heard(outcome=FAILED, status=504, waited_ms=_waited())
    heard = turn.heard or Heard(outcome=FAILED, status=500)
    _turns.pop((user_id, token), None)  # one question per phrase
    return Heard(outcome=heard.outcome, text=heard.text, status=heard.status, stt_ms=heard.stt_ms, waited_ms=_waited())
