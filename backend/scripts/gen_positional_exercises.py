"""Write the positional-card exercise set the /cards Prove-it session plays.

Reads Stockfish verdicts (verify_positional_exercises.py, depth-20 re-check of
the 1s-pass survivors) and writes
frontend/src/components/pattern-cards/positional-exercises.ts:
per card the tap/move prompts and up to SET_SIZE exercises — the clearest move
exercises first (one per game, up to MOVES), the rest tap exercises spread over
different answers and games.

Move exercises that give check or capture with a pawn are skipped (a tactic,
or a pawn trade mid-exchange, not the card's idea), and gaps above TACTICAL_GAP rank after the rest: a huge gap usually
means the move wins material rather than improves a piece.

Usage (from backend/):
    # pick the 1s-pass survivors to re-check at depth 20
    venv/bin/python scripts/gen_positional_exercises.py pass1.jsonl --recheck stage2.jsonl
    # write the frontend file from the depth-20 verdicts + the 1s tap verdicts
    venv/bin/python scripts/gen_positional_exercises.py pass1-taps.jsonl verified2.jsonl
"""

import argparse
import collections
import json
import os
import sys

import chess

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from positional_detectors import CARDS, ISOLATED_PAWN, OPEN_FILE, OUTPOST  # noqa: E402

BACKEND = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(BACKEND, '..', 'frontend', 'src', 'components', 'pattern-cards', 'positional-exercises.ts')

SET_SIZE = 20
MOVES = 12
RECHECK = 30
TACTICAL_GAP = 3.0

PROMPTS = {
    OUTPOST: {
        'tap': {'en': 'Tap the outpost', 'ru': 'Нажмите на форпост', 'kk': 'Форпостты басыңыз'},
        'move': {'en': 'Put a piece on the outpost', 'ru': 'Поставьте фигуру на форпост',
                 'kk': 'Фигураны форпостқа қойыңыз'},
    },
    OPEN_FILE: {
        'tap': {'en': 'Tap any square on the open file', 'ru': 'Нажмите на любое поле открытой вертикали',
                'kk': 'Ашық сызықтың кез келген шаршысын басыңыз'},
        'move': {'en': 'Take the open file with a rook', 'ru': 'Займите открытую вертикаль ладьёй',
                 'kk': 'Ашық сызықты турамен иеленіңіз'},
    },
    ISOLATED_PAWN: {
        'tap': {'en': 'Tap the isolated pawn', 'ru': 'Нажмите на изолированную пешку', 'kk': 'Оқшау пешканы басыңыз'},
        'move': {'en': 'Attack, block or win the isolated pawn',
                 'ru': 'Атакуйте, блокируйте или выиграйте изолированную пешку',
                 'kk': 'Оқшау пешкаға шабуыл жасаңыз, бөгеңіз не ұтып алыңыз'},
    },
}


def piece_play(v: dict) -> bool:
    """Not a check, not a pawn capture."""
    board = chess.Board(v['fen'])
    move = chess.Move.from_uci(v['verdict']['best'])
    pawn_capture = board.is_capture(move) and board.piece_type_at(move.from_square) == chess.PAWN
    return not board.gives_check(move) and not pawn_capture


def clearest_moves(verified: list[dict], card: str, limit: int) -> list[dict]:
    """Passed move exercises for `card`, one per game, clearest first."""
    ok = [v for v in verified if v['card'] == card and v['type'] == 'move' and v['verdict']['ok'] and piece_play(v)]
    games = set()
    out = []
    for v in sorted(ok, key=lambda v: (v['verdict']['gap'] > TACTICAL_GAP, -v['verdict']['gap'])):
        if v['source']['game_id'] not in games and len(out) < limit:
            games.add(v['source']['game_id'])
            out.append(v)
    return out


def pick(verified: list[dict]) -> dict[str, list[dict]]:
    by_card = collections.defaultdict(lambda: {'tap': [], 'move': []})
    for v in verified:
        if v['verdict']['ok']:
            by_card[v['card']][v['type']].append(v)
    out = {}
    for card in CARDS:
        moves = clearest_moves(verified, card, MOVES)
        games = {v['source']['game_id'] for v in moves}
        # Round-robin over answers so the taps don't all ask for the same square/file.
        by_answer = collections.defaultdict(list)
        for v in sorted(by_card[card]['tap'], key=lambda v: (abs(v['verdict']['eval']), v['fen'])):
            if v['source']['game_id'] not in games:
                by_answer[v['answer']].append(v)
        taps = []
        queues = sorted(by_answer.values(), key=len, reverse=True)
        while len(moves) + len(taps) < SET_SIZE and any(queues):
            for q in queues:
                if q and len(moves) + len(taps) < SET_SIZE:
                    v = q.pop(0)
                    if v['source']['game_id'] not in games:
                        games.add(v['source']['game_id'])
                        taps.append(v)
        out[card] = taps + moves
    return out


def ts(value) -> str:
    return json.dumps(value, ensure_ascii=False).replace("'", "\\'")


def exercise_ts(card: str, n: int, v: dict) -> str:
    s = v['source']
    item = {
        'id': f"{card}/{v['type'][0]}{n}",
        'fen': v['fen'],
        'type': v['type'],
        'answer': v['answer'],
        'source': {'white': s['white'], 'black': s['black'], 'event': s['event'], 'year': s['year']},
        'gap': v['verdict']['gap'] if v['type'] == 'move' else None,
    }
    return f'      {ts(item)},'


HEADER = '''/**
 * Static Prove-it exercises for positional cards (no Lichess theme trains them).
 *
 * GENERATED by backend/scripts/gen_positional_exercises.py from TWIC master
 * games (mine_positional_exercises.py, detectors in positional_detectors.py)
 * checked by Stockfish (verify_positional_exercises.py). Do not edit by hand.
 */
import type { ExerciseSpec } from './prove';

export const POSITIONAL_SPECS: Record<string, ExerciseSpec> = {
'''


def render(sets: dict[str, list[dict]]) -> str:
    out = [HEADER]
    for card in CARDS:
        counters = collections.Counter()
        out.append(f"  '{card}': {{\n    prompts: {ts(PROMPTS[card])},\n    exercises: [\n")
        for v in sets[card]:
            counters[v['type']] += 1
            out.append(exercise_ts(card, counters[v['type']], v) + '\n')
        out.append('    ],\n  },\n')
    out.append('};\n')
    return ''.join(out)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('verdicts', nargs='+', help='verdict JSONL files (tap + move)')
    ap.add_argument('--recheck', metavar='OUT', help='write the RECHECK clearest move survivors per card to OUT')
    args = ap.parse_args()
    verified = []
    for path in args.verdicts:
        with open(path) as f:
            verified += [json.loads(line) for line in f]
    if args.recheck:
        with open(args.recheck, 'w') as f:
            for card in CARDS:
                for v in clearest_moves(verified, card, RECHECK):
                    f.write(json.dumps({k: v[k] for k in v if k != 'verdict'}, ensure_ascii=False) + '\n')
        return
    sets = pick(verified)
    with open(OUT, 'w') as f:
        f.write(render(sets))
    for card in CARDS:
        c = collections.Counter(v['type'] for v in sets[card])
        print(f"{card}: {len(sets[card])} exercises ({c['tap']} tap, {c['move']} move)")


if __name__ == '__main__':
    main()
