"""Unit tests for scripts/positional_detectors.py on hand-made positions."""

import os
import sys

import chess
import pytest

sys.path.insert(
    0,
    os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "scripts"),
)

from positional_detectors import (  # noqa: E402
    DETECTORS,
    ISOLATED_PAWN,
    LUFT,
    OPEN_FILE,
    OUTPOST,
    idea_moves,
    is_idea_move,
    isolated_pawns,
    min_gap,
    open_files,
    outposts,
    tap_answer,
)
from verify_positional_exercises import rejudge  # noqa: E402

# The three pilot cards' own diagrams.
CARD_OUTPOST = "2rr1bk1/pp3p1p/3p2pq/3Np3/4P1PP/P4P2/1P6/1K1R1Q1R w - - 0 1"
CARD_OPEN_FILE = "r3rk2/5pp1/p1p2n1p/1p5q/4P3/2NR1PP1/PP1Q2KP/2R5 w - - 0 1"
CARD_ISOLATED = "3r2k1/8/p5pb/1p1p1p2/8/P1P3P1/1PK4P/3R1B2 w - - 0 1"


def b(fen):
    return chess.Board(fen)


def names(squares):
    return {chess.square_name(s) for s in squares}


def mv(board, san):
    return board.parse_san(san)


# --- outpost -------------------------------------------------------------

def test_card_outpost_d5_is_white_outpost():
    assert "d5" in names(outposts(b(CARD_OUTPOST), chess.WHITE))


def test_outpost_unique_tap():
    # White: e4 pawn guards d5, no black c/e pawn can ever hit it; Black has no knight.
    board = b("6k1/pp3ppp/3p4/8/4P3/8/PP3PPP/3N2K1 w - - 0 1")
    assert names(outposts(board, chess.WHITE)) == {"d5"}
    assert outposts(board, chess.BLACK) == set()
    assert tap_answer(OUTPOST, board) == "d5"


def test_outpost_negative_enemy_pawn_can_attack():
    # A black c7 pawn can come to c6 and hit d5: not an outpost.
    board = b("6k1/ppp2ppp/3p4/8/4P3/8/PP3PPP/3N2K1 w - - 0 1")
    assert "d5" not in names(outposts(board, chess.WHITE))
    assert tap_answer(OUTPOST, board) is None


def test_outpost_negative_no_knight_or_no_pawn_support():
    assert outposts(b("6k1/pp3ppp/3p4/8/4P3/8/PP3PPP/3B2K1 w - - 0 1"), chess.WHITE) == set()
    assert "d5" not in names(outposts(b("6k1/pp3ppp/3p4/8/8/8/PP3PPP/3N2K1 w - - 0 1"), chess.WHITE))


def test_outpost_black_side():
    # Mirror: black e5 pawn guards d4, no white c/e pawn left behind it.
    board = b("3n2k1/pp3ppp/8/4p3/8/3P4/PP3PPP/6K1 b - - 0 1")
    assert names(outposts(board, chess.BLACK)) == {"d4"}


def test_outpost_idea_move():
    board = b("6k1/pp3ppp/3p4/8/4P3/2N5/PP3PPP/6K1 w - - 0 1")
    assert is_idea_move(OUTPOST, board, mv(board, "Nd5"))
    assert not is_idea_move(OUTPOST, board, mv(board, "Nb5"))
    assert [board.san(m) for m in idea_moves(OUTPOST, board)] == ["Nd5"]


def test_outpost_capture_is_not_the_idea():
    board = b("6k1/pp3ppp/3p4/3r4/4P3/2N5/PP3PPP/6K1 w - - 0 1")
    assert not is_idea_move(OUTPOST, board, mv(board, "Nxd5"))


# --- open file -----------------------------------------------------------

def test_card_open_file_is_d():
    assert tap_answer(OPEN_FILE, b(CARD_OPEN_FILE)) == "d"


def test_open_file_negative_two_open_files():
    board = b("r5k1/pp3ppp/8/8/8/8/PP3PPP/R5K1 w - - 0 1")
    assert {chess.FILE_NAMES[f] for f in open_files(board)} == {"c", "d", "e"}
    assert tap_answer(OPEN_FILE, board) is None


def test_open_file_negative_no_rooks():
    assert tap_answer(OPEN_FILE, b("6k1/pp2pppp/8/8/8/8/PP2PPPP/6K1 w - - 0 1")) is None


def test_open_file_idea_move():
    board = b("r5k1/pp2pppp/8/8/8/8/PP2PPPP/R5K1 w - - 0 1")
    assert open_files(board) == {2, 3}
    assert is_idea_move(OPEN_FILE, board, mv(board, "Rd1"))
    assert is_idea_move(OPEN_FILE, board, mv(board, "Rc1"))
    assert not is_idea_move(OPEN_FILE, board, mv(board, "Rb1"))
    assert not is_idea_move(OPEN_FILE, board, mv(board, "Kf1"))


def test_open_file_move_along_the_file_is_not_the_idea():
    board = b("6k1/pp2pppp/8/8/8/8/PP2PPPP/3R2K1 w - - 0 1")
    assert not is_idea_move(OPEN_FILE, board, mv(board, "Rd7"))


# --- isolated pawn -------------------------------------------------------

def test_card_isolated_pawn_is_d5():
    assert tap_answer(ISOLATED_PAWN, b(CARD_ISOLATED)) == "d5"


def test_isolated_negative_two_isolated_pawns():
    board = b("6k1/p4ppp/8/3p4/8/8/PP3PPP/6K1 w - - 0 1")
    assert names(isolated_pawns(board, chess.BLACK)) == {"a7", "d5"}
    assert tap_answer(ISOLATED_PAWN, board) is None


def test_isolated_tap_rim_pawn_is_not_an_answer():
    # The only isolated pawn is on the a-file (or h-file): no tap answer.
    assert tap_answer(ISOLATED_PAWN, b("6k1/p4ppp/8/8/8/8/PP3PPP/6K1 w - - 0 1")) is None
    assert tap_answer(ISOLATED_PAWN, b("6k1/ppp4p/8/8/8/8/PPP2PP1/6K1 w - - 0 1")) is None
    # Central files c and f still count.
    assert tap_answer(ISOLATED_PAWN, b("6k1/pp3ppp/8/8/2P5/8/5PPP/6K1 w - - 0 1")) == "c4"
    assert tap_answer(ISOLATED_PAWN, b("6k1/pp3ppp/8/8/5P2/8/PPP5/6K1 w - - 0 1")) == "f4"


def test_isolated_tap_extra_rim_isolani_is_ambiguous():
    # d5 is central, but a7 is isolated too: still two isolated pawns.
    assert tap_answer(ISOLATED_PAWN, b("6k1/p4ppp/8/3p4/8/8/PP2PPPP/6K1 w - - 0 1")) is None


def test_isolated_negative_none():
    assert tap_answer(ISOLATED_PAWN, b("6k1/pp3ppp/8/8/8/8/PP3PPP/6K1 w - - 0 1")) is None


def test_isolated_idea_moves():
    # Black isolated d5. Blockade on d4, attack it, or win it.
    board = b("6k1/pp3ppp/8/3p4/8/1N3N2/PP3PPP/6K1 w - - 0 1")
    sans = {board.san(m) for m in idea_moves(ISOLATED_PAWN, board)}
    assert "Nbd4" in sans and "Nfd4" in sans  # blockade
    assert "Nc5" not in sans
    assert "Ne1" not in sans
    board = b("6k1/pp3ppp/8/3p4/8/5B2/PP3PPP/6K1 w - - 0 1")
    assert not is_idea_move(ISOLATED_PAWN, board, mv(board, "Bg4"))
    board = b("6k1/pp3ppp/8/3p4/8/8/PP3PPP/3R2K1 w - - 0 1")
    # Rook already hits d5 from d1: sliding along the file is not a new attack.
    assert not is_idea_move(ISOLATED_PAWN, board, mv(board, "Rd2"))
    board = b("6k1/pp3ppp/8/3p4/8/8/PP3PPP/4R1K1 w - - 0 1")
    assert is_idea_move(ISOLATED_PAWN, board, mv(board, "Rd1"))
    assert is_idea_move(ISOLATED_PAWN, board, mv(board, "Re5"))
    board = b("6k1/pp3ppp/8/3p4/4N3/8/PP3PPP/6K1 w - - 0 1")
    assert is_idea_move(ISOLATED_PAWN, board, mv(board, "Nc3"))  # c3 hits d5, e4 did not
    board = b("6k1/pp3ppp/8/3p4/2B5/8/PP3PPP/6K1 w - - 0 1")
    assert is_idea_move(ISOLATED_PAWN, board, mv(board, "Bxd5"))


def test_isolated_own_pawn_is_not_a_target():
    board = b("6k1/pp3ppp/8/8/3P4/5N2/PP3PPP/6K1 w - - 0 1")
    assert idea_moves(ISOLATED_PAWN, board) == []


def test_unknown_card():
    with pytest.raises(ValueError):
        tap_answer("Z9·9", b(CARD_ISOLATED))


# --- find-the-move gap -----------------------------------------------------
# Product owner, 2026-12-19: 0.5 pawns for exactly these nine cards, 0.7 for every other card.
SHORT_GAP_CARDS = {"B1·1", "C2·9", "C4·4", "D1·1", "D1·4", "F1·3", "F1·4", "G1·2", "I1·3"}


def test_gap_is_short_for_exactly_the_nine_cards():
    for card in [*DETECTORS, OUTPOST, OPEN_FILE, ISOLATED_PAWN]:
        assert min_gap(card) == (0.5 if card in SHORT_GAP_CARDS else 0.7), card


def move_verdict(card, fen, best, gap, runner_gap=None, ev=1.0):
    return {"card": card, "type": "move", "fen": fen, "answer": "a1a1",
            "verdict": {"eval": ev, "best": best, "gap": gap, "runner_gap": gap if runner_gap is None else runner_gap}}


LUFT_FEN = "6k1/1p1r1p1p/p4p2/3qn3/P1N3b1/1Q6/5PPP/R3R1K1 w - - 0 25"  # h3 makes luft (TWIC, stage 1 gap 0.58)


def test_rejudge_short_gap_card():
    ok = rejudge(move_verdict(LUFT, LUFT_FEN, "h2h3", 0.58))
    assert ok["verdict"]["ok"] and ok["answer"] == "h2h3"
    assert rejudge(move_verdict(LUFT, LUFT_FEN, "h2h3", 0.49))["verdict"]["reason"] == "gap < 0.5 to best non-idea move"
    assert rejudge(move_verdict(LUFT, LUFT_FEN, "h2h3", 0.9, 0.4))["verdict"]["reason"] == "gap < 0.5 to runner-up idea move"
    assert rejudge(move_verdict(LUFT, LUFT_FEN, "h2h3", 0.9, ev=-0.6))["verdict"]["reason"] == "losing after the move"
    assert rejudge(move_verdict(LUFT, LUFT_FEN, "b3b4", 0.9))["verdict"]["reason"] == "best move is not the idea"


def test_rejudge_keeps_0_7_for_other_cards():
    fen = "r5k1/pp2pppp/8/8/8/8/PP2PPPP/R5K1 w - - 0 1"
    assert rejudge(move_verdict(OPEN_FILE, fen, "a1d1", 0.7))["verdict"]["ok"]
    v = rejudge(move_verdict(OPEN_FILE, fen, "a1d1", 0.58))
    assert v["verdict"]["reason"] == "gap < 0.7 to best non-idea move" and v["answer"] == "a1a1"
