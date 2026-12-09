"""Tester's report 09.12: an open line that is not on the board; the session's name after another game began.

src/open_line_claims.py, src/session_label.py.
"""

import os
import sys
from types import SimpleNamespace as NS

import pytest

sys.path.insert(0, os.path.dirname(__file__))

import test_p1_1031 as p1  # noqa: E402  (the game context and the answer runner of the plan's tests)
from src import config  # noqa: E402
from src.session_label import label  # noqa: E402

# The tester's game: after 5...Rxb8 pawns stand on every file, b2 and b7 among them.
GAME = "d4 d5 Bf4 Nf6 e3 c5 Bd3 e6 Bxb8 Rxb8"
# The d- and e-files are open here; Black's rook has just come to e8.
OPEN = "e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Nxd4 Qxd4 d6 Nc3 Nf6 Bg5 Be7 O-O-O O-O e5 dxe5 Qxe5 Bd6 Qd4 Re8"


def _issues(moves, sentence, student="w", question="Разбери эту партию"):
    return p1.run_answer([sentence], p1._game(moves, student, question=question))[-1][1]


@pytest.mark.parametrize("sentence, part", [
    # the tester's sentence, word for word
    ("После 5...Лxb8 ты разменял слона на коня и позволил чёрной ладье занять открытую линию.", "no open file"),
    # …and without the move: no position of the game's record had an open file
    ("Ты разменял слона на коня и позволил чёрной ладье занять открытую линию.", "no open file"),
    ("После 5...Лxb8 чёрная ладья заняла открытую линию b.", "b-file is closed"),
    ("После 5...Rxb8 у чёрных открытая линия b.", "b-file is closed"),
    ("После 5...Лxb8 чёрная ладья встала на полуоткрытую линию.", "no half-open file"),
    ("Сейчас твоя ладья стоит на открытой линии.", "no open file"),
])
def test_an_open_line_the_board_does_not_have_is_not_told(sentence, part):
    issues = _issues(GAME, sentence)
    assert issues and any(part in i for i in issues), issues


# What the model said of the same game on the stand, 6 reviews out of 10 (09.12): the line by its letter, half-open,
# the rook after it, no rook at all.
@pytest.mark.parametrize("sentence, part", [
    ("Bxb8 отдал активного развитого слона за коня, подарив сопернику преимущество двух слонов и полуоткрытую линию "
     "«b» для ладьи.", "b-file is closed, not half-open"),
    ("В лондонской системе чернопольный слон — твоя гордость, и отдавать его за коня без конкретной выгоды не стоит: "
     "ты просто подарил сопернику преимущество двух слонов и открытую линию для ладьи.", "no open file"),
    ("Ты без вынужденной причины отдал своего активного чернопольного слона за коня и заодно бесплатно подарил ладье "
     "черных открытую линию «b».", "b-file is closed, not open"),
    ("Размен на b8 — не лучшая идея: к тому же ладья чёрных бесплатно заняла полуоткрытую линию «b».",
     "b-file is closed, not half-open"),
    ("Теперь у чёрных преимущество двух слонов и полуоткрытая линия «b» для ладьи.", "b-file is closed, not half-open"),
    ("Ты подарил сопернику открытую линию.", "no open file"),
    # a word of advice in another clause does not make the claim a rule
    ("Лучше было сыграть 5.c3, а так ты подарил чёрным открытую линию для ладьи.", "no open file"),
    # «пока» here is no condition (the second stand run: the sentence passed)
    ("Ты сам отдал сильного активного чернопольного слона за коня, который пока ничего не делал, и подарил чёрным "
     "полуоткрытую линию «b» для ладьи.", "b-file is closed, not half-open"),
])
def test_the_stand_sentences_are_not_told(sentence, part):
    issues = _issues(GAME, sentence)
    assert issues and any(part in i for i in issues), issues


# 1.e4 c5 2.Nf3 d6 3.d4 cxd4 4.Nxd4 Nf6 5.Nc3 a6: the c-file is half-open for Black, the d-file for White.
SICILIAN = "e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6"


def test_a_line_that_is_what_it_is_called_stays():
    for sentence in ("У чёрных полуоткрытая линия c для ладьи.", "У тебя полуоткрытая линия d.",
                     "После 3...cxd4 чёрные получили полуоткрытую линию c."):
        assert _issues(SICILIAN, sentence) == [], sentence
    assert "c-file" in _issues(SICILIAN, "Чёрные получили открытую линию c.")[0]
    assert "e-file is closed, not half-open" in _issues(SICILIAN, "У чёрных полуоткрытая линия e.")[0]


@pytest.mark.parametrize("sentence", [
    "Ладья сильна на открытой линии.",
    "Запомни: открытая линия — это линия без пешек.",
    "Открытых линий в этой позиции пока нет, так что ладьям некуда спешить.",
    "У тебя пока нет открытой линии для ладьи.",
    "Идея — занять ладьёй открытую линию.",
    "Ладьи любят открытые линии.",
    "Ладью нужно ставить на открытую линию.",
    "Если разменять пешки на d5, чёрная ладья займёт открытую линию.",
    "После размена на d5 у чёрных будет открытая линия для ладьи.",
    "Когда пешки исчезнут, твоя ладья получит открытую линию.",
    "Открытой линии для ладьи здесь нет.",
    "Чёрная ладья пока не заняла открытую линию.",
    "В партии Морфи белая ладья заняла открытую линию.",
    "План чёрных — вскрыть игру и занять ладьёй открытую линию.",
    "После 5...Лxb8 чёрные получили преимущество двух слонов.",
])
def test_a_rule_a_plan_a_condition_and_a_denial_are_not_claims(sentence):
    assert _issues(GAME, sentence) == []


def test_the_numbered_move_is_the_move_of_the_record():
    # Re8 was legal on a dozen boards before the 22nd half-move, some with a pawn still on e5
    assert _issues(OPEN, "После 11...Re8 чёрная ладья заняла открытую линию.") == []
    assert _issues(OPEN, "После 11...Re8 чёрная ладья заняла открытую линию e.") == []
    assert _issues(OPEN, "Белая ладья стоит на открытой линии.") == []
    wrong = _issues(OPEN, "После 11...Re8 чёрная ладья заняла открытую линию c.")
    assert wrong and "c-file is closed" in wrong[0]
    # the rook came to an open file, and Black has no half-open one at all
    half = _issues(OPEN, "После 11...Re8 чёрная ладья встала на полуоткрытую линию.")
    assert half and "no half-open file" in half[0]


def test_the_detector_has_a_switch(monkeypatch):
    sentence = "После 5...Лxb8 ты разменял слона на коня и позволил чёрной ладье занять открытую линию."
    assert config.DETECTOR_DEFAULTS["open_line_absent"] == "on"
    monkeypatch.setenv("COACH_DETECTORS_OFF", "open_line_absent")
    assert _issues(GAME, sentence) == []


# ── the session's name ───────────────────────────────────────────────────────────────────────────────────────────
FEN = "4k3/P7/8/8/8/8/8/4K3 w - - 0 1"
ASK = "давай сыграем с этой позиции, я за белых"


def _session(messages, boards):
    return NS(messages=[NS(role=r, content=c, timestamp=t) for r, c, t in messages], boards=boards, language="ru")


def _from_position(result=None, moves="1. a8=Q+ Kf7", at=20):
    pgn = f'[FEN "{FEN}"]\n[SetUp "1"]\n\n{moves} {result or "*"}'
    state = {"start_fen": FEN, **({"result": result} if result else {})}
    return NS(kind="game", pgn=pgn, created_at=at, updated_at=at + 10, game_state=state)


def _ordinary(at=100):
    return NS(kind="game", pgn="1. d4 d5 2. Bf4 Nf6 3. e3 c5 4. Bd3 e6 5. Bxb8 Rxb8 0-1", created_at=at,
              updated_at=at + 30, game_state={"result": "0-1"})


def test_a_session_that_became_a_game_by_a_request_is_named_by_its_latest_game():
    said = [("user", FEN, 1), ("assistant", "Вижу позицию.", 2), ("user", ASK, 10)]
    assert label(_session(said, [])) == ASK  # nothing began yet
    assert label(_session(said, [_from_position(moves="", at=12)])) == "Позиция: король и пешка — король"
    assert label(_session(said, [_from_position("0-1")])) == "Позиция: король и пешка — король · 0-1"
    # the tester's case: an ordinary game began in the same session — it is not «Позиция: …» any more
    assert label(_session(said, [_from_position("0-1"), _ordinary()])) == "1.d4 d5 2.Bf4 Nf6 3.e3 c5 4.Bd3 e6 … 0-1"
    one = [("user", ASK + " " + FEN, 1)]
    assert label(_session(one, [_from_position("0-1"), _ordinary()])) == "1.d4 d5 2.Bf4 Nf6 3.e3 c5 4.Bd3 e6 … 0-1"


def test_a_session_about_something_else_keeps_its_name_when_a_game_is_played_later():
    said = [("user", "как ходит конь?", 1), ("assistant", "…", 2), ("user", "а слон?", 5), ("user", "давай сыграем", 15)]
    assert label(_session(said, [_ordinary(at=20)])) == "как ходит конь?"


def test_a_pasted_game_is_judged_by_its_record():
    # The game is not on a board of a game against the coach: it came in the message (stand 09.12 — «ладья чёрных
    # бесплатно встала на полуоткрытую линию» passed, the turn had no ``game_moves``).
    import chess

    from src import answer_check as ac

    pgn = "1. d4 d5 2. Bf4 Nf6 3. e3 c5 4. Bd3 e6 5. Bxb8 Rxb8 0-1"

    def issues(sentence):
        ctx = ac.CheckContext.from_fens([chess.STARTING_FEN], [pgn], question="Разбери эту партию: " + pgn,
                                        student_color=chess.WHITE)
        ctx.language = "ru"
        return p1.run_answer([sentence], ctx)[-1][1]

    half = issues("Ход 5. Bxb8 был не самым удачным: отдавать активного слона за пассивного коня не стоило, к тому же "
                  "ладья чёрных бесплатно встала на полуоткрытую линию.")
    assert half and "no half-open file" in half[0]
    assert issues("После 5...Лxb8 ты разменял слона на коня и позволил чёрной ладье занять открытую линию.")
    assert issues("Ты отдал хорошую фигуру и помог чёрным ввести в игру ладью.") == []
    # an opening line of a few moves is not a game: nothing is said of «the game's» files by it
    line = ac.CheckContext.from_fens([chess.STARTING_FEN], ["1. e4 e5 2. Nf3"], question="что тут?")
    line.language = "ru"
    assert p1.run_answer(["Чёрная ладья заняла открытую линию."], line)[-1][1] == []


# The rewrite of «открытая линия» said the same by a verb (stand 09.12, the third run: three reviews of twelve).
@pytest.mark.parametrize("sentence, part", [
    ("Ты отдал преимущество двух слонов и открыл сопернику линию «b» для ладьи.", "b-file was not opened"),
    ("Ты просто подарил сопернику преимущество двух слонов и открыл его ладье линию «b».", "b-file was not opened"),
    ("Ты бесплатно помог ладье соперника выйти на открывающуюся вертикаль.", "no file was opened"),
    ("После 5...Rxb8 линия b открылась для чёрной ладьи.", "b-file was not opened"),
    ("Ход 5. Bxb8 вскрыл линию b.", "b-file was not opened"),
])
def test_a_line_that_no_pawn_left_was_not_opened(sentence, part):
    issues = _issues(GAME, sentence)
    assert issues and any(part in i for i in issues), issues


def test_a_line_a_pawn_left_was_opened_and_a_diagonal_is_no_file():
    for sentence in ("Ты открыл линию для слона c8.", "Чтобы открыть линию для ладьи, чёрным нужно разменять пешки.",
                     "Ты не открыл сопернику ни одной линии.", "Чёрная ладья после этого только активизировалась по линии «b»."):
        assert _issues(GAME, sentence) == [], sentence
    for sentence in ("Размен 3...cxd4 открыл чёрным линию c.", "Ты открыл сопернику линию c для ладьи."):
        assert _issues(SICILIAN, sentence) == [], sentence
    assert "h-file was not opened" in _issues(SICILIAN, "Ты открыл сопернику линию h.")[0]
