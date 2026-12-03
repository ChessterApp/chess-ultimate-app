"""03.12 (stand run of the tester's Opera Game question): what the server says about a move of the game is proved.

«А что было лучше на 8 ходу — конь c3 или ферзь бьёт b7?» The idea note said of 8.Qxb7 Qb4+ «a fork of the bishop,
the queen and the king … the queen on b7 is TRAPPED, so it is lost» — 9.Qxb4 trades queens and White is a pawn up — and
the coach told the student the queen was lost. And the note had nothing of the game's own move, so the model chose
between the two itself («Qxb7 даже чуть точнее»).

- «a fork» is said of a move only when it wins by exchange count against every reply;
- «trapped, so it is lost» is said of a piece only when it is lost whatever its side answers;
- an idea at an earlier moment of the game is compared with the move the game made there;
- the review tool's result carries the «not listed is not a missed chance» rule the review block has.
"""
import json
import os
import shutil

import chess
import pytest

from src import hypothetical
from src.position_facts import describe_move
from src.review_moments import NOT_LISTED_RULE

OPERA_8 = "rn2kb1r/ppp1qppp/5n2/4p3/2B1P3/1Q6/PPP2PPP/RNB1K2R w KQkq - 4 8"
AFTER_QXB7 = "rn2kb1r/pQp1qppp/5n2/4p3/2B1P3/8/PPP2PPP/RNB1K2R b KQkq - 0 8"


def test_a_check_that_trades_queens_is_not_a_fork():
    board = chess.Board(AFTER_QXB7)
    told = describe_move(board, board.parse_san("Qb4+"))
    assert "fork" not in told
    assert "with check" in told


def test_a_fork_that_wins_is_still_a_fork():
    board = chess.Board("r3kbnr/ppp2ppp/2n5/1N1qp3/8/8/PPPP1PPP/R1BQKB1R w KQkq - 0 1")
    told = describe_move(board, board.parse_san("Nxc7+"))
    assert "a fork of" in told and "king e8" in told


def test_a_queen_that_can_take_the_attacker_is_not_trapped():
    why = hypothetical._reply_point(chess.Board(AFTER_QXB7), "Qb4+") or ""
    assert "TRAPPED" not in why
    assert "fork" not in why


def test_a_bishop_with_no_retreat_is_trapped():
    # Noah's Ark: …c4 and the bishop b3 has nowhere to go.
    board = chess.Board()
    for san in "e4 e5 Nf3 Nc6 Bb5 a6 Ba4 d6 d4 b5 Bb3 Nxd4 Nxd4 exd4 Qxd4 c5 Qd5 Be6 Qc6+ Bd7 Qd5".split():
        board.push_san(san)
    why = hypothetical._reply_point(board, "c4") or ""
    assert "the white bishop on b3 is TRAPPED" in why


def _looks(monkeypatch, pawns_by_placement):
    """analyze_timed answering with a fixed evaluation (for the side to move) per position."""
    def fake(fen, movetime_ms, multipv=1, min_depth=None):
        key = fen.split(" ")[0]
        score = pawns_by_placement.get(key, 0.0)
        return {"lines": [{"score": score, "pv": "", "depth": 14}]}

    monkeypatch.setattr(hypothetical, "analyze_timed", fake)


def _idea(board, san):
    return {"san": san, "legal": True, "move": board.parse_san(san)}


def _after(board, san):
    b = board.copy(stack=False)
    b.push_san(san)
    return b.fen().split(" ")[0]


def _compared(monkeypatch, gain, seen=None):
    """The deeper search of the two moves answering *gain* (the idea over the game's move, for the side to move)."""
    from src.tools import critical_moments as cm

    def fake(board, played, instead, max_ms):
        if seen is not None:
            seen.append((board.fen(), played, instead, max_ms))
        return gain

    monkeypatch.setattr(cm, "_verify_claim", fake)


def test_an_idea_close_to_the_games_move_is_its_equal(monkeypatch):
    board = chess.Board(OPERA_8)
    # The two short looks disagree by 0.9 (the stand, 03.12) — the one deeper search of both says 0.3.
    _looks(monkeypatch, {board.fen().split(" ")[0]: 3.2, _after(board, "Qxb7"): -3.5})
    seen = []
    _compared(monkeypatch, 0.3, seen)
    note = hypothetical.hypothetical_notes(OPERA_8, [_idea(board, "Qxb7")], 300, True, "Nc3")["note"]
    last = note.split("\n")[-1]
    assert "The game's own move here was 8.Nc3" in last
    assert "Qxb7 and the game's Nc3 are EQUALLY good" in last
    assert "stronger than" not in last
    assert seen == [(OPERA_8, "b1c3", "b3b7", hypothetical.COMPARE_MS)]


def test_a_weaker_idea_is_told_weaker_and_a_stronger_one_stronger(monkeypatch):
    board = chess.Board(OPERA_8)
    _looks(monkeypatch, {board.fen().split(" ")[0]: 3.2, _after(board, "a3"): -1.0, _after(board, "Qxb7"): -4.5})
    _compared(monkeypatch, -1.7)
    weaker = hypothetical.hypothetical_notes(OPERA_8, [_idea(board, "a3")], 300, True, "Nc3")["note"].split("\n")[-1]
    assert "The game's Nc3 is stronger than a3, by about 1.7 pawns" in weaker
    _compared(monkeypatch, 1.8)
    stronger = hypothetical.hypothetical_notes(OPERA_8, [_idea(board, "Qxb7")], 300, True, "Nc3")["note"].split("\n")[-1]
    assert "Qxb7 is stronger than the game's Nc3, by about 1.8 pawns" in stronger


def test_a_comparison_that_did_not_get_deep_enough_chooses_nothing(monkeypatch):
    board = chess.Board(OPERA_8)
    _looks(monkeypatch, {board.fen().split(" ")[0]: 3.2, _after(board, "Qxb7"): -3.5})
    _compared(monkeypatch, None)
    last = hypothetical.hypothetical_notes(OPERA_8, [_idea(board, "Qxb7")], 300, True, "Nc3")["note"].split("\n")[-1]
    assert "have not been compared deeply enough: do not say which of the two is stronger" in last
    assert "EQUALLY" not in last and "stronger than" not in last


def test_for_black_the_move_number_is_blacks(monkeypatch):
    board = chess.Board("rn1qkbnr/ppp2ppp/8/4p3/2B1P3/5Q2/PPP2PPP/RNB1K2R b KQkq - 1 6")  # the Opera Game, 6...?
    _looks(monkeypatch, {board.fen().split(" ")[0]: -1.2, _after(board, "Qf6"): 1.2})
    _compared(monkeypatch, 1.7)
    last = hypothetical.hypothetical_notes(board.fen(), [_idea(board, "Qf6")], 300, True, "Nf6")["note"].split("\n")[-1]
    assert "The game's own move here was 6...Nf6" in last
    assert "Qf6 is stronger than the game's Nf6, by about 1.7 pawns" in last


def test_without_a_game_move_the_note_is_as_before(monkeypatch):
    board = chess.Board(OPERA_8)
    _looks(monkeypatch, {board.fen().split(" ")[0]: 3.2, _after(board, "Qxb7"): -2.9})
    seen = []
    _compared(monkeypatch, 0.3, seen)
    note = hypothetical.hypothetical_notes(OPERA_8, [_idea(board, "Qxb7")], 300, True)["note"]
    assert "The game's own move" not in note
    assert seen == []


@pytest.mark.skipif(not (os.environ.get("STOCKFISH_PATH") or shutil.which("stockfish")),
                    reason="needs a local Stockfish")
def test_the_real_search_puts_the_two_moves_of_move_8_together():
    """Stockfish itself, the two moves in one search: Qxb7 and Nc3 are within the margin (the tester's engine line at
    depth 16 had them 0.3 apart; Lichess at depth 48 prefers Nc3)."""
    from src.tools import critical_moments as cm
    from src.tools import stockfish

    stockfish.clear_analysis_cache()
    board = chess.Board(OPERA_8)
    gain = cm._verify_claim(board, "b1c3", "b3b7", 6000)
    assert gain is not None
    assert abs(gain) <= hypothetical.EQUAL_PAWNS, gain


def test_the_review_tool_carries_the_not_listed_rule(monkeypatch):
    from src.tools import critical_moments as cm

    monkeypatch.setattr(cm, "find_critical_moments",
                        lambda pgn, threshold=cm.DEFAULT_THRESHOLD: {"critical_moments": [], "total_moves": 3})
    out = json.loads(cm._handle_find_critical_moments({"pgn": "1. e4 e5 2. Nf3"}))
    assert NOT_LISTED_RULE in out["not_listed"]


def test_the_review_block_says_the_same_rule():
    from src.prompt_builder import review_block

    block = review_block({"critical_moments": [], "total_moves": 3})
    assert NOT_LISTED_RULE in block
