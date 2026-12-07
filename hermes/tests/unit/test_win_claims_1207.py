"""07.12: a winning move of the turn's engine lines told as a draw; marks of a position the student does not see.

Stand, the position 4k3/P7/8/8/8/8/8/4K3 w (the facts of the turn: «Best: a8=Q+ (mate in 10 for White) … Also: Ke2,
Kf2 (mate in 10 for White) … tablebase: WHITE WINS»): the coach told «если сразу a8=Q+ … останется лишь ничья»,
«не играй сразу a8=Q+», «это ещё не победа» — and, asked about that position while another was on the board, drew
its arrows over the board on the screen.
"""
import pytest

from src import config, server, win_claims as wc
from src.answer_check import CheckContext, check_sentence

FEN = "4k3/P7/8/8/8/8/8/4K3 w - - 0 1"
NOTE = {"fen": FEN, "lines": [
    {"moves": ["a8=Q+", "Kd7", "Kf2"], "eval": "mate in 10 for White"},
    {"moves": ["Ke2", "Kd7", "Kf3"], "eval": "mate in 10 for White"},
    {"moves": ["Kf2", "Ke7", "Ke3"], "eval": "mate in 10 for White"}]}
WINS = wc.winning_firsts(NOTE)

FLAGGED = [
    "Отличный эндшпиль, но спешить нельзя: если сразу a8=Q+, король чёрных успеет подойти, и у белых останется лишь ничья.",
    "Тонкость одна: не играй сразу a8=Q+.",
    "Ход a8=Q+ кажется очевидным, но он ничего не даёт: чёрный король рядом.",
    "После a8=Q+ это ещё не победа.",
    "8.a8=Ф+ — ошибка, сначала нужно подвести короля.",
    "If you play a8=Q+ right away, it is only a draw.",
    "Сразу Ke2 упускает выигрыш.",
    "После a8=Q+ получается пат.",
]
PASSED = [
    "Самое простое и надёжное — сразу a8=Q+, превращаем пешку в ферзя с шахом.",
    "После a8=Q+ это не ничья, а чистый выигрыш.",
    "a8=Q+ выигрывает, а вот a8=N — только ничья.",
    "Ничьей здесь нет: и a8=Q+, и Ke2 выигрывают.",
    "a8=Q+ — не ошибка, но Ke2 чуть аккуратнее.",
    "Белые выигрывают: после Kd2 чёрный король не успевает ни догнать пешку, ни встать на её пути.",
    "Если бы пешка стояла на a6, была бы ничья.",
    "Без поддержки короля ферзь один мат не поставит.",
    "Kf2 Ke7 Ke3 Kd6 a8=Q — и дальше мат.",
    "Чтобы избежать пата, после a8=Q+ не ставь ферзя на c7.",
]


def test_the_winning_first_moves_of_the_lines():
    assert WINS == {"a8=Q": "mate in 10 for White", "Ke2": "mate in 10 for White", "Kf2": "mate in 10 for White"}
    # by the number: five pawns and more for the side to move; Black's win is Black's
    assert wc.winning_firsts({"fen": "8/8/8/8/8/8/8/8 b - - 0 1", "lines": [
        {"moves": ["Qxa1"], "eval": "-7.3"}, {"moves": ["Kd7"], "eval": "-1.0"}, {"moves": ["Qh1"], "eval": "mate in 3 for Black"}]}
    ) == {"Qxa1": "-7.3", "Qh1": "mate in 3 for Black"}
    assert wc.winning_firsts({"fen": FEN, "lines": [{"moves": ["Kd2"], "eval": "+1.2"}]}) == {}
    assert wc.winning_firsts(None) == {}


@pytest.mark.parametrize("sentence", FLAGGED)
def test_a_winning_move_told_as_a_draw_is_an_issue(sentence):
    issues = wc.judge(sentence, WINS)
    assert issues and "wins here" in issues[0], sentence


@pytest.mark.parametrize("sentence", PASSED)
def test_a_true_sentence_is_left_alone(sentence):
    assert wc.judge(sentence, WINS) == [], sentence


def test_without_winning_lines_nothing_is_judged():
    assert wc.judge(FLAGGED[0], {}) == []
    assert wc.judge(FLAGGED[0], None) == []


def test_the_answer_check_cuts_it_and_the_switch_turns_it_off(monkeypatch):
    for k in ("COACH_DETECTORS_OFF", "COACH_DETECTORS_SHADOW"):
        monkeypatch.delenv(k, raising=False)
    assert config.detector_mode("win_called_draw") == "on"
    ctx = CheckContext.from_fens(FEN)
    ctx.win_firsts = dict(WINS)
    assert any("wins here" in i for i in check_sentence("После a8=Q+ получается ничья.", ctx))
    assert not any("wins here" in i for i in check_sentence("После a8=Q+ получается ничья.", CheckContext.from_fens(FEN)))
    monkeypatch.setenv("COACH_DETECTORS_OFF", "win_called_draw")
    ctx = CheckContext.from_fens(FEN)
    ctx.win_firsts = dict(WINS)
    assert not any("wins here" in i for i in check_sentence("После a8=Q+ получается ничья.", ctx))


ARROWS = {"type": "draw_arrows", "arrows": [{"from": "e1", "to": "d2"}]}
SQUARES = {"type": "highlight_squares", "squares": ["a8"]}


def test_marks_of_a_hidden_position_are_not_drawn():
    state = {"hidden": True}
    assert server._no_marks_of_a_hidden_position([ARROWS, SQUARES], state) == []
    assert state["dropped"] == 2


def test_a_position_put_on_the_board_ends_it():
    state = {"hidden": True}
    put = {"type": "set_fen", "fen": FEN}
    assert server._no_marks_of_a_hidden_position([put, ARROWS], state) == [put, ARROWS]
    assert server._no_marks_of_a_hidden_position([SQUARES], state) == [SQUARES]


def test_a_turn_about_the_board_on_the_screen_keeps_its_marks():
    assert server._no_marks_of_a_hidden_position([ARROWS, SQUARES], {"hidden": False}) == [ARROWS, SQUARES]
