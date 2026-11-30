"""A move of the solution the student has still to find is not named in the answer (29.11).

Live run 29.11: a warm-up's puzzle brought back by «дальше», and the coach wrote «ищи жертву ладьи: Rf1+». The
arrows of a solution were withheld since 16.11 (src/solution_guard.withhold_solution); the words were kept from the
move by the prompt alone — the theme of the tester's reports of 16, 20, 24, 25 and 26.11."""

import chess
import pytest

from src import solution_guard
from src.answer_check import CheckContext, check_sentence
from src.answer_check_more import _solution_told_issues
from src.sessions import Session

# 1.Rd8+ Rxd8 2.Rxd8# — the student's two moves and the reply between them.
FEN = "r5k1/5ppp/8/8/8/8/3R1PPP/3R2K1 w - - 0 1"
LINE = ["Rd8+", "Rxd8", "Rxd8#"]


def _session(played: int = 0):
    s = Session(id="s", user_id="u")
    s.apply_board_actions([{"type": "set_puzzle", "fen": FEN, "solution": LINE, "puzzle_id": "p"}])
    board = chess.Board(FEN)
    for san in LINE[:played]:
        board.push_san(san)
    if played:
        s.set_board_state(board.fen())                           # the page's save after the moves
    return s


def _ctx(s, words=None):
    board = s.active_board()
    ctx = CheckContext.from_fens([board.fen])
    ctx.puzzle_played, ctx.puzzle_secret = solution_guard.solution_split(board, words)
    return ctx


@pytest.mark.unit
@pytest.mark.parametrize("sentence", [
    "Ищи жертву ладьи: Rd8+.",
    "Правильный ход здесь — Лd8+.",
    "Ладья врывается на d8 с шахом.",
    "Поставь ладью на d8 — и король в сетке.",
    "Start with the rook to d8.",
    "После размена решает Rxd8#.",
])
def test_a_sentence_that_names_a_move_still_to_be_found_is_an_issue(sentence):
    issues = _solution_told_issues(sentence, _ctx(_session()))
    assert issues and "must not be named" in issues[0]


@pytest.mark.unit
@pytest.mark.parametrize("sentence", [
    "Ход белых. Посмотри на последнюю горизонталь: король чёрных заперт своими пешками.",
    "Какая фигура может дать шах прямо сейчас?",
    "Ладья на d1 поддерживает ладью на d2.",                     # where the pieces stand, not where they go
    "Пешка на f7 закрывает королю выход.",
    # («Конь на d8 тут ни при чём» stood here until 30.11: d8 is the empty square the rook goes to, and a sentence
    # that names it points at the move whatever piece it speaks of — tests/unit/test_hint_words_1130.py.)
])
def test_a_hint_that_names_no_move_is_left_alone(sentence):
    assert _solution_told_issues(sentence, _ctx(_session())) == []


@pytest.mark.unit
def test_a_move_already_played_is_not_a_secret_and_the_one_left_still_is():
    s = _session(played=2)                                       # 1.Rd8+ Rxd8 are on the board
    ctx = _ctx(s)
    assert _solution_told_issues("Первый ход Rd8+ был точным.", ctx) == []
    assert _solution_told_issues("Теперь забирай: Rxd8#.", ctx)


@pytest.mark.unit
def test_a_move_the_student_named_is_theirs_to_talk_about():
    s = _session()
    asked = _ctx(s, "а если Rd8+?")
    assert _solution_told_issues("Да, Rd8+ — именно так: шах, от которого не уйти.", asked) == []
    assert _solution_told_issues("А потом Rxd8#.", asked)        # the rest is still theirs to find


@pytest.mark.unit
def test_nothing_is_kept_once_the_puzzle_is_solved_or_its_solution_shown():
    solved = _session(played=3)
    assert solution_guard.secret_line(solved.active_board()) == []
    shown = _session()
    solution_guard.reveal(shown, shown.active_board())            # «сдаюсь, покажи решение»
    assert solution_guard.secret_line(shown.active_board()) == []
    plain = Session(id="p", user_id="u")
    plain.set_board_state(FEN)                                    # the same position, no puzzle
    assert solution_guard.secret_line(plain.active_board()) == []


@pytest.mark.unit
def test_the_sentence_check_carries_it():
    """Through the gate every answer passes (answer_check.check_sentence), not the reader alone."""
    ctx = _ctx(_session())
    assert any("must not be named" in i for i in check_sentence("Ищи жертву ладьи: Rd8+.", ctx))
    assert not any("must not be named" in i for i in check_sentence("Посмотри на последнюю горизонталь.", ctx))
