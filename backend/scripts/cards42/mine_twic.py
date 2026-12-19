"""Stream the TWIC master PGN and collect candidate positions for the TWIC cards.

Each worker reads a byte range of twic_master_database.pgn (read-only), replays
every game and keeps at most one position per game and card:
  C1·*   a material signature (positions.imbalance / counting_card) that holds for
         4 more plies, side to move not in check
  A4·3/5 positions.passer_card, from move 15 on
  A5·*   positions.trade_candidates (<= 7 men, a piece capture is possible)
  J1·3   plies 3-16 with >= 2 Fool's-mate blunders available and the game move not one of them
Candidates (JSONL) go to vps3 for tablebase / Stockfish verification (verify.py).

Usage (from backend/scripts, detached, nice'd):
    nice -n 19 python -m cards42.mine_twic OUT.jsonl [--workers 2] [--every 6] [--max-games N]
"""

import argparse
import json
import multiprocessing as mp
import os
import re

import chess

from .positions import counting_card, fools_blunders, imbalance, passer_card, point_lead, trade_candidates

PGN = '/root/chess-app/backend/data/twic/twic_master_database.pgn'
HEADER = re.compile(r'^\[(\w+) "(.*)"\]')
TOKEN = re.compile(r'\{[^}]*\}|\([^)]*\)|\$\d+|\d+\.(?:\.\.)?|1-0|0-1|1/2-1/2|\*|\S+')
STABLE = 4


def games(path: str, start: int, end: int):
    """(headers, movetext) for games whose [Event line starts in [start, end)."""
    with open(path, 'rb') as f:
        f.seek(start)
        if start:
            f.readline()
        headers, moves, pos = {}, [], f.tell()
        while True:
            line = f.readline()
            if not line:
                break
            text = line.decode('utf-8', 'replace').strip()
            if text.startswith('[Event ') and moves:
                if headers:
                    yield headers, ' '.join(moves)
                headers, moves = {}, []
                if pos >= end:
                    return
            m = HEADER.match(text)
            if m:
                headers[m.group(1)] = m.group(2)
            elif text:
                moves.append(text)
            pos = f.tell()
        if moves and headers:
            yield headers, ' '.join(moves)


def replay(movetext: str) -> list[tuple[chess.Board, chess.Move]]:
    board = chess.Board()
    out = []
    for tok in TOKEN.findall(movetext):
        if tok[0] in '{($' or tok[0].isdigit() or tok == '*':
            continue
        try:
            move = board.parse_san(tok)
        except ValueError:
            break
        out.append((board.copy(stack=False), move))
        board.push(move)
    return out


def scan_game(headers: dict, movetext: str) -> list[dict]:
    plies = replay(movetext)
    source = {'white': headers.get('White'), 'black': headers.get('Black'), 'event': headers.get('Event'),
              'year': (headers.get('Date') or '')[:4]}
    sigs = [imbalance(b) or (('C1·1', point_lead(b)) if counting_card(b) else None) for b, _ in plies]
    seen, out = set(), []

    def add(card, board, move, **extra):
        if card not in seen:
            seen.add(card)
            out.append({'card': card, 'fen': board.fen(), 'game_move': move.uci(), 'ply': board.ply(),
                        'source': source, **extra})

    for i, (board, move) in enumerate(plies):
        sig = sigs[i]
        if sig and not board.is_check() and len(sigs) > i + STABLE and all(s == sig for s in sigs[i:i + STABLE + 1]):
            add(sig[0], board, move)
        if i >= 30:
            card = passer_card(board)
            if card:
                add(card, board, move)
        if trade_candidates(board) and 'A5' not in seen:
            seen.add('A5')
            out.append({'card': 'A5', 'fen': board.fen(), 'game_move': move.uci(), 'ply': board.ply(),
                        'source': source})
        if 3 <= i <= 16 and 'J1·3' not in seen:
            blunders = fools_blunders(board)
            if len(blunders) >= 2 and move not in blunders:
                add('J1·3', board, move, blunders=[m.uci() for m in blunders])
    return out


def scan_range(args):
    start, end, out_path, max_games, every = args
    n = 0
    with open(out_path, 'w') as f:
        for i, (headers, movetext) in enumerate(games(PGN, start, end)):
            if i % every:
                continue
            f.writelines(json.dumps(c, ensure_ascii=False) + '\n' for c in scan_game(headers, movetext))
            n += 1
            if n % 20000 == 0:
                f.flush()
                print(f'{out_path}: {n} games', flush=True)
            if max_games and n >= max_games:
                break
    return n


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('out')
    ap.add_argument('--workers', type=int, default=2)
    ap.add_argument('--max-games', type=int, default=0, help='per worker')
    ap.add_argument('--every', type=int, default=1, help='scan every Nth game (an even sample of the file)')
    args = ap.parse_args()
    size = os.path.getsize(PGN)
    step = size // args.workers
    parts = [(i * step, size if i == args.workers - 1 else (i + 1) * step, f'{args.out}.{i}', args.max_games, args.every)
             for i in range(args.workers)]
    with mp.Pool(args.workers) as pool:
        print(f'done, {sum(pool.map(scan_range, parts))} games', flush=True)


if __name__ == '__main__':
    main()
