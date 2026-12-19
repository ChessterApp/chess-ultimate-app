"""Shared helpers for mining exercises for the 42 no-theme pattern cards.

Detectors work on a *normalized* board: the side that executes the card's idea
is White, and where a pattern is about one wing the enemy king sits on files
e-h. normalize() returns that board; every detector is written once for it.
"""

import json
import os

import chess

BACKEND = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT_DIR = os.path.join(BACKEND, 'data', 'card_exercises_42')
TARGET = 20

# Same bands as gen_card_prove_specs.BANDS (Lichess puzzle rating per card level).
BANDS = {'ivory': (600, 1100), 'gold': (1100, 1500), 'royal': (1500, 1900), 'noir': (1900, 2400)}

VALUES = {chess.PAWN: 1, chess.KNIGHT: 3, chess.BISHOP: 3, chess.ROOK: 5, chess.QUEEN: 9, chess.KING: 0}

# Quality rules shared with the positional pilot (verify_positional_exercises.py).
GAP = 0.7
NOT_LOSING = -0.5


def normalize(board: chess.Board, hero: chess.Color, king_side_of: chess.Color | None = None) -> chess.Board:
    """`board` seen with `hero` as White; if `king_side_of` is given, mirrored left-right
    so that side's king stands on files e-h. Turn is flipped along with colours."""
    b = board if hero == chess.WHITE else board.mirror()
    if king_side_of is not None:
        color = king_side_of if hero == chess.WHITE else not king_side_of
        king = b.king(color)
        if king is not None and chess.square_file(king) < 4:
            b = b.transform(chess.flip_horizontal)
    return b


def material(board: chess.Board, color: chess.Color) -> int:
    return sum(VALUES[p.piece_type] for p in board.piece_map().values() if p.color == color)


def piece_count(board: chess.Board) -> int:
    return chess.popcount(board.occupied)


def play(fen: str, moves: list[str]) -> list[chess.Board]:
    """Boards after each UCI move (index 0 = start)."""
    board = chess.Board(fen)
    out = [board.copy()]
    for uci in moves:
        board.push_uci(uci)
        out.append(board.copy())
    return out


def write_card(card_id: str, items: list[dict]) -> str:
    os.makedirs(OUT_DIR, exist_ok=True)
    path = os.path.join(OUT_DIR, f'{card_id}.json')
    with open(path, 'w') as f:
        json.dump({'card': card_id, 'count': len(items), 'items': items}, f, ensure_ascii=False, indent=1)
        f.write('\n')
    return path
