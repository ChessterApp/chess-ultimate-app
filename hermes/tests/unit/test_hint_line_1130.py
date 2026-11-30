"""The server's own hint for the hole a cut sentence leaves (src/hint_line.py, 30.11): which piece and what kind of
move — never the square; in the student's language; not for a puzzle put up in the turn being answered."""

import chess
import pytest

from src import hint_line, solution_guard
from src.sessions import Session

FORK = ("5rk1/pp4p1/3p3p/q1pN1b2/8/P2P2PP/1bP3B1/3QR1K1 w - - 0 25", ["Ne7+", "Kh7", "Nxf5", "Rxf5", "Be4", "g6", "Bxf5"])
MATE = ("6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1", ["Rd8#"])
TAKE = ("6k1/5ppp/8/3q4/8/8/3Q1PPP/6K1 w - - 0 1", ["Qxd5"])


def _session(puzzle, played: int = 0, turns: int = 2):
    fen, line = puzzle
    s = Session(id="s", user_id="u")
    s.add_message("user", "дай задачу")
    s.apply_board_actions([{"type": "set_puzzle", "fen": fen, "solution": line, "puzzle_id": "p"}])
    for _ in range(turns - 1):
        s.add_message("user", "подскажи")
    board = chess.Board(fen)
    for san in line[:played]:
        board.push_san(san)
    if played:
        s.set_board_state(board.fen())
    return s


@pytest.mark.unit
@pytest.mark.parametrize("puzzle, played, language, said", [
    (FORK, 0, "ru", "Ищи шах конём. "),
    (FORK, 0, "en", "Look for a check with your knight. "),
    (FORK, 0, "kk", "Атпен шах ізде. "),
    (FORK, 0, "kz", "Атпен шах ізде. "),
    (FORK, 2, "ru", "Ищи взятие конём. "),
    (FORK, 4, "en", "Look for a quiet move with your bishop. "),
    (MATE, 0, "ru", "Ищи мат ладьёй. "),
    (TAKE, 0, "en", "Look for a capture with your queen. "),
])
def test_the_piece_and_the_kind_of_move(puzzle, played, language, said):
    s = _session(puzzle, played)
    line = hint_line.line(s, s.active_board(), language)
    assert line == said
    move = hint_line.next_move(s.active_board())[1]
    assert chess.square_name(move.to_square) not in line


@pytest.mark.unit
def test_after_a_colon_the_sentence_goes_on():
    s = _session(FORK)
    assert hint_line.line(s, s.active_board(), "ru", "Смотри: ") == "ищи шах конём. "
    assert hint_line.line(s, s.active_board(), "ru", "Сейчас посмотрю.") == " Ищи шах конём. "
    assert hint_line.line(s, s.active_board(), "en", "That's your fork:") == " look for a check with your knight. "


@pytest.mark.unit
def test_no_hint_for_a_puzzle_put_up_in_this_turn():
    s = _session(FORK, turns=1)
    assert hint_line.line(s, s.active_board(), "ru") is None


@pytest.mark.unit
def test_no_hint_when_nothing_is_left_to_find():
    s = _session(MATE, played=1)
    assert hint_line.line(s, s.active_board(), "ru") is None
    shown = _session(FORK)
    solution_guard.reveal(shown, shown.active_board())
    assert hint_line.line(shown, shown.active_board(), "ru") is None
    plain = Session(id="p", user_id="u")
    assert hint_line.line(plain, plain.ensure_board(), "ru") is None


@pytest.mark.unit
def test_told_reads_the_checks_own_verdict():
    assert hint_line.told(["Ne7+ is a move of the solution of the puzzle the student is still solving — it must not be named"])
    assert not hint_line.told(["a knight on d5 does not attack f5"]) and not hint_line.told([])
