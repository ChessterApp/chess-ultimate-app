"""Write the positional-card exercise set the /cards Prove-it session plays.

Reads Stockfish verdicts (verify_positional_exercises.py, depth-20 re-check of
the stage-1 survivors) and writes
frontend/src/components/pattern-cards/positional-exercises.ts:
per card the tap/move prompts and up to SET_SIZE exercises — the clearest move
exercises first (one per game, up to MOVES; move-only cards up to SET_SIZE),
then up to TAPS tap exercises spread over different answers and games.
Only the cards found in the verdicts are (re)written: every other card block
already in the file is kept byte for byte. A card with fewer than MIN_SET
exercises is left out (not wired).

Move exercises that give check or capture with a pawn are skipped (a tactic,
or a pawn trade mid-exchange, not the card's idea), and gaps above TACTICAL_GAP rank after the rest: a huge gap usually
means the move wins material rather than improves a piece.

Usage (from backend/):
    # stage 1 input: one candidate per game, at most SAMPLE_MOVES move + SAMPLE_TAPS tap per card
    venv/bin/python scripts/gen_positional_exercises.py candidates.jsonl --sample stage1.jsonl
    # pick the stage-1 survivors to re-check at depth 20
    venv/bin/python scripts/gen_positional_exercises.py pass1.jsonl --recheck stage2.jsonl
    # write the frontend file from the depth-20 verdicts + the stage-1 tap verdicts
    venv/bin/python scripts/gen_positional_exercises.py pass1-taps.jsonl verified2.jsonl
"""

import argparse
import collections
import json
import os
import random
import re
import sys

import chess

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mine_positional_exercises import FAST, KO, game_round, ko_tiebreak  # noqa: E402
from positional_detectors import DETECTORS, ISOLATED_PAWN, OPEN_FILE, OUTPOST, is_idea_move, tap_answer  # noqa: E402

BACKEND = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(BACKEND, '..', 'frontend', 'src', 'components', 'pattern-cards', 'positional-exercises.ts')

SET_SIZE = 20
MOVES = 12
TAPS = SET_SIZE - MOVES
MIN_SET = 10
RECHECK = 30
RECHECK_MOVE_ONLY = 34
SAMPLE_MOVES = 300
SAMPLE_TAPS = 40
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
    # Batch 1: pawn structure and weaknesses.
    'A2·1': {
        'tap': {'en': 'Tap the pawn that is an island on its own', 'ru': 'Нажмите на пешку, которая сама себе остров',
                'kk': 'Жеке арал болып тұрған пешканы басыңыз'},
        'move': {'en': 'Attack or win the lone pawn', 'ru': 'Атакуйте или выиграйте одинокую пешку',
                 'kk': 'Жалғыз пешкаға шабуыл жасаңыз не ұтып алыңыз'},
    },
    'A2·2': {
        'tap': {'en': 'Tap the head of the pawn chain', 'ru': 'Нажмите на голову пешечной цепи',
                'kk': 'Пешка тізбегінің басын басыңыз'},
        'move': {'en': 'Play on the wing your pawn chain points to', 'ru': 'Играйте на фланге, куда смотрит ваша цепь',
                 'kk': 'Тізбегіңіз қараған қапталда ойнаңыз'},
    },
    'A2·3': {
        'move': {'en': 'Push a pawn of your queenside majority', 'ru': 'Двиньте пешку большинства на ферзевом фланге',
                 'kk': 'Уәзір қапталындағы басымдық пешкасын жүргізіңіз'},
    },
    'A2·4': {
        'tap': {'en': 'Tap the head of the pawn chain', 'ru': 'Нажмите на голову пешечной цепи',
                'kk': 'Пешка тізбегінің басын басыңыз'},
        'move': {'en': 'Play on the wing your pawn chain points to', 'ru': 'Играйте на фланге, куда смотрит ваша цепь',
                 'kk': 'Тізбегіңіз қараған қапталда ойнаңыз'},
    },
    'A2·5': {
        'move': {'en': 'Push a pawn of your kingside majority', 'ru': 'Двиньте пешку большинства на королевском фланге',
                 'kk': 'Патша қапталындағы басымдық пешкасын жүргізіңіз'},
    },
    'A3·1': {
        'tap': {'en': 'Tap the file with the doubled pawns', 'ru': 'Нажмите на вертикаль со сдвоенными пешками',
                'kk': 'Қосарланған пешкалар тұрған сызықты басыңыз'},
        'move': {'en': 'Push a pawn where your majority is real', 'ru': 'Двиньте пешку там, где ваше большинство настоящее',
                 'kk': 'Басымдығыңыз нақты болған жерде пешканы жүргізіңіз'},
    },
    'A3·2': {
        'tap': {'en': 'Tap the file with the doubled pawns', 'ru': 'Нажмите на вертикаль со сдвоенными пешками',
                'kk': 'Қосарланған пешкалар тұрған сызықты басыңыз'},
        'move': {'en': 'Block, attack or win the doubled pawns', 'ru': 'Блокируйте, атакуйте или выиграйте сдвоенные пешки',
                 'kk': 'Қосарланған пешкаларды бөгеңіз, шабуыл жасаңыз не ұтып алыңыз'},
    },
    'A3·3': {
        'tap': {'en': 'Tap the backward pawn', 'ru': 'Нажмите на отсталую пешку', 'kk': 'Артта қалған пешканы басыңыз'},
        'move': {'en': 'Take the hole or attack the backward pawn', 'ru': 'Займите поле перед отсталой пешкой или атакуйте её',
                 'kk': 'Артта қалған пешканың алдындағы шаршыны алыңыз не оған шабуыл жасаңыз'},
    },
    'A3·5': {
        'move': {'en': 'Attack or win a hanging pawn', 'ru': 'Атакуйте или выиграйте висячую пешку',
                 'kk': 'Ілулі пешкаға шабуыл жасаңыз не ұтып алыңыз'},
    },
    'A3·6': {
        'move': {'en': 'Trap the queen that came for your pawns', 'ru': 'Поймайте ферзя, пришедшего за вашими пешками',
                 'kk': 'Пешкаларыңызға келген уәзірді қамап тастаңыз'},
    },
    'A3·7': {
        'tap': {'en': 'Tap the wedge pawn', 'ru': 'Нажмите на пешку-клин', 'kk': 'Сына пешканы басыңыз'},
        'move': {'en': 'Drive in the wedge or aim at its mating square', 'ru': 'Вбейте клин или нацельтесь на матовое поле',
                 'kk': 'Сынаны қағыңыз не мат шаршысын нысанаға алыңыз'},
    },
}


def piece_play(v: dict) -> bool:
    """Not a check, not a pawn capture."""
    board = chess.Board(v['fen'])
    move = chess.Move.from_uci(v['verdict']['best'])
    pawn_capture = board.is_capture(move) and board.piece_type_at(move.from_square) == chess.PAWN
    return not board.gives_check(move) and not pawn_capture


def still_valid(v: dict) -> bool:
    """A verdict still holds under today's rules: not a fast/online event or a
    knock-out tiebreak game, and
    (new cards) the current detector still gives the same answer."""
    s = v['source']
    if FAST.search(s['event'] or ''):
        return False
    if KO.search(s['event'] or '') and ko_tiebreak(s['event'], s['round'] if 'round' in s else game_round(s['game_id'])):
        return False
    if v['card'] not in DETECTORS:
        return True
    board = chess.Board(v['fen'])
    if v['type'] == 'tap':
        return tap_answer(v['card'], board) == v['answer']
    return is_idea_move(v['card'], board, chess.Move.from_uci(v['answer']))


def move_only(card: str) -> bool:
    return card in DETECTORS and DETECTORS[card].tap is None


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
    order = list(DETECTORS)
    for card in sorted(dict.fromkeys(v['card'] for v in verified), key=lambda c: order.index(c) if c in order else -1):
        moves = clearest_moves(verified, card, SET_SIZE if move_only(card) else MOVES)
        games = {v['source']['game_id'] for v in moves}
        # Round-robin over answers so the taps don't all ask for the same square/file.
        by_answer = collections.defaultdict(list)
        for v in sorted(by_card[card]['tap'], key=lambda v: (abs(v['verdict']['eval']), v['fen'])):
            if v['source']['game_id'] not in games:
                by_answer[v['answer']].append(v)
        taps = []
        want = min(TAPS, SET_SIZE - len(moves)) if card in DETECTORS else SET_SIZE - len(moves)
        queues = sorted(by_answer.values(), key=len, reverse=True)
        while len(taps) < want and any(queues):
            for q in queues:
                if q and len(taps) < want:
                    v = q.pop(0)
                    if v['source']['game_id'] not in games:
                        games.add(v['source']['game_id'])
                        taps.append(v)
        out[card] = taps + moves
    return out


def sample(candidates: list[dict], seed: int = 61) -> list[dict]:
    """Stage-1 input: per card one candidate per game and type, capped."""
    rng = random.Random(seed)
    out = []
    by_card = collections.defaultdict(list)
    for c in candidates:
        by_card[c['card'], c['type']].append(c)
    for (card, kind), cs in by_card.items():
        rng.shuffle(cs)
        games, picked = set(), []
        for c in cs:
            if c['source']['game_id'] not in games and len(picked) < (SAMPLE_TAPS if kind == 'tap' else SAMPLE_MOVES):
                games.add(c['source']['game_id'])
                picked.append(c)
        out += picked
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
BLOCK = re.compile(r"^  '([^']+)': \{\n.*?^  \},\n", re.M | re.S)


def card_block(card: str, exercises: list[dict]) -> str:
    counters = collections.Counter()
    out = [f"  '{card}': {{\n    prompts: {ts(PROMPTS[card])},\n    exercises: [\n"]
    for v in exercises:
        counters[v['type']] += 1
        out.append(exercise_ts(card, counters[v['type']], v) + '\n')
    out.append('    ],\n  },\n')
    return ''.join(out)


def render(sets: dict[str, list[dict]], existing: str = '') -> str:
    """The file with every card in `sets` (re)written; cards under MIN_SET are dropped,
    every other block in `existing` is kept as it is."""
    blocks = {m.group(1): m.group(0) for m in BLOCK.finditer(existing)}
    for card, exercises in sets.items():
        if len(exercises) >= MIN_SET:
            blocks[card] = card_block(card, exercises)
        else:
            blocks.pop(card, None)
    return HEADER + ''.join(blocks.values()) + '};\n'


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('verdicts', nargs='+', help='verdict JSONL files (tap + move)')
    ap.add_argument('--recheck', metavar='OUT', help='write the RECHECK clearest move survivors per card to OUT')
    ap.add_argument('--sample', metavar='OUT', help='write the stage-1 sample of raw candidates to OUT')
    args = ap.parse_args()
    verified = []
    for path in args.verdicts:
        with open(path) as f:
            verified += [json.loads(line) for line in f]
    if args.sample:
        with open(args.sample, 'w') as f:
            for c in sample(verified):
                f.write(json.dumps(c, ensure_ascii=False) + '\n')
        return
    verified = [v for v in verified if still_valid(v)]
    if args.recheck:
        with open(args.recheck, 'w') as f:
            for card in dict.fromkeys(v['card'] for v in verified):
                n = RECHECK_MOVE_ONLY if move_only(card) else RECHECK
                for v in clearest_moves(verified, card, n):
                    f.write(json.dumps({k: v[k] for k in v if k != 'verdict'}, ensure_ascii=False) + '\n')
        return
    sets = pick(verified)
    existing = open(OUT).read() if os.path.exists(OUT) else ''
    with open(OUT, 'w') as f:
        f.write(render(sets, existing))
    for card, exercises in sets.items():
        c = collections.Counter(v['type'] for v in exercises)
        wired = 'wired' if len(exercises) >= MIN_SET else f'NOT wired (< {MIN_SET})'
        print(f"{card}: {len(exercises)} exercises ({c['tap']} tap, {c['move']} move) — {wired}")


if __name__ == '__main__':
    main()
