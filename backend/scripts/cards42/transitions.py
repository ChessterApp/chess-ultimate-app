"""Synthetic trade positions for the A5 cards (TWIC yields too few).

Random placements with each card's material (White trades, White to move) are
kept when some capture of a piece, followed by any recapture on that square,
reaches the card's tablebase result: a cheap tablebase-only pre-filter. The
survivors are written as verify.py candidates (card "A5"), so the same
judge_trade rule decides them: the engine's best move is the capture, the best
recapture leaves the card's ending, and no other move wins / every other move loses.

Usage (on vps3):
    python -m cards42.transitions OUT.jsonl [--per-config 100]
"""

import argparse
import json
import random

import chess
import chess.syzygy

from .endgames import random_board
from .positions import trade_candidates

# card -> [(white pieces, black pieces, wanted result for White after the trade)]
CONFIGS = {
    'A5·1': [('QR', 'RBN', 2), ('RB', 'B', 2), ('RN', 'N', 2), ('QB', 'B', 2), ('QN', 'N', 2)],
    'A5·2': [('BNN', 'RB', 0), ('R', 'RB', 0), ('R', 'RN', 0)],
    'A5·3': [('RBP', 'R', 2), ('RP', 'R', 2)],
    'A5·4': [('R', 'RBP', 0)],
    'A5·5': [('QP', 'Q', 2)],
    'A5·6': [('Q', 'QP', 0)],
}


def regions(card: str) -> dict:
    if card == 'A5·4':
        # Black's rook's pawn heads for a1/h1.
        return {'bP': [chess.square(f, r) for f in (0, 7) for r in range(1, 5)]}
    return {}


def _wdl(tb, board):
    if board.is_checkmate():
        return -2
    if board.is_game_over():
        return 0
    w = tb.probe_wdl(board)
    return w if abs(w) == 2 else 0


def prefilter(tb, board: chess.Board, wanted: int) -> bool:
    """Some piece capture + recapture on that square leaves <= 5 men with White's result `wanted`."""
    for move in trade_candidates(board):
        board.push(move)
        for reply in board.legal_moves:
            if reply.to_square != move.to_square or not board.is_capture(reply):
                continue
            board.push(reply)
            ok = chess.popcount(board.occupied) <= 5 and _wdl(tb, board) == wanted
            board.pop()
            if ok:
                board.pop()
                return True
        board.pop()
    return False


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('out')
    ap.add_argument('--tb', default='/root/syzygy')
    ap.add_argument('--per-config', type=int, default=100)
    ap.add_argument('--tries', type=int, default=200000)
    args = ap.parse_args()
    rng = random.Random(20261219)
    with chess.syzygy.open_tablebase(args.tb) as tb, open(args.out, 'w') as f:
        for card, configs in CONFIGS.items():
            for white, black, wanted in configs:
                n = 0
                for _ in range(args.tries):
                    board = random_board(rng, white, black, regions(card))
                    if board is None or not prefilter(tb, board, wanted):
                        continue
                    f.write(json.dumps({'card': 'A5', 'fen': board.fen(), 'game_move': None,
                                        'source': {'generated': f'Syzygy-checked K{white} v K{black}'}},
                                       ensure_ascii=False) + '\n')
                    n += 1
                    if n >= args.per_config:
                        break
                f.flush()
                print(f'{card} K{white} v K{black}: {n}', flush=True)


if __name__ == '__main__':
    main()
