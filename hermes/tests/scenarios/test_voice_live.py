"""The Live voice page tells the server what it shows, as a typed question does (docs/adr/0006, 29.11): its requests
— the words read for their intent, a tool called for them — carry the screen's mode, so a puzzle panel closed on the
screen is a puzzle left in voice too (the run of tester 28.11, spoken)."""

import pytest

from src import tasks
from tests.support.screen import WARMUP

CLOSED = {"mode": "explore"}


def _voice(s, path, body):
    resp = s.http.post(path, headers=s.headers, json={"session_id": s.sid, **body})
    assert resp.status_code == 200, resp.text
    return resp.json()


@pytest.mark.unit
def test_the_words_are_read_with_the_panel_closed(screen):
    s = screen()
    s.ask(WARMUP)
    first = s.puzzle["fen"]
    s.puzzle = None                                             # ✕ in Live voice: nothing was sent
    intent = _voice(s, "/api/coach/voice/intent", {"text": "дальше", "fen": first, "screen": CLOSED})
    assert intent["kind"] == "puzzle"
    assert s.server_board().kind == "study" and tasks.status_of(s.server(), fen=first) == tasks.LEFT


@pytest.mark.unit
def test_dalshe_spoken_after_the_panel_was_closed_is_the_same_puzzle(screen):
    s = screen()
    s.ask(WARMUP)
    first = s.puzzle["fen"]
    s.puzzle = None
    out = _voice(s, "/api/coach/tool/get_puzzle", {"args": {}, "utterance": "дальше", "caller": "site", "screen": CLOSED})
    put_up = [a for a in out.get("board_actions", []) if a.get("type") == "set_puzzle"]
    assert put_up and put_up[0]["fen"] == first and put_up[0].get("place") == {"n": 1, "of": 5}
    assert s.server_board().kind == "puzzle"                    # in voice a puzzle is a puzzle board too


@pytest.mark.unit
def test_a_voice_page_that_says_nothing_is_read_as_before(screen):
    s = screen()
    s.ask(WARMUP)
    first = s.puzzle["fen"]
    out = _voice(s, "/api/coach/tool/get_puzzle", {"args": {}, "utterance": "дальше", "caller": "site"})
    put_up = [a for a in out.get("board_actions", []) if a.get("type") == "set_puzzle"]
    assert put_up and put_up[0]["fen"] != first and put_up[0].get("place") == {"n": 2, "of": 5}
