"""The page's saves of the board, and the server's own positions (docs/adr/0006; found 29.11 by the map of the
clients, before a tester met it): a position the server has just set is not saved back to it, and a save that
arrives late — of the puzzle before — does not undo the puzzle that is up."""

import pytest

from src import tasks
from tests.support.screen import WARMUP


@pytest.mark.unit
def test_a_position_the_server_set_is_not_saved_back_and_the_students_moves_are(screen):
    s = screen()
    s.ask(WARMUP)
    assert s.saves == []                                        # the puzzle is the server's own: nothing to echo
    s.solve()
    assert s.saves and all("position" in save for save in s.saves)   # the student's moves, as before
    s.next()
    assert s.server_board().kind == "puzzle" and tasks.on_board(s.server(), fen=s.puzzle["fen"])


@pytest.mark.unit
@pytest.mark.parametrize("echo", [True, False])
def test_a_save_of_the_puzzle_before_that_arrives_late_does_not_undo_the_one_that_is_up(screen, echo):
    """The last position of puzzle 1 was sent before «Дальше» and lands after puzzle 2 went up: it is late, not a
    position the student has set. It turned the server's board into a plain position — the second puzzle gone for
    the server, its panel still on the screen."""
    s = screen(echo=echo)
    s.ask(WARMUP)
    s.solve(lag=True)                                           # the last position is not saved yet…
    solved = s.fen
    s.next()                                                    # …«Дальше»: the second puzzle is up
    second = s.puzzle["fen"]
    s.save({"position": solved})                                # …and the save of the first arrives only now
    board = s.server_board()
    assert board.kind == "puzzle" and board.puzzle["fen"] == second
    s.solve()
    assert s.next().lines[0] == "Задача 3 из 5."                # the warm-up goes on, both counted
    for _ in range(2):
        s.solve()
        s.next()
    s.solve()
    assert s.next().lines[0] == "Разминка окончена: решено 5 из 5."


@pytest.mark.unit
def test_a_position_the_student_sets_over_a_puzzle_is_still_theirs(screen):
    """Not every save over a puzzle is a late one: a position that is no task's — the student's own — replaces it."""
    s = screen()
    s.ask(WARMUP)
    s.save({"position": "4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2"})
    assert s.server_board().kind == "study"
    assert tasks.status_of(s.server(), fen=s.puzzle["fen"]) == tasks.LEFT
