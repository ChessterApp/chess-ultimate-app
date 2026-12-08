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
    # a square where a piece stands is not a move (stand 08.12: this one went out)
    "Ключ в том, что пешка на a7 не проходит сразу: если 1.a8=Q+, чёрный король на e8 не мешает, но потом его не выгнать из угла, и получится ничья.",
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
    "После a8=Q+ нельзя ставить ферзя на c7 — пат.",                    # the stalemate is the placement's
    "После a8=Q+ не ставь ферзя на c7, иначе будет ничья.",             # …and so is a draw after a piece is told to go
    "После a8=Q+ Kd7 Qc7 была бы ничья.",                               # the verdict is another move's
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


# ── 08.12: the verdict in the next sentence, and the win denied with no move named ───────────────────────────────

def _told(sentences):
    """Which of *sentences*, checked in a row as an answer is, are stopped by this check."""
    ctx = CheckContext.from_fens(FEN)
    ctx.win_firsts = dict(WINS)
    return [any("wins" in i and ("here" in i or "this position" in i) for i in check_sentence(s, ctx)) for s in sentences]


@pytest.mark.parametrize("sentences", [
    ["Не спеши с a8=Q+.", "Тогда будет ничья."],
    ["Можно сыграть a8=Q+.", "После шаха чёрный король успевает подойти, и может возникнуть ничья."],
    ["Сразу a8=Q+ — заманчиво.", "Но так белые упускают выигрыш."],
    ["Белым здесь не выиграть."],
    ["Выиграть тут нельзя: король слишком далеко."],
    ["White cannot win this."],
])
def test_the_verdict_after_the_move_and_the_win_denied(sentences):
    assert _told(sentences)[-1], sentences


@pytest.mark.parametrize("sentences", [
    ["Можно сыграть a8=Q+.", "Но если потом поставить ферзя на c7, будет пат."],       # another move, a condition
    ["Сыграй a8=Q+.", "Только следи, чтобы не получился пат на c7."],                  # a square of its own
    ["Сыграй a8=Q+.", "Тогда ничьей уже не будет."],                                   # denied
    ["Сыграй a8=Q+.", "Ничья получится только при грубой ошибке."],                    # a condition
    ["Сильно a8=Q+ или Ke2.", "Тогда будет ничья."],                                   # two moves: not one's verdict
    ["Чёрным здесь не выиграть."],                                                     # the other side: true
    ["Если зевнуть ферзя, выиграть не получится."],
    ["Это ещё не победа: нужно аккуратно довести."],
    ["Без поддержки короля ферзь один мат не поставит."],
    ["Сыграй a8=Q+.", "Чёрный король уйдёт, и дальше ты ставишь мат."],
    ["Хорошо Kd2.", "Тогда будет ничья."],                                             # Kd2 is not among the lines
])
def test_true_sentences_in_a_row_are_left_alone(sentences):
    assert not any(_told(sentences)), sentences


def test_a_stopped_sentence_leaves_no_move_for_the_next():
    ctx = CheckContext.from_fens(FEN)
    ctx.win_firsts = dict(WINS)
    assert check_sentence("После a8=Q+ получается ничья.", ctx)        # stopped: the student never sees it
    assert ctx.win_last is None
    assert wc.named_alone("Можно сыграть a8=Q+.", WINS) == "a8=Q"
    assert wc.winning_side(WINS) == "White"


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
