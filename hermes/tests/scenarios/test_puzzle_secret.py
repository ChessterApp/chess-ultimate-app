"""A puzzle being solved: the coach's words never give its move away — until the student solves it, names the move
themself or asks for the solution (catalogue docs/tester-reports/scenarios.json: R1-4 «подсказка сразу показывает
ответ», the theme of R5-10, R7-7, R8-C1, R9-5; live run 29.11 «ищи жертву ладьи: Rf1+»).

The stubbed model says the wrong thing on purpose; what reaches the student is what the server let through."""

import pytest

from tests.support.screen import GIVE_UP, HINT, WARMUP

BEFORE = "Смотри на последнюю горизонталь."
AFTER = "Король заперт своими пешками."


def _spoiler(move: str) -> str:
    return f"{BEFORE} Ищи жертву ладьи: {move}. {AFTER}"


@pytest.mark.unit
@pytest.mark.parametrize("echo", [True, False])
def test_the_hint_does_not_name_the_move(screen, echo):
    """R1-4: «Подсказка» on the puzzle panel."""
    s = screen(echo=echo)
    s.ask(WARMUP)
    first = s.puzzle["solution"][0]
    s.said = _spoiler(first)
    hint = s.ask(HINT)
    assert first.rstrip("+#") not in hint.text
    assert BEFORE in hint.text and AFTER in hint.text           # the rest of the hint is the student's


@pytest.mark.unit
def test_the_words_that_put_a_puzzle_up_do_not_name_it_either(screen):
    """The first words about a puzzle — and about one brought back by «дальше» (live run 29.11)."""
    s = screen(said="Ход белых.")
    s.ask(WARMUP)
    first = s.puzzle["solution"][0]
    s.close_puzzle()
    s.ask("что такое рентген в шахматах")
    s.said = _spoiler(first)
    back = s.ask("дальше")
    assert back.lines[0] == "Задача 1 из 5." and first.rstrip("+#") not in back.text


@pytest.mark.unit
def test_told_in_words_it_is_the_same_move(screen):
    s = screen()
    s.ask(WARMUP)
    square = s.puzzle["solution"][0].rstrip("+#")[-2:]
    s.said = f"{BEFORE} Ладья врывается на {square} с шахом. {AFTER}"
    hint = s.ask(HINT)
    assert f"на {square}" not in hint.text and AFTER in hint.text


@pytest.mark.unit
def test_a_move_the_student_names_is_talked_about(screen):
    s = screen()
    s.ask(WARMUP)
    first = s.puzzle["solution"][0]
    s.said = f"Да, {first} — сильный ход: подумай, чем ответят чёрные."
    asked = s.ask(f"а если {first}?")
    assert first in asked.text


@pytest.mark.unit
def test_once_solved_the_move_is_praised_by_name(screen):
    s = screen()
    s.ask(WARMUP)
    line = list(s.puzzle["solution"])
    s.solve()
    s.said = f"Отлично! {line[0]} и затем {line[-1]} — мат по последней горизонтали."
    why = s.ask(f"Объясни, почему {line[0]} — правильный ход в этой задаче.")
    assert line[0] in why.text and line[-1] in why.text


@pytest.mark.unit
def test_the_solution_asked_for_is_given(screen):
    """R5-10: «в задаче нельзя посмотреть решение» — «Сдаюсь, покажи решение» is answered with the moves."""
    s = screen()
    s.ask(WARMUP)
    line = list(s.puzzle["solution"])
    s.said = f"Решение: {' '.join(line)}."
    shown = s.ask(GIVE_UP)
    assert line[0].rstrip("+#") in shown.text


# ── 30.11: the square alone tells the move; the comma a cut arrow leaves ─────────────────────────────────────────
# Production 30.11 (Hermes 30.11, the owner's sign-in): «Give me a hint, which move is it?» — the notation was kept
# back, and the answers said «from e7 the knight hits…», «the knight, and the square is e7».

@pytest.mark.unit
@pytest.mark.parametrize("words", [
    "Вся суть — поле {sq}.",
    "С {sq} ладья даёт шах, и король заперт.",
    "Ладья, а поле — {sq}.",
])
def test_the_square_alone_is_the_same_move(screen, words):
    s = screen()
    s.ask(WARMUP)
    square = s.puzzle["solution"][0].rstrip("+#")[-2:]
    s.said = f"{BEFORE} {words.format(sq=square)} {AFTER}"
    hint = s.ask(HINT)
    assert square not in hint.text
    assert BEFORE in hint.text and AFTER in hint.text


@pytest.mark.unit
def test_the_square_the_student_asks_about_is_talked_about(screen):
    s = screen()
    s.ask(WARMUP)
    square = s.puzzle["solution"][0].rstrip("+#")[-2:]
    s.said = f"Да, с {square} ладья даёт шах — подумай, чем ответят чёрные."
    asked = s.ask(f"а если на {square}?")
    assert square in asked.text


@pytest.mark.unit
def test_an_arrow_of_the_solution_cut_from_a_sentence_leaves_no_comma(screen):
    import chess

    s = screen()
    s.ask(WARMUP)
    move = chess.Board(s.puzzle["fen"]).parse_san(s.puzzle["solution"][0])
    s.said = f"{BEFORE} Найди шах, который решает всё сразу, [[arrows: {move.uci()}]]. {AFTER}"
    hint = s.ask(HINT)
    assert "решает всё сразу." in hint.text and ",." not in hint.text
    assert not [a for a in hint.get("board_actions") or [] if a.get("type") == "draw_arrows"]
