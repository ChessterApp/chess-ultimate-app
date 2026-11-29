"""What the student is doing survives a restart of the coach's server (migration 020, 29.11).

The record of tasks, the queue and a warm-up lived in the process: every update of the server ended a warm-up in the
middle, and the session forgot which tasks it had shown. They are written to coach_sessions.coach_state when they
change and read back with the session; without the column the server keeps them in memory, as before."""

import json

import pytest

from src import tasks, warmup
from src.session_persistence import SessionPersistence
from src.sessions import Session

P1 = {"puzzle_id": "p1", "fen": "6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1", "solution": ["Rd8#"]}
P2 = {"puzzle_id": "p2", "fen": "6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1", "solution": ["Re8#"]}
P3 = {"puzzle_id": "p3", "fen": "7k/6pp/8/8/8/8/6PP/R5K1 w - - 0 1", "solution": ["Ra8#"]}
OTHER = "4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2"


class _Store:
    """The persistence a session writes to, kept in memory: what coach_state would hold."""

    def __init__(self):
        self.state, self.writes = None, 0

    def persist_state(self, session_id, state):
        self.state, self.writes = json.loads(json.dumps(state)), self.writes + 1   # JSON, as the database keeps it

    def __getattr__(self, name):                                # every other write of a session: not this test's
        return lambda *a, **k: None


def _up(s, puzzle):
    s.apply_board_actions([{"type": "set_puzzle", "fen": puzzle["fen"], "solution": puzzle["solution"],
                            "puzzle_id": puzzle["puzzle_id"]}])


def _restarted(s, store):
    """The session as the server reads it back after a restart: its boards from their rows, its state from the column."""
    again = Session(id=s.id, user_id=s.user_id, boards=[b.model_copy(deep=True) for b in s.boards],
                    active_board_id=s.active_board_id, messages=list(s.messages))
    again.restore_state(store.state)
    return again


@pytest.mark.unit
def test_a_warm_up_goes_on_after_a_restart():
    store = _Store()
    s = Session(id="s", user_id="u")
    s._persistence = store
    assert warmup.start(s, [P1, P2, P3]) == {"n": 1, "of": 3}
    _up(s, P1)
    s.set_board_state("3R2k1/5ppp/8/8/8/8/5PPP/6K1 b - - 1 1")   # solved on the board
    _up(s, s.pop_puzzle())                                       # «дальше»: the second
    s.set_board_state(OTHER)                                     # …left for another position
    back = _restarted(s, store)
    assert back.warmup["ids"] == ["p1", "p2", "p3"] and back.warmup["at"] == 1
    assert tasks.status_of(back, "p1") == tasks.SOLVED and tasks.status_of(back, "p2") == tasks.LEFT
    assert warmup.resume(back) == P2                             # «дальше» brings the one left unsolved
    assert [p["puzzle_id"] for p in back.puzzle_queue] == ["p3"]
    assert warmup.place_of(back, "p3") == {"n": 3, "of": 3}


@pytest.mark.unit
def test_the_tasks_a_session_has_shown_are_not_forgotten():
    store = _Store()
    s = Session(id="s", user_id="u")
    s._persistence = store
    _up(s, P1)
    back = _restarted(s, store)
    assert "p1" in back.puzzles_shown and tasks.key_of(P1["fen"]) in back.puzzle_keys_shown


@pytest.mark.unit
def test_the_state_is_written_only_when_it_changed():
    store = _Store()
    s = Session(id="s", user_id="u")
    s._persistence = store
    _up(s, P1)
    written = store.writes
    assert written >= 1
    s.save_board(s.active_board())                               # a save that changes nothing of the state
    s.persist_state()
    assert store.writes == written


@pytest.mark.unit
@pytest.mark.parametrize("bad", [None, {}, {"v": 2}, "x", {"v": 1, "tasks": {"k": "broken"}, "warmup": {"ids": 3}}])
def test_a_state_that_cannot_be_read_leaves_a_fresh_session(bad):
    s = Session(id="s", user_id="u")
    s.restore_state(bad)
    assert s.warmup is None and s.puzzle_queue == [] and s.puzzle_keys_shown == {}


@pytest.mark.unit
def test_without_the_column_the_writes_stop_after_the_first_refusal(monkeypatch):
    """The migration not applied yet: PostgREST answers 400 PGRST204 once, and the server keeps the state in memory."""
    import httpx

    calls = []

    class _Client:
        def patch(self, url, **kwargs):
            calls.append(kwargs.get("json"))
            request = httpx.Request("PATCH", url)
            response = httpx.Response(400, json={"code": "PGRST204", "message": "Could not find the 'coach_state' column"},
                                      request=request)
            raise httpx.HTTPStatusError("400", request=request, response=response)

    persistence = SessionPersistence(url="http://db.test", key="k")
    monkeypatch.setattr("src.session_persistence._sb", lambda: _Client())
    monkeypatch.setattr(persistence, "_await_session_ready", lambda session_id: None)
    monkeypatch.setattr(SessionPersistence, "_run_bg", staticmethod(lambda fn, *args: fn(*args)))
    persistence.persist_state("s", {"v": 1})
    persistence.persist_state("s", {"v": 1, "theme": "fork"})
    assert len(calls) == 1
