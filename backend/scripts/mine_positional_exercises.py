"""Mine candidate positions for the positional-card exercise pilot.

Samples random classical over-the-board games (event/site regex and the
PGN TimeControl tag, when present, reject online and fast games) from the TWIC index
(backend/data/twic/games_index.db, opened read-only, primary-key lookups only)
and reads each game's PGN by offset from twic_master_database.pgn. For every
pilot card (positional_detectors.CARDS) it emits, at most once per game:
  * a "tap" candidate: a position whose tap answer is unique;
  * a "move" candidate: a position where the master's actual move played the
    card's idea (Stockfish later decides whether it is clearly best).
Positions come from moves 12–40, side to move not in check, material within
one pawn. Output: JSONL, one candidate per line.

Usage (from backend/, nice'd — the DB is shared with the live app):
    nice -n 19 venv/bin/python scripts/mine_positional_exercises.py \
        --games 20000 --out /tmp/card-pilot/candidates.jsonl
"""

import argparse
import io
import json
import os
import random
import re
import sqlite3
import sys

import chess
import chess.pgn

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from positional_detectors import CARDS, is_idea_move, tap_answer  # noqa: E402

TWIC = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'data', 'twic')
DB = os.path.join(TWIC, 'games_index.db')
PGN = os.path.join(TWIC, 'twic_master_database.pgn')

MIN_ELO = 2300
MIN_PLY, MAX_PLY = 22, 79  # move 12 … move 40, both colours
# Online / fast events and series, matched in event + site.
FAST = re.compile(
    r'blitz|bullet|rapid|titled|online|armageddon|chess\.com|lichess|speed|banter|960|fischer|freestyle|blindfold'
    r'|total chess|\bgpd\b|champions chess tour|tata steel india|croatia gct', re.I)
MIN_BASE_SECONDS = 60 * 60
VALUES = {chess.PAWN: 1, chess.KNIGHT: 3, chess.BISHOP: 3, chess.ROOK: 5, chess.QUEEN: 9}


def material(board: chess.Board) -> int:
    """White minus Black, in pawns."""
    return sum(v * (len(board.pieces(p, chess.WHITE)) - len(board.pieces(p, chess.BLACK))) for p, v in VALUES.items())


def classical(row) -> bool:
    _, _, _, welo, belo, event, site, _, _, _ = row
    return (welo or 0) >= MIN_ELO and (belo or 0) >= MIN_ELO and not FAST.search(f'{event} {site}') \
        and 'INT' not in (site or '')


def slow_time_control(tc: str | None) -> bool:
    """PGN TimeControl tag: False when the first period's base is under an hour
    ("180+2", "900+10", "40/1800:…", sandclock "*60"); True when it is slow or
    the tag is missing/unknown ("-", "?")."""
    if not tc or tc in ('-', '?'):
        return True
    if tc.startswith('*'):
        return False
    base = tc.split(':')[0].split('/')[-1].split('+')[0]
    return not base.isdigit() or int(base) >= MIN_BASE_SECONDS


def eligible(board: chess.Board, ply: int) -> bool:
    return MIN_PLY <= ply <= MAX_PLY and not board.is_check() and abs(material(board)) <= 1


def candidates_for_game(game: chess.pgn.Game, rng: random.Random):
    """Yield (card, kind, fen, answer) — at most one tap and one move per card."""
    taps = {c: [] for c in CARDS}
    moves = {c: [] for c in CARDS}
    board = game.board()
    for ply, move in enumerate(game.mainline_moves()):
        if eligible(board, ply):
            for card in CARDS:
                ans = tap_answer(card, board)
                if ans:
                    taps[card].append((board.fen(), ans))
                if is_idea_move(card, board, move):
                    moves[card].append((board.fen(), move.uci()))
        board.push(move)
    for card in CARDS:
        if taps[card]:
            yield (card, 'tap', *rng.choice(taps[card]))
        if moves[card]:
            yield (card, 'move', *rng.choice(moves[card]))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--games', type=int, default=20000, help='classical games to scan')
    ap.add_argument('--seed', type=int, default=1)
    ap.add_argument('--out', required=True)
    args = ap.parse_args()

    rng = random.Random(args.seed)
    conn = sqlite3.connect(f'file:{DB}?mode=ro', uri=True)
    max_id = conn.execute('SELECT max(id) FROM games').fetchone()[0]
    pgn = open(PGN, 'rb')
    scanned = written = 0
    seen = set()
    with open(args.out, 'w') as out:
        while scanned < args.games:
            ids = rng.sample(range(1, max_id + 1), 500)
            rows = conn.execute(
                'SELECT id, white_name, black_name, white_elo, black_elo, event, site, year, pgn_offset, pgn_length '
                f"FROM games WHERE id IN ({','.join('?' * len(ids))})", ids).fetchall()
            for row in rows:
                if scanned >= args.games:
                    break
                if row[0] in seen or not classical(row):
                    continue
                seen.add(row[0])
                pgn.seek(row[8])
                game = chess.pgn.read_game(io.StringIO(pgn.read(row[9]).decode('utf-8', 'replace')))
                if game is None or game.errors or not slow_time_control(game.headers.get('TimeControl')):
                    continue
                scanned += 1
                source = {'game_id': row[0], 'white': row[1], 'black': row[2], 'event': row[5], 'year': row[7]}
                for card, kind, fen, answer in candidates_for_game(game, rng):
                    out.write(json.dumps({'card': card, 'type': kind, 'fen': fen, 'answer': answer,
                                          'source': source}, ensure_ascii=False) + '\n')
                    written += 1
            print(f'scanned {scanned} games, {written} candidates', flush=True)


if __name__ == '__main__':
    main()
