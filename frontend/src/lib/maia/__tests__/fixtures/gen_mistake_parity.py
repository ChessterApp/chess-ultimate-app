#!/usr/bin/env python3
"""Dump the phase1/phase3 mistake-layer helper sets for a varied FEN corpus.

Writes mistake-parity.json next to this script; mistakeLayer.parity.test.ts asserts the
TypeScript port (src/lib/maia/mistakeLayer.ts) returns identical sets for every FEN.

  /root/chess-app/backend/venv/bin/python gen_mistake_parity.py
"""
import json
import os
import random
import sys

sys.path.insert(0, "/root/clawd/chesster-bots/phase3")
sys.path.insert(0, "/root/clawd/chesster-bots/phase1")

import chess  # noqa: E402
from profile import en_prise, free_captures, mates_in_one  # noqa: E402
from mistake_layer import hanging_moves, ignoring_moves  # noqa: E402

HANDCRAFTED = [
    chess.STARTING_FEN,
    "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2",  # 1.e4 e5
    "r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3",  # 2.Nf3 Nc6
    "r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4",  # scholar's mate in 1
    "rnbqkbnr/ppppp2p/5p2/6p1/4P3/8/PPPP1PPP/RNBQKBNR w KQkq g6 0 3",  # fool's-mate shape, Qh5#
    "rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3",  # white is mated
    "rnbqkbnr/ppp2ppp/8/3pp3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq d6 0 3",  # pawn tension
    "rnbqkb1r/pppp1ppp/5n2/4p3/4P3/2N5/PPPP1PPP/R1BQKBNR w KQkq - 2 3",
    "r1bqkbnr/pppp1ppp/2n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3",  # Ruy Lopez
    "rnbqkbnr/pp1ppppp/8/2p5/4P3/8/PPPP1PPP/RNBQKBNR w KQkq c6 0 2",  # Sicilian
    "rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 2",  # free-ish exd5
    "rnbqkbnr/ppp1pppp/8/8/3Pp3/8/PPP1PPPP/RNBQKBNR b KQkq d3 0 3",  # en passant available
    "rnbqkbnr/ppp2ppp/8/3Pp3/8/8/PPPP1PPP/RNBQKBNR w KQkq e6 0 3",  # white ep exe6
    "4k3/8/8/3q4/8/8/3R4/4K3 w - - 0 1",  # rook takes loose queen
    "4k3/8/8/3n4/8/2P5/8/4K3 w - - 0 1",  # pawn attacks loose knight
    "4k3/8/2p5/3n4/8/2P1N3/8/4K3 b - - 0 1",  # defended knight, attacked by nothing cheaper? pawn
    "r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1",  # castling both sides
    "r3k2r/8/8/8/8/8/8/R3K2R b KQkq - 0 1",
    "6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1",  # back-rank mate Ra8#
    "6k1/5ppp/8/8/8/8/r4PPP/6K1 b - - 0 1",  # ...Ra1#
    "7k/5Q2/6K1/8/8/8/8/8 w - - 0 1",  # several mates in one
    "k7/8/1K6/8/8/8/8/7R w - - 0 1",  # Rh8#
    "4k3/P7/8/8/8/8/8/4K3 w - - 0 1",  # promotion
    "1n2k3/P7/8/8/8/8/8/4K3 w - - 0 1",  # promotion with capture of knight
    "4k3/8/8/8/8/8/p7/1N2K3 b - - 0 1",  # black promotion capture
    "r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/2N2N2/PPPP1PPP/R1BQK2R w KQkq - 4 5",  # Italian
    "r2qkb1r/ppp2ppp/2n1bn2/3pp3/4P3/2NP1N2/PPP1BPPP/R1BQK2R w KQkq - 0 6",
    "r1b1kb1r/pppp1ppp/2n2q2/4p3/2BnP3/2N2N2/PPPP1PPP/R1BQK2R w KQkq - 6 6",  # Nxd4 hits
    "rnb1kbnr/pppp1ppp/8/4p1q1/4P3/3P4/PPP2PPP/RNBQKBNR w KQkq - 1 3",  # Bxg5 free queen
    "r1bqkbnr/pppp1ppp/2n5/4p3/3PP3/8/PPP2PPP/RNBQKBNR b KQkq d3 0 3",
    "rnbqk2r/pppp1ppp/5n2/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4",
    "r2q1rk1/ppp2ppp/2np1n2/2b1p1B1/2B1P1b1/2NP1N2/PPP2PPP/R2Q1RK1 w - - 4 8",  # pins
    "2r3k1/pp3ppp/8/3B4/8/8/PPn2PPP/3R2K1 w - - 0 1",  # pieces en prise both sides
    "3r2k1/5ppp/8/8/8/2n5/5PPP/3R2K1 w - - 0 1",  # Rxd8+ and knight loose
    "r4rk1/1pp2ppp/p1n5/4N3/2B5/8/PPP2PPP/R4RK1 b - - 0 1",  # Nxe5 free? Bc4 hits f7
    "8/8/4k3/8/2N5/8/3K4/8 b - - 0 1",  # bare knight
    "8/2k5/8/3Q4/8/8/8/3K4 b - - 0 1",  # king can't take defended queen
    "8/2k5/2Q5/8/8/8/8/3K4 b - - 0 1",  # king takes undefended queen
    "rnbqkbnr/pppppppp/8/8/8/5N2/PPPPPPPP/RNBQKB1R b KQkq - 1 1",
    "r1bq1rk1/ppp1nppp/3p4/3Pp3/1bP1P3/2N5/PP2BPPP/R1BQK1NR w KQ - 1 7",
]


def random_positions(n, seed):
    """Positions from seeded random playouts (ply 6..40), dedup by FEN."""
    rng, out = random.Random(seed), []
    while len(out) < n:
        b = chess.Board()
        for _ in range(rng.randint(6, 40)):
            moves = list(b.legal_moves)
            if not moves:
                break
            caps = [m for m in moves if b.is_capture(m)]
            b.push(rng.choice(caps if caps and rng.random() < 0.3 else moves))
        if not b.is_game_over():
            out.append(b.fen())
    return out


def ucis(moves):
    return sorted(m.uci() for m in moves)


def dump(fen):
    b = chess.Board(fen)
    legal = list(b.legal_moves)
    return {
        "fen": fen,
        "en_prise_w": sorted(chess.square_name(s) for s in en_prise(b, chess.WHITE)),
        "en_prise_b": sorted(chess.square_name(s) for s in en_prise(b, chess.BLACK)),
        "free_captures": ucis(free_captures(b)),
        "mates_in_one": ucis(mates_in_one(b)),
        "hanging_moves": ucis(hanging_moves(b, legal)),
        "ignoring_moves": ucis(ignoring_moves(b, legal)),
    }


if __name__ == "__main__":
    fens = list(dict.fromkeys(HANDCRAFTED + random_positions(30, seed=5)))
    for f in fens:
        assert chess.Board(f).is_valid(), f
    rows = [dump(f) for f in fens]
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "mistake-parity.json")
    with open(path, "w") as fh:
        json.dump(rows, fh, indent=1)
        fh.write("\n")
    keys = ("en_prise_w", "en_prise_b", "free_captures", "mates_in_one", "hanging_moves", "ignoring_moves")
    print(f"{len(rows)} FENs -> {path}")
    print({k: sum(bool(r[k]) for r in rows) for k in keys})
