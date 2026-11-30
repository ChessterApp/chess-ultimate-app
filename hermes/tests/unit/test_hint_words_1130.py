"""A hint to a puzzle: the square a move goes to is not named either, and a true hint is not thrown away (30.11).

Production, Hermes 30.11, the puzzle 1.Ne7+ Kh7 2.Nxf5 Rxf5 3.Be4 g6 4.Bxf5 (Lichess 4Gl7I) under the owner's
sign-in: «Give me a hint, which move is it?» was answered «I'll check the position for a hint. Which square lets it
do both?» — the sentence between had named the move and was cut (the guard of 29.11 at work), and nothing stood in
its place. Six local runs on the same puzzle showed why, in the answer check's own record:

* the rewrite of the cut sentence was a true hint — «the knight can jump to a square where it hits the king and the
  bishop on f5» — and the geometry checks judged it from where the knight stands («a knight on d5 does not attack
  f5», «a king on g8 does not attack f5»): the rewrite went, the draft ran on after the hole;
* twice the square was said in other words, once by the rewrite itself: «from e7 the knight hits…», «the knight, and
  the square is e7» — the guard read notation and «<piece> … to <square>» only;
* «…find the check that attacks two things at once,.» — the solution's arrow cut from the end of a sentence."""

import chess
import pytest

from src import solution_guard
from src.answer_check import CheckContext, SentenceGate, check_sentence, tidy_cut
from src.answer_check_more import _solution_told_issues
from src.answer_check_relations import add_solution_line
from src.sessions import Session

FEN = "5rk1/pp4p1/3p3p/q1pN1b2/8/P2P2PP/1bP3B1/3QR1K1 w - - 0 25"
LINE = ["Ne7+", "Kh7", "Nxf5", "Rxf5", "Be4", "g6", "Bxf5"]


def _session(played: int = 0):
    s = Session(id="s", user_id="u")
    s.apply_board_actions([{"type": "set_puzzle", "fen": FEN, "solution": LINE, "puzzle_id": "4Gl7I"}])
    board = chess.Board(FEN)
    for san in LINE[:played]:
        board.push_san(san)
    if played:
        s.set_board_state(board.fen())
    return s


def _ctx(played: int = 0, words=None):
    board = _session(played).active_board()
    ctx = CheckContext.from_fens([board.fen])
    start = chess.Board(FEN)
    for san in LINE[:played]:
        start.push_san(san)
    add_solution_line(ctx, LINE[played:])
    ctx.puzzle_played, ctx.puzzle_secret = solution_guard.solution_split(board, words)
    return ctx


# ── the square tells the move ────────────────────────────────────────────────────────────────────────────────────

@pytest.mark.unit
@pytest.mark.parametrize("sentence, move", [
    ("See why: from e7 the knight hits the king on g8 and the loose bishop on f5 at the same time — a fork.", "Ne7+"),
    ("Yes — the knight, and the square is e7.", "Ne7+"),
    ("Посмотри на поле e7.", "Ne7+"),
    ("С e7 конь бьёт и короля, и слона.", "Ne7+"),
    ("Потом слон встанет на e4 и свяжет ладью.", "Be4"),
    ("Запомни поле e4: оно пригодится слону.", "Be4"),
    ("Then take on f5 with the knight.", "Nxf5"),
    ("Возьми слона f5.", "Nxf5"),
    ("На f5 конём — и фигура твоя.", "Nxf5"),
    ("Бей на f5!", "Nxf5"),
    ("Слон на e7 тут ни при чём.", "Ne7+"),                        # whatever piece the sentence speaks of
])
def test_a_move_told_by_its_square_is_an_issue(sentence, move):
    issues = _solution_told_issues(sentence, _ctx())
    assert issues and issues[0].startswith(f"{move} is a move of the solution")


@pytest.mark.unit
@pytest.mark.parametrize("sentence", [
    "The bishop on f5 is loose.",                                  # a piece where it stands
    "Слон f5 не защищён.",
    "Слон на f5 стоит без защиты пешек.",                         # «слон на f5» is no «слон идёт на f5» (4.Bxf5)
    "Король на g8 под ударом по диагонали.",
    "Look at Black's king and the bishop on f5 — one knight move hits both.",
    "Какая фигура может дать шах прямо сейчас?",
    "Твой конь — главная фигура в этой задаче.",
])
def test_where_the_pieces_stand_is_no_move(sentence):
    assert _solution_told_issues(sentence, _ctx()) == []


@pytest.mark.unit
def test_a_square_a_piece_has_gone_to_is_spoken_of():
    """After 1.Ne7+ Kh7 the knight stands on e7: it is where things are."""
    assert _solution_told_issues("Конь на e7 теперь бьёт слона, а король ушёл.", _ctx(played=2)) == []


@pytest.mark.unit
@pytest.mark.parametrize("words", ["а если на e7?", "what about e7?", "e7 — это оно?"])
def test_the_square_the_student_names_is_theirs(words):
    ctx = _ctx(words=words)
    assert _solution_told_issues("Да, с e7 конь бьёт и короля, и слона — вилка.", ctx) == []
    assert _solution_told_issues("А потом слон встанет на e4.", ctx)        # the rest is still to be found


@pytest.mark.unit
def test_a_square_named_where_a_piece_stands_is_not_the_students_move():
    """«А слон на f5 защищён?» asks about the bishop, not about 2.Nxf5."""
    ctx = _ctx(words="а слон на f5 защищён?")
    assert _solution_told_issues("Тогда бей его: Nxf5.", ctx)


@pytest.mark.unit
def test_tell_squares_are_the_empty_ones_the_student_goes_to():
    board = _session().active_board()
    played, secret = solution_guard.solution_split(board)
    assert solution_guard.tell_squares(played, secret, chess.Board(FEN)) == {"e7": "Ne7+", "e4": "Be4"}
    # …h7 and g6 are the other side's, f5 holds a piece


@pytest.mark.unit
def test_a_highlight_of_the_square_is_withheld():
    board = _session().active_board()
    kept, withheld = solution_guard.withhold_solution(
        [{"type": "highlight_squares", "squares": ["e7", "a5"], "color": "yellow"}], board)
    assert kept == [{"type": "highlight_squares", "squares": ["a5"], "color": "yellow"}] and withheld == ["e7"]
    kept, withheld = solution_guard.withhold_solution([{"type": "highlight_squares", "squares": ["e7"]}], board)
    assert kept == [] and withheld == ["e7"]


@pytest.mark.unit
def test_a_highlight_is_left_alone_once_the_piece_is_there():
    board = _session(played=2).active_board()
    action = {"type": "highlight_squares", "squares": ["e7", "h7"], "color": "yellow"}
    assert solution_guard.withhold_solution([action], board) == ([action], [])


# ── a true hint about a square not named ─────────────────────────────────────────────────────────────────────────

@pytest.mark.unit
@pytest.mark.parametrize("sentence", [
    "Look at the knight on d5 and the black king on g8 — the knight can jump to a square where it hits the king "
    "and the bishop on f5 at the same time.",
    "Your knight on d5 is the piece to look at: it can jump to a square where it hits the black king and the "
    "bishop on f5 at the same time.",
    "Your knight on d5 can jump to a square from which it attacks the bishop on f5.",
    "Конь с d5 может прыгнуть на поле, с которого он нападает и на короля, и на слона f5.",
    "Конь d5 может встать на поле, откуда бьёт слона f5.",
    "Your knight can give a check that also attacks the bishop on f5.",
    "Find the square where the knight checks the king and at the same time attacks the bishop on f5.",
    "Find the square where the knight checks the king and, at the same time, eyes that bishop.",   # the relation checker
    "Найди поле, с которого конь даёт шах и нападает на слона f5.",
])
def test_an_attack_from_a_square_not_named_is_true_when_such_a_move_exists(sentence):
    assert check_sentence(sentence, _ctx()) == []


@pytest.mark.unit
@pytest.mark.parametrize("sentence, said", [
    ("Your knight on d5 can jump to a square where it hits the queen on a5 and the rook on f8 at the same time.",
     "the knight on d5 has no move after which it attacks a5, f8 at once"),
    ("Конь с d5 может прыгнуть на поле, с которого он нападает и на ферзя a5, и на пешку b7.",
     "the knight on d5 has no move after which it attacks a5, b7 at once"),
    ("Your rook can give a check that also attacks the pawn on a7.",
     "the pawn on a7 is not attacked by anything in this position"),
    ("Find the square where the rook attacks the pawn on a7.",
     "the pawn on a7 is not attacked by anything in this position"),
])
def test_and_wrong_when_there_is_none(sentence, said):
    assert said in check_sentence(sentence, _ctx())


@pytest.mark.unit
def test_an_attack_from_where_the_piece_stands_is_judged_as_before():
    assert "a knight on d5 does not attack f5" in check_sentence("Your knight on d5 attacks the bishop on f5.", _ctx())


# ── the comma a cut mark left behind ─────────────────────────────────────────────────────────────────────────────

@pytest.mark.unit
@pytest.mark.parametrize("raw, tidy", [
    ("find the check that attacks two things at once,.", "find the check that attacks two things at once."),
    ("Правильный первый ход —. Дальше сам.", "Правильный первый ход. Дальше сам."),
    ("Начни с шаха: !", "Начни с шаха!"),
    ("Что?! Да, так: и вот.", "Что?! Да, так: и вот."),
    ("Счёт 1:0. Дальше — эндшпиль.", "Счёт 1:0. Дальше — эндшпиль."),
    ("Думай… и считай.", "Думай… и считай."),
])
def test_a_connector_before_the_end_of_a_sentence_goes(raw, tidy):
    assert tidy_cut(raw) == tidy


@pytest.mark.unit
def test_the_gate_shows_the_sentence_tidied():
    gate = SentenceGate(_ctx(), enabled=True, release_starts=False)
    pairs = gate.feed("That's your fork: find the check that attacks two things at once,. ") + gate.flush()
    assert "".join(text for text, issues, _ in pairs if not issues).strip() == \
        "That's your fork: find the check that attacks two things at once."
