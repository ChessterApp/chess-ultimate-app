"""A game against the coach, its end and what follows — the review, another game, the page opened again
(catalogue docs/tester-reports/scenarios.json: R2-2, R2-5, R10-1; the seam of R3-4, R5-4, R8-4)."""

import pytest

from tests.support.screen import NEXT


@pytest.mark.unit
@pytest.mark.parametrize("echo", [True, False])
def test_razobrat_after_resigning_is_about_the_game_just_played(screen, echo):
    """R2-2: «после сдачи "Разобрать" открывает не ту партию». The review's turn is given this game's own moves."""
    s = screen(echo=echo)
    s.start_game()
    for uci in ("e2e4", "d2d4", "g1f3"):
        s.play(uci)
    over = s.resign()
    assert over["status"] != "playing"
    s.review_game()
    assert "The game is over: 0-1 (resign)" in s.prompt and "resigned after 3 moves" in s.prompt
    board = s.server().active_board()
    assert board.kind == "game" and board.id == over["board_id"]


@pytest.mark.unit
def test_the_game_survives_the_page_opened_again(screen):
    """R2-5: «партия с тренером сбрасывается после перезапуска»."""
    s = screen()
    view = s.start_game()
    s.play("e2e4")
    s.reload()
    assert s.live and s.game["board_id"] == view["board_id"]
    assert s.play("d2d4")["status"] == "playing"


@pytest.mark.unit
@pytest.mark.parametrize("echo", [True, False])
def test_a_second_game_is_a_new_board_and_the_first_is_kept(screen, echo):
    """«Реванш»: the game before it stays in the session (its board, its moves) — the coach can still be asked
    about it (the seam of R5-4 / R8-4)."""
    s = screen(echo=echo)
    first = s.start_game()
    s.play("e2e4")
    s.resign()
    second = s.start_game()
    assert second["board_id"] != first["board_id"]
    kept = s.server_board(first["board_id"])
    assert kept is not None and kept.kind == "game" and "e4" in kept.pgn


@pytest.mark.unit
@pytest.mark.parametrize("echo", [True, False])
def test_a_puzzle_asked_for_after_the_game_is_a_puzzle_not_the_game(screen, echo):
    """The game is over and closed; «дай задачу» puts a puzzle on the study board and the screen is the puzzle's."""
    s = screen(echo=echo)
    s.start_game()
    s.play("e2e4")
    s.resign()
    s.close_game()
    asked = s.ask(NEXT)
    assert asked.puzzles == ["site:l-rook:1"] and s.mode == "puzzle"
    assert s.server_board().kind == "puzzle"


@pytest.mark.unit
def test_a_puzzle_left_open_when_a_game_starts_is_not_what_the_game_is_about(screen):
    """A task is up, the student starts a game: the task is left (not solved, not being solved), the game's board is
    the one the turn talks about, and after the game the request for a task goes on from the record."""
    s = screen()
    s.ask(NEXT)
    view = s.start_game()
    assert s.server().active_board().id == view["board_id"]
    s.play("e2e4")
    s.resign()
    s.close_game()
    assert s.ask(NEXT).puzzles == ["site:l-rook:2"]             # the first is not handed out a second time


@pytest.mark.unit
def test_the_game_starts_at_the_first_press(screen):
    """R2-6: «окно закрылось, но партия не началась … со второго раза запустилось»."""
    s = screen()
    view = s.start_game(color="black")
    assert s.live and view["status"] == "playing" and len(view["moves"]) == 1   # the coach has made its first move


@pytest.mark.unit
@pytest.mark.parametrize("echo", [True, False])
def test_after_a_rematch_the_game_before_it_is_still_the_coachs_to_answer_about(screen, echo):
    """R5-4 / R8-4: «чтобы сказать… можешь прислать запись партии?» about the game of this very session, reviewed a
    message above. The turn carries the previous game's record."""
    s = screen(echo=echo)
    s.start_game()
    for uci in ("e2e4", "d2d4", "g1f3"):
        s.play(uci)
    s.resign()
    s.review_game()
    s.start_game()                                              # «Реванш»
    s.ask("какую фигуру я зевнул в прошлой партии")
    assert "## The previous game of this session" in s.prompt
    before = s.prompt.split("## The previous game of this session", 1)[1]
    assert "e4" in before and "Nf3" in before

