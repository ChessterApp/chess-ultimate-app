"""03.12 (production, the Opera Game's move 8): the compare_variations tool tells close lines as equal, and a first
line a little further ahead is checked by one deeper search of the two moves before the model reads it as «stronger».
"""
import json

import chess

from src.tools import compare_variations as cv
from src.tools import critical_moments as cm
from src.tools import stockfish

OPERA_8 = "rn2kb1r/ppp1qppp/5n2/4p3/2B1P3/1Q6/PPP2PPP/RNB1K2R w KQkq - 4 8"


def _tool(monkeypatch, scores, deeper=None, seen=None):
    lines = [{"pv": f"{uci} e7b4", "score": score} for uci, score in scores]
    monkeypatch.setattr(cv, "analyze_position", lambda **kw: {"lines": lines, "depth": kw.get("depth")})

    def verify(board, played, instead, max_ms):
        if seen is not None:
            seen.append((board.fen(), played, instead))
        return deeper

    monkeypatch.setattr(cm, "_verify_claim", verify)
    return json.loads(cv._handle_compare_variations({"fen": OPERA_8}))


def test_close_lines_are_told_as_equal_without_a_search(monkeypatch):
    seen = []
    out = _tool(monkeypatch, [("b3b7", 2.4), ("b1c3", 2.1), ("e1g1", 1.2)], deeper=5.0, seen=seen)
    assert "b3b7, b1c3" in out["equal_moves_note"] and "e1g1" not in out["equal_moves_note"]
    assert seen == []


def test_a_gap_of_the_shallow_search_is_checked_deeper(monkeypatch):
    seen = []
    out = _tool(monkeypatch, [("b3b7", 3.86), ("b1c3", 2.46)], deeper=0.3, seen=seen)
    assert "By a deeper search of just the two, b3b7 and b1c3 are equally good" in out["equal_moves_note"]
    assert seen == [(OPERA_8, "b1c3", "b3b7")]


def test_a_gap_the_deeper_search_keeps_stands(monkeypatch):
    out = _tool(monkeypatch, [("b3b7", 3.86), ("b1c3", 2.46)], deeper=1.3)
    assert "equal_moves_note" not in out
    out = _tool(monkeypatch, [("b3b7", 3.86), ("b1c3", 2.46)], deeper=None)
    assert "equal_moves_note" not in out


def test_a_clear_first_line_is_not_searched_again(monkeypatch):
    seen = []
    out = _tool(monkeypatch, [("b3b7", 5.0), ("b1c3", 2.0)], deeper=0.0, seen=seen)
    assert "equal_moves_note" not in out and seen == []


def test_analyze_position_checks_the_gap_too(monkeypatch):
    monkeypatch.setattr(stockfish, "analyze_cached",
                        lambda **kw: {"lines": [{"pv": "b3b7 e7b4", "score": 3.5}, {"pv": "b1c3 c7c6", "score": 2.5}],
                                      "best_move": "b3b7"})
    monkeypatch.setattr(cm, "_verify_claim", lambda board, played, instead, ms: 0.4)
    out = json.loads(stockfish._handle_analyze_position({"fen": OPERA_8}))
    assert "b3b7 and b1c3 are equally good" in out["equal_moves_note"]


def test_the_note_without_a_position_is_as_before():
    lines = {"lines": [{"pv": "b3b7", "score": 3.5}, {"pv": "b1c3", "score": 2.5}]}
    assert stockfish.close_lines_note(lines) is None
    assert chess.Board(OPERA_8).is_valid()
