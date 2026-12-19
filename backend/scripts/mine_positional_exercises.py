"""Mine candidate positions for the positional-card exercise pilot.

Samples random classical over-the-board games (event/site regex and the
PGN TimeControl tag, when present, reject online and fast games) from the TWIC index
(backend/data/twic/games_index.db, opened read-only, primary-key lookups only)
and reads each game's PGN by offset from twic_master_database.pgn. For every
card (--cards; default the pilot's positional_detectors.CARDS) it emits, at most once per game:
  * a "tap" candidate: a position whose tap answer is unique;
  * a "move" candidate: a position where the master's actual move played the
    card's idea (Stockfish later decides whether it is clearly best).
Positions come from moves 12–40 (endgame cards: move 12 on), side to move not
in check, material within one pawn (or the card's max_material). Output:
JSONL, one candidate per line.

Usage (from backend/, nice'd — the DB is shared with the live app):
    nice -n 19 venv/bin/python scripts/mine_positional_exercises.py \
        --games 20000 --out /tmp/card-pilot/candidates.jsonl
    nice -n 19 venv/bin/python scripts/mine_positional_exercises.py \
        --cards batch1 --games 5000 --out /tmp/card-61/b1-candidates.jsonl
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
from positional_detectors import CARDS, DETECTORS, is_idea_move, tap_answer  # noqa: E402

TWIC = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'data', 'twic')
DB = os.path.join(TWIC, 'games_index.db')
PGN = os.path.join(TWIC, 'twic_master_database.pgn')

MIN_ELO = 2300
MIN_PLY, MAX_PLY = 22, 79  # move 12 … move 40, both colours
BATCHES = {
    'batch1': ['A2·1', 'A2·2', 'A2·3', 'A2·4', 'A2·5', 'A3·1', 'A3·2', 'A3·3', 'A3·5', 'A3·6', 'A3·7'],
    'batch2': ['B1·1', 'B1·2', 'B1·3', 'B1·4', 'B1·5', 'B2·1', 'B2·2', 'B2·3',
               'B3·1', 'B3·3', 'B3·4', 'B3·5', 'B3·6', 'B4·1', 'B4·2', 'B4·4'],
    'batch3': ['C2·1', 'C2·2', 'C2·3', 'C2·4', 'C2·5', 'C2·6', 'C2·7', 'C2·8', 'C2·9',
               'C3·1', 'C3·2', 'C3·3', 'C3·4', 'C3·5', 'C3·6', 'C3·7', 'C3·8', 'C4·1', 'C4·2', 'C4·3', 'C4·4'],
    'batch4': ['D1·1', 'D1·2', 'D1·3', 'D1·4', 'F1·2', 'F1·3', 'F1·4', 'F1·5', 'G1·1', 'G1·2', 'H1·1', 'H1·5', 'I1·3'],
}
# Online / fast events and series, matched in event + site.
FAST = re.compile(
    r'blitz|bullet|rapid|titled|online|armageddon|chess\.com|lichess|speed|banter|960|fischer|freestyle|blindfold'
    r'|total chess|\bgpd\b|champions chess tour|tata steel india|croatia gct'
    r'|esports|\btb\b|tie-?break|corsica|simul|exhibition|global chess league|checkmate: usa|clash of', re.I)
# Knock-out events: a match's classical games come first, games 3+ are rapid/blitz tiebreaks.
KO = re.compile(r'world cup|\bko\b', re.I)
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


def ko_tiebreak(event: str | None, rnd: str | None) -> bool:
    """A knock-out event's tiebreak game: PGN Round "match.game" with game > 2."""
    if not KO.search(event or ''):
        return False
    parts = (rnd or '').split('.')
    return len(parts) >= 2 and parts[1].isdigit() and int(parts[1]) > 2


def game_round(game_id: int) -> str | None:
    """PGN Round tag of one TWIC game (read-only primary-key lookup)."""
    conn = sqlite3.connect(f'file:{DB}?mode=ro', uri=True)
    try:
        offset, length = conn.execute('SELECT pgn_offset, pgn_length FROM games WHERE id = ?', (game_id,)).fetchone()
    finally:
        conn.close()
    with open(PGN, 'rb') as f:
        f.seek(offset)
        headers = chess.pgn.read_headers(io.StringIO(f.read(length).decode('utf-8', 'replace')))
    return headers.get('Round') if headers else None


def eligible(board: chess.Board, ply: int, card: str | None = None) -> bool:
    det = DETECTORS.get(card)
    max_ply = 10 ** 6 if det and det.endgame else MAX_PLY
    max_material = det.max_material if det else 1
    return MIN_PLY <= ply <= max_ply and not board.is_check() and abs(material(board)) <= max_material


def candidates_for_game(game: chess.pgn.Game, rng: random.Random, cards=CARDS):
    """Yield (card, kind, fen, answer) — at most one tap and one move per card."""
    taps = {c: [] for c in cards}
    moves = {c: [] for c in cards}
    board = game.board()
    for ply, move in enumerate(game.mainline_moves()):
        if MIN_PLY <= ply and not board.is_check():
            for card in cards:
                if not eligible(board, ply, card):
                    continue
                ans = tap_answer(card, board)
                if ans:
                    taps[card].append((board.fen(), ans))
                if is_idea_move(card, board, move):
                    moves[card].append((board.fen(), move.uci()))
        board.push(move)
    for card in cards:
        if taps[card]:
            yield (card, 'tap', *rng.choice(taps[card]))
        if moves[card]:
            yield (card, 'move', *rng.choice(moves[card]))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--games', type=int, default=20000, help='classical games to scan')
    ap.add_argument('--seed', type=int, default=1)
    ap.add_argument('--out', required=True)
    ap.add_argument('--cards', help='comma-separated card ids or a batch name (default: the pilot cards)')
    args = ap.parse_args()
    cards = CARDS if not args.cards else BATCHES.get(args.cards) or args.cards.split(',')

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
                if game is None or game.errors or not slow_time_control(game.headers.get('TimeControl')) \
                        or ko_tiebreak(row[5], game.headers.get('Round')):
                    continue
                scanned += 1
                source = {'game_id': row[0], 'white': row[1], 'black': row[2], 'event': row[5], 'year': row[7],
                          'round': game.headers.get('Round')}
                for card, kind, fen, answer in candidates_for_game(game, rng, cards):
                    out.write(json.dumps({'card': card, 'type': kind, 'fen': fen, 'answer': answer,
                                          'source': source}, ensure_ascii=False) + '\n')
                    written += 1
            print(f'scanned {scanned} games, {written} candidates', flush=True)


if __name__ == '__main__':
    main()
