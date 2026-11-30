"""The session's record of tasks (src/tasks.py, 29.11): one state for every task, whoever put it up; what the screen
says against it. The journeys are in tests/scenarios; here the record's own steps."""

import pytest

from src import solution_guard, tasks
from src.sessions import Session
from src.tools.puzzles import _seen

A = {"puzzle_id": "a1", "fen": "6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1", "solution": ["Rd8#"]}
B = {"puzzle_id": "b2", "fen": "6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1", "solution": ["Re8#"]}
A_DONE = "3R2k1/5ppp/8/8/8/8/5PPP/6K1 b - - 1 1"
OTHER = "4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2"


def _session():
    return Session(id="s", user_id="u")


def _up(s, puzzle, named=True):
    action = {"type": "set_puzzle", "fen": puzzle["fen"], "solution": puzzle["solution"]}
    if named:
        action["puzzle_id"] = puzzle["puzzle_id"]
    s.apply_board_actions([action])
    return s.active_board()


@pytest.mark.unit
def test_a_task_put_up_is_up_and_solved_at_the_end_of_its_solution():
    s = _session()
    _up(s, A)
    assert tasks.status_of(s, "a1") == tasks.UP and tasks.on_board(s, "a1")
    s.set_board_state(A_DONE)                                   # the page's save after the move
    assert tasks.status_of(s, fen=A["fen"]) == tasks.SOLVED
    assert s.active_board().kind == "puzzle"                    # solved, and still the puzzle's board


@pytest.mark.unit
def test_a_task_is_known_by_its_position_when_its_door_names_no_id():
    s = _session()
    _up(s, A, named=False)                                      # a lesson's own task, the model's set_puzzle
    assert tasks.status_of(s, fen=A["fen"]) == tasks.UP and tasks.status_of(s, "a1") is None
    keys = s.puzzle_keys_shown
    assert _seen("a1", A["fen"], set(), keys)                   # the next door will not hand it out again
    assert not _seen("b2", B["fen"], set(), keys)
    named = _session()
    _up(named, A)
    # a task that came WITH its id is that task only: another one on the same position is not it
    assert _seen("a1", A["fen"], set(), named.puzzle_keys_shown)
    assert not _seen("a1-second-solution", A["fen"], set(), named.puzzle_keys_shown)


@pytest.mark.unit
def test_a_task_replaced_unsolved_is_left_and_one_replaced_solved_stays_solved():
    s = _session()
    _up(s, A)
    _up(s, B)                                                   # another puzzle over it
    assert tasks.status_of(s, "a1") == tasks.LEFT and tasks.status_of(s, "b2") == tasks.UP
    s.set_board_state(OTHER)                                    # a position over the second
    assert tasks.status_of(s, "b2") == tasks.LEFT and not tasks.on_board(s, "b2")
    done = _session()
    _up(done, A)
    done.set_board_state(A_DONE)
    done.set_board_state(OTHER)
    assert tasks.status_of(done, "a1") == tasks.SOLVED


@pytest.mark.unit
def test_a_solution_shown_is_not_a_task_solved():
    s = _session()
    board = _up(s, A)
    solution_guard.reveal(s, board)
    s.set_board_state(A_DONE)                                   # they play what was shown
    assert tasks.status_of(s, "a1") == tasks.SHOWN


@pytest.mark.unit
def test_a_game_begun_leaves_every_task_that_was_up():
    s = _session()
    _up(s, A)
    assert [e["puzzle_id"] for e in tasks.left_all(s)] == ["a1"]
    assert tasks.status_of(s, "a1") == tasks.LEFT
    s.set_board_state(A_DONE)                                   # solved all the same, later, on its board
    assert tasks.status_of(s, "a1") == tasks.SOLVED


@pytest.mark.unit
def test_the_screen_says_the_panel_is_closed():
    s = _session()
    board = _up(s, A)
    assert tasks.reconcile(s, board, None) is None              # a client that says nothing changes nothing
    assert tasks.reconcile(s, board, {"mode": "puzzle", "puzzle": {"fen": A["fen"], "solved": False, "step": 0}}) is None
    assert tasks.reconcile(s, board, {"mode": "explore"}) == "closed"
    assert board.kind == "study" and board.puzzle is None and board.fen == A["fen"]
    assert tasks.status_of(s, "a1") == tasks.LEFT
    assert tasks.reconcile(s, board, {"mode": "explore"}) is None   # once


@pytest.mark.unit
def test_the_screen_says_solved_before_the_boards_save():
    s = _session()
    board = _up(s, A)
    assert tasks.reconcile(s, board, {"mode": "puzzle", "puzzle": {"fen": A["fen"], "solved": True, "step": 1}}) == "solved"
    assert tasks.status_of(s, "a1") == tasks.SOLVED


@pytest.mark.unit
def test_the_screen_shows_a_task_the_board_no_longer_holds():
    s = _session()
    board = _up(s, A)
    s.set_board_state(OTHER)
    assert board.kind == "study"
    again = tasks.reconcile(s, board, {"mode": "puzzle", "puzzle": {"fen": A["fen"], "solved": False, "step": 0}})
    assert again == "reopened" and board.kind == "puzzle" and board.puzzle["puzzle_id"] == "a1"
    assert tasks.status_of(s, "a1") == tasks.UP
    # a puzzle the session never had is not made up from the screen's word
    assert tasks.reconcile(s, board, {"mode": "puzzle", "puzzle": {"fen": B["fen"], "solved": False, "step": 0}}) is None


@pytest.mark.unit
def test_a_game_board_is_never_touched_by_the_screens_word():
    from types import SimpleNamespace as NS

    assert tasks.reconcile(_session(), NS(kind="game", puzzle=None, fen=OTHER, id="g"), {"mode": "explore"}) is None


@pytest.mark.unit
def test_a_task_named_by_its_id_in_the_students_words():
    s = _session()
    _up(s, A)
    _up(s, {"puzzle_id": "site:l1:2", "fen": B["fen"], "solution": B["solution"]})
    assert tasks.named(s, "Дай мне задачу a1 ещё раз")["fen"] == A["fen"]
    assert tasks.named(s, "Дай мне задачу site:l1:2 ещё раз")["fen"] == B["fen"]
    assert tasks.named(s, "Дай мне задачу site:l1:20 ещё раз") is None      # another id that starts the same
    assert tasks.named(s, "Дай мне задачу") is None and tasks.named(s, "") is None
