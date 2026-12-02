"""02.12 (tester): the review of a game says one thing about one position.

- a possible moment nobody checked deeper is not a moment unless it is a blunder-size swing;
- a check that stopped near the scan's own depth is not a check, and a check's verdict is kept for the next scan;
- the review of a game played with the coach names the better move the game's own record already told;
- engine lines a few tenths apart are told to the model as equal choices.
"""
import types

import chess

from src import game_mode
from src.tools import critical_moments as cm
from src.tools import stockfish


def _scan(moves, evals, lines):
    board = chess.Board()
    positions, sans = [board.copy(stack=False)], []
    for san in moves:
        sans.append(san)
        board.push_san(san)
        positions.append(board.copy(stack=False))
    return positions, sans, list(zip(evals, lines))


def test_an_unchecked_small_claim_is_not_a_moment():
    # 1.e4 e5 2.Nf3: the scan says 2.Nf3 lost 1.6 (it wanted 2.d4) and nobody could check it.
    positions, sans, scanned = _scan(["e4", "e5", "Nf3"], [0.3, 0.3, 2.0, 0.4],
                                     [["e2e4"], ["e7e5"], ["d2d4"], ["b8c6"]])
    result = cm._moments(positions, sans, scanned, 1.5, verify=lambda *a: None)
    assert result["critical_moments"] == []
    assert result["moments_unchecked"] == 1


def test_an_unchecked_blunder_stands():
    positions, sans, scanned = _scan(["e4", "e5", "Nf3"], [0.3, 0.3, 4.0, 0.4],
                                     [["e2e4"], ["e7e5"], ["d2d4"], ["b8c6"]])
    result = cm._moments(positions, sans, scanned, 1.5, verify=lambda *a: None)
    assert [m["move"] for m in result["critical_moments"]] == ["Nf3"]
    assert "moments_unchecked" not in result


def test_a_confirmed_small_claim_is_a_moment_and_a_refuted_one_is_not():
    positions, sans, scanned = _scan(["e4", "e5", "Nf3"], [0.3, 0.3, 2.0, 0.4],
                                     [["e2e4"], ["e7e5"], ["d2d4"], ["b8c6"]])
    kept = cm._moments(positions, sans, scanned, 1.5, verify=lambda *a: 1.7)
    assert [m["move"] for m in kept["critical_moments"]] == ["Nf3"]
    gone = cm._moments(positions, sans, scanned, 1.5, verify=lambda *a: 0.3)
    assert gone["critical_moments"] == [] and "moments_unchecked" not in gone


def test_without_a_checker_the_scan_stands_as_before():
    positions, sans, scanned = _scan(["e4", "e5", "Nf3"], [0.3, 0.3, 2.0, 0.4],
                                     [["e2e4"], ["e7e5"], ["d2d4"], ["b8c6"]])
    result = cm._moments(positions, sans, scanned, 1.5, verify=None)
    assert [m["move"] for m in result["critical_moments"]] == ["Nf3"]


def test_a_shallow_check_says_nothing_and_a_deep_one_is_kept(monkeypatch):
    board = chess.Board()
    calls = []

    def analyse(fen, depth, multipv, searchmoves, max_ms):
        calls.append(fen)
        return {"lines": [{"pv": "d2d4 d7d5", "score": 0.5, "depth": reached},
                          {"pv": "g1f3 d7d5", "score": 0.2, "depth": reached}], "depth": reached}

    monkeypatch.setattr(stockfish, "_cache_get", lambda *a, **k: None)
    monkeypatch.setattr(stockfish, "_cache_put", lambda *a, **k: None)
    monkeypatch.setattr(stockfish, "analyze_position", analyse)
    cm._verdicts.clear()
    reached = cm.VERIFY_MIN_DEPTH - 1
    assert cm._verify_claim(board, "g1f3", "d2d4", 500) is None
    reached = cm.VERIFY_MIN_DEPTH
    assert round(cm._verify_claim(board, "g1f3", "d2d4", 500), 2) == 0.3
    assert round(cm._verify_claim(board, "g1f3", "d2d4", 500), 2) == 0.3  # from the verdicts, no third search
    assert len(calls) == 2
    cm._verdicts.clear()


def _coach_game(moves, annotations):
    rec = types.SimpleNamespace(kind="game", game_state={"moves": moves, "annotations": annotations}, id="g")
    return types.SimpleNamespace(boards=[rec])


SICILIAN = ["e4", "c5", "Nf3", "d6", "d4", "cxd4", "Nxd4", "e6", "Nc3", "a6", "Bb5+", "axb5"]
PGN = "1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 e6 5. Nc3 a6 6. Bb5+ axb5 0-1"
FEN_6 = "rnbqkbnr/1p3ppp/p2pp3/8/3NP3/2N5/PPP2PPP/R1BQKB1R w KQkq - 0 6"


def test_the_review_names_the_better_move_the_game_told():
    session = _coach_game(SICILIAN, [{"ply": 11, "san": "Bb5+", "verdict": "blunder", "cp_loss": 470, "best": "Qf3"}])
    told = game_mode.told_better_moves(session, PGN)
    assert told == {11: "Qf3"}
    scan = {"critical_moments": [{"move_number": 6, "side": "white", "move": "Bb5+", "best_move": "g4",
                                  "best_line": "g4 b5 a3", "fen_before": FEN_6, "eval_before": 0.6,
                                  "eval_after": -2.9, "type": "blunder"}]}
    review = cm.as_told_in_game(scan, told)
    assert review["critical_moments"][0]["best_move"] == "Qf3"
    assert review["critical_moments"][0]["best_line"] == "Qf3"
    assert scan["critical_moments"][0]["best_move"] == "g4"  # the scan's own (cached) result is not changed


def test_another_game_or_a_move_that_does_not_fit_changes_nothing():
    session = _coach_game(SICILIAN, [{"ply": 11, "san": "Bb5+", "verdict": "blunder", "best": "Qf3"}])
    assert game_mode.told_better_moves(session, "1. d4 d5 2. c4 e6 1-0") == {}
    scan = {"critical_moments": [{"move_number": 6, "side": "white", "move": "Bb5+", "best_move": "g4",
                                  "fen_before": FEN_6}]}
    assert cm.as_told_in_game(scan, {}) is scan
    assert cm.as_told_in_game(scan, {11: "Qh8"}) is scan  # not a move of the position


def test_close_engine_lines_are_told_as_equal():
    opera = {"lines": [{"pv": "b3b7 e7b4", "score": 2.4}, {"pv": "b1c3 c7c6", "score": 2.1},
                       {"pv": "e1g1 c7c6", "score": 1.6}]}
    note = stockfish.close_lines_note(opera)
    assert note and "b3b7, b1c3" in note and "e1g1" not in note
    assert stockfish.close_lines_note({"lines": [{"pv": "a2a3", "score": 3.0}, {"pv": "h2h3", "score": 1.0}]}) is None
    assert stockfish.close_lines_note({"lines": [{"pv": "a2a3", "score": 9.0, "mate_in": 2},
                                                 {"pv": "h2h3", "score": 8.9}]}) is None
    assert stockfish.close_lines_note({"lines": [{"pv": "a2a3", "score": 0.3}]}) is None
