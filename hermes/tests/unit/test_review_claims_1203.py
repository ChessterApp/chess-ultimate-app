"""03.12: a sound move of the reviewed game told as a mistake, a blunder, a missed chance — or bettered.

The stand's answers about the Opera Game after its review: «главная упущенная возможность белых — это 9.Bg5»,
«вместо жертвы коня 10.Nxb5 у белых было спокойное 10.Bxf6!», «9...b5??». The scan of the game holds what every move
lost; the answer check reads it from the cache (src/review_claims.py) and never runs the engine.
"""
import io

import chess
import chess.pgn
import pytest

from src import config, review_claims as rc
from src.answer_check import CheckContext, check_sentence
from src.tools import critical_moments as cm
from src.tools import stockfish

OPERA = ("1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 "
         "10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0")
LOST = {(6, False): 1.7, (9, False): 1.2}  # 6...Nf6 a moment, 9...b5 an inaccuracy; every other move sound


@pytest.fixture(autouse=True)
def _scanned(monkeypatch):
    """The game's scan as the cache would hold it: White-side evaluations that make each move lose what LOST says."""
    rc.clear()
    cm.clear_verdicts()
    game = chess.pgn.read_game(io.StringIO(OPERA))
    board, evals, white = game.board(), {}, 0.3
    for move in game.mainline_moves():
        evals[board.fen()] = white
        lost = LOST.get((board.fullmove_number, board.turn == chess.WHITE), 0.1)
        white += -lost if board.turn == chess.WHITE else lost
        board.push(move)
    evals[board.fen()] = white

    def cached(fen):
        if fen not in evals:
            return None
        b = chess.Board(fen)
        score = evals[fen] if b.turn == chess.WHITE else -evals[fen]
        return {"lines": [{"score": score, "pv": "", "depth": 12}]}

    monkeypatch.setattr(cm, "_cached_eval", cached)
    yield evals
    rc.clear()
    cm.clear_verdicts()


FLAGGED = [
    "Да, и главная упущенная возможность белых — это 9.Bg5.",
    "Вместо жертвы коня 10.Nxb5 у белых было спокойное 10.Bxf6! — сильный ход, убирающий защитника f6.",
    "А вот у чёрных упущенный шанс был: на 8... они допустили b5?? — именно там нужно было укреплять центр.",
    "9...b5 — грубая ошибка чёрных.",
    "Ход 8.Nc3 был ошибкой: сильнее 8.Qxb7.",
    "Вместо 8.Кc3 белые могли сыграть 8.Фxb7 — это давало лучшие шансы.",
    "Лучше было 8.Qxb7, чем 8.Nc3.",
    "The mistake was 10.Nxb5.",
    "Instead of 8.Nc3, 8.Qxb7 was stronger.",
    "Ошибкой белых стал ход 12.O-O-O.",
    "12.0-0-0 оказался зевком.",
]
PASSED = [
    "6...Nf6 — ошибка: сильнее 6...Qf6.",
    "9...b5 — ошибка чёрных.",
    "9...b5 — неточность.",
    "8.Nc3 не было ошибкой.",
    "8.Nc3 — не ошибка, а сильный развивающий ход.",
    "7.Qb3 наказывает ошибку чёрных.",
    "После 10.Nxb5 ошибка чёрных стала очевидна.",
    "Из-за ошибки чёрных 10.Nxb5 выигрывает.",
    "Белые использовали ошибку: 10.Nxb5!",
    "Вместо отступления слона белые сыграли 10.Nxb5! — это сильнее.",
    "Вместо 10.Nxb5 можно было и 10.Bxf6, но ход Морфи лучше.",
    "8.Qxb7 и 8.Nc3 одинаково хороши.",
    "8.Qxb7 ничуть не сильнее, чем 8.Nc3.",
    "Почему чёрные сыграли 9...b5?",
    "10.Nxb5! cxb5 11.Bxb5+ — белые жертвуют коня.",
    "После 9...b5 белые сыграли 10.Nxb5, и это лучше, чем отступать слоном.",
    "Морфи сыграл 16.Qb8+!! — это лучше, чем брать ладью.",
    "Ошибка была раньше, а 10.Nxb5 её наказал.",
    "Оба хода хороши, и оба примерно равны по силе.",
]


@pytest.mark.parametrize("sentence", FLAGGED)
def test_a_sound_move_told_as_a_mistake_is_an_issue(sentence):
    issues = rc.judge(sentence, OPERA)
    assert issues and "is a move of the game" in issues[0], sentence


@pytest.mark.parametrize("sentence", PASSED)
def test_a_true_sentence_is_left_alone(sentence):
    assert rc.judge(sentence, OPERA) == [], sentence


def test_the_issue_says_what_the_move_lost():
    sound = rc.judge("Главная упущенная возможность белых — это 9.Bg5.", OPERA)[0]
    assert "found it sound" in sound and "9.Bg5" in sound
    small = rc.judge("9...b5 — грубая ошибка чёрных.", OPERA)[0]
    assert "9...b5" in small and "about 1.2 pawns" in small and "inaccuracy" in small and "found it sound" not in small


def test_the_table_is_the_scans_losses():
    rows = rc.table(OPERA)
    by = {(r["number"], r["white"]): r for r in rows}
    assert len(rows) == 33
    assert by[(6, False)]["san"] == "Nf6" and abs(by[(6, False)]["loss"] - 1.7) < 1e-6
    assert abs(by[(9, True)]["loss"] - 0.1) < 1e-6


def test_a_game_not_scanned_is_not_judged(monkeypatch):
    monkeypatch.setattr(cm, "_cached_eval", lambda fen: None)
    rc.clear()
    assert rc.table(OPERA) is None
    assert rc.judge("Главная упущенная возможность белых — это 9.Bg5.", OPERA) == []


def test_nothing_is_searched(monkeypatch):
    def boom(*a, **k):
        raise AssertionError("the answer check ran the engine")

    for name in ("analyze_position", "analyze_cached", "analyze_exact", "analyze_timed"):
        if hasattr(stockfish, name):
            monkeypatch.setattr(stockfish, name, boom)
    for sentence in FLAGGED + PASSED:
        rc.judge(sentence, OPERA)


def test_a_deeper_check_of_the_move_outweighs_the_scan():
    """The idea compared with the game's move (hypothetical._against_played) said 8.Qxb7 is stronger by 0.9: the coach
    may then say so."""
    row = next(r for r in rc.table(OPERA) if (r["number"], r["white"]) == (8, True))
    said = "Вместо 8.Nc3 сильнее было 8.Qxb7."
    assert rc.judge(said, OPERA)
    with cm._verdicts_lock:
        cm._verdicts[(row["fen"], row["uci"], "b3b7")] = 0.9
    assert rc.judge(said, OPERA) == []


def test_the_answer_check_cuts_the_sentence_only_with_the_game(monkeypatch):
    for k in ("COACH_DETECTORS_OFF", "COACH_DETECTORS_SHADOW"):
        monkeypatch.delenv(k, raising=False)
    sentence = "Главная упущенная возможность белых — это 9.Bg5."
    final = chess.pgn.read_game(io.StringIO(OPERA)).end().board().fen()
    with_game = CheckContext.from_fens(final)
    with_game.review_pgn = OPERA
    assert any("found it sound" in i for i in check_sentence(sentence, with_game))
    assert not any("found it sound" in i for i in check_sentence(sentence, CheckContext.from_fens(final)))


def test_the_switch_turns_it_to_shadow_and_off(monkeypatch):
    sentence = "Главная упущенная возможность белых — это 9.Bg5."
    final = chess.pgn.read_game(io.StringIO(OPERA)).end().board().fen()
    assert config.detector_mode("review_unlisted") == "on"
    monkeypatch.setenv("COACH_DETECTORS_SHADOW", "review_unlisted")
    ctx = CheckContext.from_fens(final)
    ctx.review_pgn = OPERA
    assert not any("found it sound" in i for i in check_sentence(sentence, ctx))
    assert any(r[0] == "review_unlisted" for r in ctx.detector_shadow)
    monkeypatch.setenv("COACH_DETECTORS_SHADOW", "")
    monkeypatch.setenv("COACH_DETECTORS_OFF", "review_unlisted")
    ctx = CheckContext.from_fens(final)
    ctx.review_pgn = OPERA
    assert not any("found it sound" in i for i in check_sentence(sentence, ctx))
    assert not ctx.detector_shadow
