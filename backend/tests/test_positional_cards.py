"""Unit tests for the per-card detectors in scripts/positional_detectors.py
(the 61 positional cards beyond the pilot), on hand-made positions and on
each card's own diagram (backend/data/pattern_cards_seed.json)."""

import json
import os
import sys

import chess
import pytest

BACKEND = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(BACKEND, "scripts"))

from positional_detectors import DETECTORS, idea_moves, is_idea_move, tap_answer  # noqa: E402

with open(os.path.join(BACKEND, "data", "pattern_cards_seed.json")) as f:
    DIAGRAM = {c["card_id"]: c["fen"] for c in json.load(f)}


def diagram(card, turn="w"):
    return chess.Board(f"{DIAGRAM[card]} {turn} - - 0 1")


def board(fen):
    return chess.Board(fen if " " in fen else f"{fen} w - - 0 1")


def sans(card, b):
    return {b.san(m) for m in idea_moves(card, b)}


# (card, fen or "diagram", expected tap answer — None means no unique answer)
TAPS = [
    # A2·1 Pawn Islands: Black's lone a5 pawn, three islands against two.
    ("A2·1", "diagram", "a5"),
    ("A2·1", "6k1/p4ppp/8/8/8/8/P4PPP/6K1", None),  # two islands each
    # A2·2 / A2·4 Pawn chains: the head of the only chain, if it leans that way.
    ("A2·2", "diagram", "d5"),
    ("A2·2", "6k1/5ppp/8/4P3/3P4/2P5/1P6/6K1", None),  # leans to the kingside
    ("A2·4", "6k1/5ppp/8/4P3/3P4/2P5/1P6/6K1", "e5"),
    ("A2·4", "diagram", None),  # two chains: b2–e5 and f7–c4
    # A3·1 Non-isolated doubled: the file.
    ("A3·1", "diagram", "c"),
    ("A3·1", "6k1/pp3ppp/p7/8/8/5P2/PP3PPP/6K1", None),  # doubled a-pawns: rim, not a tap answer
    ("A3·2", "6k1/p4ppp/p7/8/8/8/2P2PPP/6K1", None),  # doubled isolated a-pawns
    ("A3·1", "6k1/1pp2ppp/2p5/8/8/5P2/PP3PPP/6K1", None),  # two doubled files
    ("A3·1", "diagram:A3·2", None),  # the doubled pawns are isolated
    # A3·2 Isolated doubled.
    ("A3·2", "diagram", "d"),
    ("A3·2", "diagram:A3·1", None),
    # A3·3 Backward pawn: c6, on the half-open c-file, c5 covered by d4.
    ("A3·3", "diagram", "c6"),
    ("A3·3", "6k1/p4ppp/2p5/3p4/2PP4/8/PP3PPP/6K1", None),  # c4 pawn: c-file not half-open
    # A3·7 Wedge pawn.
    ("A3·7", "diagram", "f6"),
    ("A3·7", "2n1b1k1/p1r1pp1p/3q1Pp1/1p1P4/4B3/P3QP2/1B4KP/3R4", None),  # e7 pawn can take it
    # B3·1 Weak squares: d5 after ...c5 (the card has d4 for White too, so a pawn on d3 → e3 here).
    ("B3·1", "3r4/4bkp1/1p1p3p/2p5/2P5/2N1P3/5PPP/3R1K2", "d5"),
    ("B3·1", "diagram", None),  # d5 and d4: two holes
    # B3·3 Promotion square.
    ("B3·3", "diagram", "f8"),
    ("B3·3", "6k1/5P2/8/8/8/8/p7/6K1", None),  # two far passed pawns
    # B3·4 Pawn blockade: the square in front of the passed d4 pawn.
    ("B3·4", "diagram", "d3"),
    ("B3·4", "1q1r2k1/1p3pbp/6p1/8/8/PQ1N1P2/1P4PP/1K5R", None),  # no passed pawn
    # B3·6 Key square.
    ("B3·6", "diagram", "d4"),
    ("B3·6", "2rq2k1/ppn1rppp/1b6/3p4/4p3/1QBPP1PP/PPN2RP1/3R2K1", None),  # a white d-pawn
    # B4·1 Half-open file: the c-file with the white rooks.
    ("B4·1", "diagram", "c"),
    ("B4·1", "r2r1k2/2p5/1p1b1pp1/pP1p1b1p/P2P3P/3NP1P1/4BP2/6K1", None),  # no rook on a half-open file
    # C2·1 Strong knight (the card has a strong black knight on e4 too).
    ("C2·1", "4qrk1/1b5p/p3p1p1/1p1pN3/1P1Q1P2/2PB2P1/6KP/2R5", "e5"),
    ("C2·1", "diagram", None),
    ("C2·2", "diagram", "a5"),
    ("C2·2", "6k1/5p2/6p1/n4pb1/8/1P4P1/P3N3/3K1B2", None),  # nothing covers b7/c6
    ("C2·3", "diagram", "c4"),
    ("C2·3", "5rk1/3R1pp1/5p1p/pp6/P1B1P3/1P2KP2/5P2/8", None),  # the b5 pawn hits c4
    ("C2·5", "diagram", "c8"),
    ("C2·5", "1b6/1k2r2p/p1p3pP/P2p1p2/1P1P4/1B3PP1/6K1/2R5", None),  # bishops of opposite colour
    ("C2·6", "diagram", "d7"),
    ("C2·6", "2kr3r/ppq1npp1/2n1p2p/2ppPb2/3P4/P1PB1NP1/1P1N1P1P/R2Q1RK1", None),  # bishop outside the chain
    ("C2·6", "r1q2rk1/p1p2ppp/np3n2/3p4/2PP4/P2QPN2/5PPP/R1B1K2R", None),  # undeveloped c1 bishop
    ("C3·1", "diagram", "d8"),
    ("C3·1", "5bk1/pr4p1/1n4p1/6N1/5p1P/P4P2/2N3P1/3R3K", None),  # no pin
    ("C3·2", "diagram", "b5"),
    ("C3·2", "8/1p5p/3p1kp1/1r1Pp3/4P3/P5P1/4K3/1R6", None),  # without the b4 pawn the rook is free
    ("C3·4", "diagram", "b4"),
    ("C3·4", "6k1/5p1p/5pp1/8/1P6/6P1/5P1P/1R4K1", None),  # only one side has a rook
    ("C3·5", "diagram", "c8"),
    ("C3·5", "r3r3/1ppn1p1k/p5pp/8/3P4/1P3N2/PB3PPP/R4RK1", None),
    ("C3·6", "diagram", "d4"),
    ("C3·6", "4q1k1/pr3ppn/4p2p/1ppn3b/1P1Q4/P4NP1/4PPBP/1N1R2K1", None),  # c5 pawn hits d4
    ("C3·7", "diagram", "d7"),
    ("C3·7", "8/3R1kpp/8/8/8/8/5PPP/6K1", None),  # the king is off its back rank
    ("C3·8", "diagram", "a6"),
    ("C3·8", "2kr1r2/p1pn1bpp/1p1q1p2/3P4/2P1P3/4BB2/P1Q3PP/RR4K1", None),  # queen in the centre
    ("C4·1", "diagram", "e4"),
    ("C4·1", "8/3n2p1/3k1p2/2p5/4KP2/8/6PP/4N3", None),  # both kings central
]


@pytest.mark.parametrize("card,fen,expected", TAPS)
def test_tap(card, fen, expected):
    if fen.startswith("diagram"):
        b = diagram(fen.split(":")[1] if ":" in fen else card)
    else:
        b = board(fen)
    assert tap_answer(card, b) == expected


# (card, fen or "diagram", SAN, is it the idea?)
MOVES = [
    ("A2·1", "diagram", "Qa4", True),
    ("A2·1", "diagram", "Qh4", False),
    ("A2·2", "diagram", "Rc1", True),  # the card's move
    ("A2·2", "diagram", "h4", False),
    ("A2·4", "diagram", "f4", True),  # the card's move
    ("A2·4", "diagram", "a4", False),
    ("A2·3", "diagram", "b5", True),  # the card's move
    ("A2·3", "diagram", "h3", False),
    ("A2·3", "8/8/p1k1p1p1/5p1p/PP6/5PP1/7P/6K1", "b5", False),  # enemy king next to the majority
    ("A2·5", "diagram", "f4", True),  # the card's moves
    ("A2·5", "diagram", "e5", True),
    ("A2·5", "diagram", "Kd3", False),
    ("A2·5", "5k2/6pp/5p2/8/4P3/4BPP1/4K2P/8", "f4", False),  # just a pawn up: no queenside minority
    ("A3·1", "diagram", "e5", True),  # the card's move
    ("A3·1", "diagram", "b4", False),  # 2 v 3 on the queenside
    ("A3·1", "diagram", "Kf3", False),
    ("A3·2", "diagram", "Nf4", True),
    ("A3·2", "diagram", "h3", False),
    ("A3·2", "1r4k1/5qpp/5b2/1p1p4/3p4/1Q6/1P3PPP/3RN1K1", "Nd3", True),  # blockade
    ("A3·3", "diagram", "Qa4", True),  # hits c6
    ("A3·3", "r1rqb1k1/p3np2/2p2bpp/3p4/3P4/P1RNPN1P/2Q1BPP1/R5K1", "Nc5", True),  # the hole
    ("A3·3", "diagram", "h4", False),
    ("A3·5", "diagram", "e4", True),  # the card's move
    ("A3·5", "diagram", "Kf2", False),
    ("A3·6", "rnb1kb1r/pp2pppp/2p2n2/3p4/3P1B2/P1N1P3/1qP2PPP/R2QKBNR w KQkq - 0 7", "Na4", True),
    ("A3·6", "rnb1kb1r/pp2pppp/2p2n2/3p4/3P1B2/P1N1P3/1qP2PPP/R2QKBNR w KQkq - 0 7", "Nb5", False),
    ("A3·7", "diagram", "Qh6", True),  # the card's move
    ("A3·7", "diagram", "Qe2", False),
    ("A3·7", "6k1/5p1p/6p1/5P2/8/8/8/6K1", "f6", True),  # drives the wedge in
    ("B1·1", "diagram", "b4", True),
    ("B1·1", "diagram", "Qc2", False),
    ("B1·1", "2r2rk1/pp2bn1p/1qn1p1p1/3p1p2/3P1P2/P5N1/1P1BN1PP/2RQ1RK1", "b4", False),  # e-file not locked
    ("B1·2", "diagram", "e5", True),  # the threat in the card
    ("B1·2:b", "diagram", "c5", True),  # the card's answer
    ("B1·2:b", "diagram", "a6", False),
    ("B1·3", "diagram", "Re4", True),  # the card's move
    ("B1·3", "diagram", "Bd2", False),
    ("B1·3", "4k2r/2r1bppp/pn3q2/1p6/3p4/4PB2/PPP2PPP/R1BQR1K1", "Re2", False),  # two centre pawns
    ("B1·4", "diagram", "Nc3", True),  # the card's moves
    ("B1·4", "diagram", "Bb2", True),
    ("B1·4", "diagram", "h4", False),
    ("B1·5", "3q1k2/2p1nrbp/1p1p2p1/p7/4QP2/1P1B1NP1/P1P3KP/4R3", "Nd4", True),
    ("B1·5", "3q1k2/2p1nrbp/1p1p2p1/p7/4QP2/1P1B1NP1/P1P3KP/4R3", "Ng5", False),
    ("B1·5", "3q1k2/2p1nrbp/1p1p2p1/p3P3/4Q3/1P1B1NP1/P1P3KP/4R3", "Nd4", False),  # a pawn on e5
    ("B2·1", "diagram", "Nd3", True),  # the card's move
    ("B2·1", "diagram", "Rc2", False),
    ("B2·1:b", "diagram", "Rb8", False),  # Black has no kingside space
    ("B2·2", "diagram", "Qc2", True),  # the card's move
    ("B2·2", "diagram", "Rab1", False),
    ("B2·3", "diagram", "Bd3", True),  # the card's move
    ("B2·3", "diagram", "Bg3", False),
    ("B3·1", "diagram", "Nd5", True),  # the card's move
    ("B3·1", "diagram", "Nb5", False),  # b5 is a hole too, but off the central files
    ("B3·3", "8/5P2/pk6/5p2/1q2B2p/7P/6P1/6NK", "Bd5", False),  # d5 doesn't see f8
    ("B3·3", "8/5P2/pk6/5p2/1q5p/3B3P/6P1/6NK", "Ba6", False),  # capture
    ("B3·3", "8/5P2/pk6/5p2/1q5p/2B4P/6P1/6NK", "Bb4", False),
    ("B3·3", "8/5P2/pk6/5p2/1q5p/4B2P/6P1/6NK", "Bh6", True),  # the card's bishop route
    ("B3·4", "1q1r2k1/1p3pbp/6p1/8/3p4/PQ3P2/1P4PP/1K2N2R", "Nd3", True),
    ("B3·4", "1q1r2k1/1p3pbp/6p1/8/3p4/PQ3P2/1P4PP/1K1R3R", "Rd3", False),  # a rook is wasted on it
    ("B3·5", "diagram", "h5", True),  # the card's move
    ("B3·5", "diagram", "Bf7", True),  # a light square in Black's camp
    ("B3·5", "diagram", "Nf5", False),  # light, but the g6 pawn hits it
    ("B3·5", "diagram", "Ne4", False),  # still in White's own half
    ("B3·6", "diagram", "Bd4", True),  # the card's move
    ("B3·6", "diagram", "Qb4", True),  # adds control of d4
    ("B3·6", "diagram", "a3", False),
    ("B4·1", "r2r1k2/2p5/1p1b1pp1/pP1p1b1p/P2P3P/3NP1P1/4BP2/R5K1", "Rc1", True),
    ("B4·1", "r2r1k2/2p5/1p1b1pp1/pP1p1b1p/P2P3P/3NP1P1/4BP2/R5K1", "Rb1", False),
    ("B4·2", "8/8/8/8/3pk3/8/7r/1R1K4", "Rb3", True),  # the card's rank
    ("B4·2", "8/8/8/8/3pk3/8/7r/1R1K4", "Rb4", False),  # next to the king
    ("B4·2", "8/8/8/8/3pk3/8/7r/1R1K4", "Rb2", False),  # two ranks away
    ("B4·4", "2r2rk1/1b2qpp1/2p2n1p/1p1p4/1P4N1/4P3/1B1Q1PPP/2R1R1K1", "Qd4", True),
    ("B4·4", "2r2rk1/1b2qpp1/2p2n1p/1p1p4/1P4N1/4P3/1B1Q1PPP/2R1R1K1", "Qd3", False),
    ("C2·1", "4qrk1/1b5p/p3p1p1/1p1p4/1P1Q1P2/2PB1NP1/6KP/2R5", "Ne5", True),
    ("C2·1", "4qrk1/1b5p/p3p1p1/1p1p4/1P1Q1P2/2PB1NP1/6KP/2R5", "Nd2", False),
    ("C2·2", "6k1/5p2/6p1/n4pb1/8/1PK2BP1/P3N3/8", "b4", True),  # the card's plan, king on c3
    ("C2·2", "6k1/5p2/6p1/n4pb1/8/1PK2BP1/P3N3/8", "Kd3", False),
    ("C2·3", "diagram", "Bd5", True),
    ("C2·3", "diagram", "Be2", False),
    ("C2·4", "diagram", "f5", True),  # the card's move
    ("C2·4", "diagram", "h4", False),
    ("C2·5", "diagram", "Bc4", True),  # hits d5
    ("C2·5", "diagram", "Kf2", False),
    ("C2·6", "diagram", "b4", True),  # the card's move
    ("C2·6", "diagram", "Re1", False),
    ("C2·7", "diagram", "Bd5", True),  # the card's move
    ("C2·7", "diagram", "Kf1", False),
    ("C2·8", "1rb3k1/7p/4p1p1/3pP3/p2P1P2/PNr5/4RRPK/8", "Nc5", True),
    ("C2·8", "1rb3k1/7p/4p1p1/3pP3/p2P1P2/PNr5/4RRPK/8", "Na1", False),
    ("C2·9", "8/4b3/8/8/5pk1/6p1/7p/3B3K", "Be2", True),  # now covers f1 as well
    ("C2·9", "8/4b3/8/8/5pk1/6p1/7p/3B3K", "Bc2", False),
    ("C3·1", "5bk1/pr4p1/1n4p1/6N1/5p1P/P4P2/2N3P1/3R3K", "Rd8", True),
    ("C3·1", "5bk1/pr4p1/1n4p1/6N1/5p1P/P4P2/2N3P1/3R3K", "Rd7", False),
    ("C3·1", "diagram", "Ra8", False),  # already pinning
    ("C3·2", "diagram", "a4", True),  # the card's move
    ("C3·2", "diagram", "Kd3", False),
    ("C3·3", "8/4k3/8/1q5p/8/P2R3P/3K4/3R4", "Kc2", True),
    ("C3·3", "8/4k3/8/1q5p/8/P2R3P/3K4/3R4", "Rf3", False),
    ("C3·4", "6k1/5p1p/5pp1/8/1P6/6P1/3r1P1P/5RK1", "Rb1", True),
    ("C3·4", "6k1/5p1p/5pp1/8/1P6/6P1/3r1P1P/5RK1", "Rc1", False),
    ("C3·5", "diagram", "Rae1", True),  # the card's move
    ("C3·5", "diagram", "Rfd1", False),
    ("C3·6", "4q1k1/pr3ppn/4p2p/1p1n3b/1P6/P2Q1NP1/4PPBP/1N1R2K1", "Qd4", True),
    ("C3·6", "4q1k1/pr3ppn/4p2p/1p1n3b/1P6/P2Q1NP1/4PPBP/1N1R2K1", "Qc3", False),
    ("C3·7", "1r4k1/1b3ppp/1pn1p3/pN6/8/1PP3P1/1P2BP1P/3R2K1", "Rd7", True),
    ("C3·7", "1r4k1/1b3ppp/1pn1p3/pN6/8/1PP3P1/1P2BP1P/3R2K1", "Rd6", False),
    ("C3·8", "diagram", "a4", True),  # the card's move
    ("C3·8", "diagram", "Rf1", False),
    ("C4·1", "diagram", "Kd5", True),  # the card's move
    ("C4·1", "diagram", "Kf3", False),
    ("C4·2", "diagram", "h4", True),  # the card's move
    ("C4·2", "diagram", "Rf1", False),
    ("C4·2", "1k5r/3r1p1p/p1nppnp1/1p6/N3P3/1P2NP2/PKPR2PP/7R", "Nc3", False),  # queens off
    ("C4·3", "diagram", "e5", True),
    ("C4·3", "diagram", "Rbd1", True),
    ("C4·3", "diagram", "h3", False),
    ("C4·3", "4k3/p4p1p/6p1/3p4/Pp6/1P2PKP1/5P1P/8", "e4", False),  # a pawn ending: no attack on the king
    ("C4·4", "diagram", "g4", True),  # the card's move
    ("C4·4", "diagram", "a3", False),
    ("C4·4", "N1k5/5ppp/2P1n3/p7/P2r4/2R2P1P/6P1/5K2", "c7", False),  # no queen: an ending, not a storm
    ("C4·4", "N1k5/5ppp/2P1n3/p7/P2r4/2R2P1P/6P1/3Q1K2", "c7", True),  # same push with the queen on
    ("D1·1", "diagram", "h5", True),  # the card's move
    ("D1·1", "diagram", "a3", False),
    ("D1·1", "5rk1/pp1bppbp/3p1np1/8/2rNP2P/2N1BP2/PPP3P1/2KR3R", "h5", False),  # queens off
    ("D1·1", "3q1rk1/pp1bppbp/3p1np1/8/2rNP2P/2N1BP2/PPPQ2P1/R4RK1", "h5", False),  # own king on that wing
    ("D1·2", "r1bqk2r/pp2bppp/2np1n2/4p3/2B1P3/2N1BN2/PP2QPPP/R4RK1", "Rad1", True),
    ("D1·2", "r1bqk2r/pp2bppp/2np1n2/4p3/2B1P3/2N1BN2/PP2QPPP/R4RK1", "h3", False),
    ("D1·2", "r1bq1rk1/pp2bppp/2np1n2/4p3/2B1P3/2N1BN2/PP2QPPP/R4RK1", "Rad1", False),  # Black has castled
    ("D1·3", "diagram", "d4", True),  # the card's move
    ("D1·3", "diagram", "h3", False),
    ("D1·4", "diagram", "c5", True),  # the card's move
    ("D1·4", "diagram", "h3", False),
    ("D1·4", "3q1rk1/1ppbn1bp/3p1np1/3Pp3/1PP1P3/2N1B3/3NB1PP/Q1K2R2", "c5", False),  # White king on c1
    ("F1·2", "diagram", "b4", True),  # the card's moves
    ("F1·2", "diagram", "a4", True),
    ("F1·2", "diagram", "h3", False),
    ("F1·2", "4rrk1/pp1q1pbp/2p3p1/8/3P4/3NPQ2/PP3PPP/2R1R1K1", "b4", False),  # no black d-pawn
    ("F1·3", "diagram", "g5", True),  # the card's move
    ("F1·3", "diagram", "Kc3", False),
    ("F1·4", "diagram", "f4", True),  # the card's moves
    ("F1·4", "diagram", "h4", True),
    ("F1·4", "diagram", "a3", False),
    ("F1·4", "r1b2rk1/pp1pnpbp/2n3p1/2p1p3/4P3/2NPN1P1/PPPB1PBP/2K2RR1", "f4", False),  # queens off
    ("F1·5", "4k3/p1p5/1b6/8/1PP5/P7/8/4K3", "c5", True),  # the card's trap
    ("F1·5", "4k3/p1p5/1b6/8/1PP5/P7/8/4K3", "a4", False),
    ("G1·1", "diagram", "Nd2", True),  # the card's move
    ("G1·1", "diagram", "Nh2", False),
    ("G1·2", "diagram", "Bb2", True),  # the card's move
    ("G1·2", "diagram", "Bd2", False),
    ("H1·1", "diagram", "Rh4", True),  # the card's move
    ("H1·1", "diagram", "Re3", False),
    ("H1·5", "diagram", "Rf3", True),  # the card's move
    ("H1·5", "diagram", "Rf2", False),
    ("I1·3", "diagram", "h3", True),  # the card's move
    ("I1·3", "diagram", "Kf1", False),
    ("I1·3", "3qr1k1/p3rppp/1p6/3b4/8/1PQR3P/P4PP1/1B1R2K1", "g3", False),  # h2 is already free
]


@pytest.mark.parametrize("card,fen,san,expected", MOVES)
def test_idea_move(card, fen, san, expected):
    card, _, turn = card.partition(":")
    b = diagram(card, turn or "w") if fen == "diagram" else board(fen)
    assert is_idea_move(card, b, b.parse_san(san)) is expected


def test_poisoned_pawn_needs_a_queen_in_your_camp():
    # Before ...Qxb2 the queen is still on b6: nothing to trap.
    assert sans("A3·6", diagram("A3·6")) == set()


def test_hanging_pawns_need_half_open_files():
    # A white c-pawn faces them: not hanging.
    assert sans("A3·5", board("3r4/3r1ppk/p6p/2pp3P/2P5/1P3PP1/P2RP1K1/3R4")) == set()


def test_chain_moves_need_every_chain_to_agree():
    # b2–e5 points to the kingside: Rf1 plays there…
    assert "Rf1" in sans("A2·4", board("6k1/5ppp/8/4P3/3P4/2P3P1/1P5P/R6K"))
    # …but not once h2–g3–f4 points the other way.
    assert sans("A2·4", board("6k1/5ppp/8/4P3/3P1P2/2P3P1/1P5P/R6K")) == set()


def test_chain_moves_need_your_own_chain():
    # Black to move in the A2·2 diagram: Black has no chain of three.
    assert sans("A2·2", diagram("A2·2", "b")) == set()


def test_every_batch_card_has_a_detector_and_mining_window():
    from mine_positional_exercises import BATCHES

    cards = [c for batch in BATCHES.values() for c in batch]
    assert len(cards) == len(set(cards))
    assert set(cards) == set(DETECTORS)
    # Only inherently endgame cards may use positions past move 40.
    assert {c for c, d in DETECTORS.items() if d.endgame} <= {"B3·3", "B3·4", "C2·9", "C3·4", "C4·1"}
    for det in DETECTORS.values():
        assert callable(det.idea)
        assert det.max_material >= 1
