"""Scan the Lichess puzzles DB for named mates and tactic signatures.

Every puzzle rated 600-2400 with popularity >= 80 is replayed; the final mate is
classified (mates.classify_line) and the line checked for tactic signatures
(tactics.detect). Hits go to a JSONL of candidates, one line per (card, puzzle):
the exercise is the puzzle itself, from the solving position.

Usage (from backend/, read-only, run detached — takes tens of minutes):
    nice -n 19 venv/bin/python -m scripts.cards42.mine_puzzles out.jsonl [--workers 3]
"""

import argparse
import json
import multiprocessing as mp
import sqlite3
import sys

import chess

from .mates import classify_line
from .tactics import detect

DB = '/root/hermes-chess/data/puzzles.db'
SQL = ('SELECT id, fen, moves, rating, rating_deviation, popularity, themes FROM puzzles '
       'WHERE rowid BETWEEN ? AND ? AND rating BETWEEN 600 AND 2400 AND popularity >= 80')


def scan_range(args):
    lo, hi = args
    conn = sqlite3.connect(f'file:{DB}?mode=ro', uri=True)
    out = []
    for pid, fen, moves, rating, rd, pop, themes in conn.execute(SQL, (lo, hi)):
        moves = moves.split()
        if len(moves) < 2:
            continue
        cards = []
        try:
            if 'mate' in themes:
                cards += classify_line(fen, moves)
            cards += detect(fen, moves)
        except (ValueError, AssertionError) as e:
            print(f'skip {pid}: {e}', file=sys.stderr)
            continue
        if not cards:
            continue
        board = chess.Board(fen)
        board.push_uci(moves[0])
        for card in cards:
            out.append({'card': card, 'type': 'puzzle', 'id': pid, 'fen': board.fen(), 'solution': moves[1:],
                        'rating': rating, 'rd': rd, 'popularity': pop, 'themes': themes.split()})
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('out')
    ap.add_argument('--workers', type=int, default=3)
    ap.add_argument('--chunk', type=int, default=50000)
    args = ap.parse_args()
    conn = sqlite3.connect(f'file:{DB}?mode=ro', uri=True)
    top = conn.execute('SELECT max(rowid) FROM puzzles').fetchone()[0]
    ranges = [(lo, lo + args.chunk - 1) for lo in range(1, top + 1, args.chunk)]
    n = 0
    with mp.Pool(args.workers) as pool, open(args.out, 'w') as f:
        for i, rows in enumerate(pool.imap_unordered(scan_range, ranges), 1):
            f.writelines(json.dumps(r, ensure_ascii=False) + '\n' for r in rows)
            n += len(rows)
            f.flush()
            print(f'chunk {i}/{len(ranges)} hits={n}', flush=True)
    print('done', flush=True)


if __name__ == '__main__':
    main()
