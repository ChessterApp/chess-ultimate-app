"""Stockfish-verify positional exercise candidates (runs on VPS3, not the app box).

Reads candidates JSONL from mine_positional_exercises.py and appends one
verdict per line to the output (resumable: already-verified lines are skipped).

  * move: kept only if Stockfish's best move is an idea move
    (positional_detectors.is_idea_move; it becomes the answer), it is >= GAP
    pawns better than the best non-idea move and >= GAP better than the
    runner-up overall (one correct answer), and the eval after it is
    not losing (>= NOT_LOSING for the mover).
  * tap: the detector is the answer key; Stockfish only checks the position is
    balanced (|eval| <= BALANCED), so the diagram is a normal middlegame.

GAP is per card (positional_detectors.min_gap). --rejudge re-applies today's
gap to stored move verdicts (no engine): they keep best/gap/runner_gap/eval.

Usage (on vps3) — a 1s/position pass over all candidates, then a depth-20
re-check of the survivors:
    python verify_positional_exercises.py candidates.jsonl pass1.jsonl --time 1
    python verify_positional_exercises.py survivors.jsonl verified.jsonl --depth 20
    python verify_positional_exercises.py pass1.jsonl rejudged.jsonl --rejudge
"""

import argparse
import json
import os
import sys

import chess
import chess.engine

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from positional_detectors import is_idea_move, min_gap  # noqa: E402

NOT_LOSING = -0.5
BALANCED = 2.0
MULTIPV = 5
MATE = 100000
CLIP = 15.0  # pawns; mates and crushing evals compare as "very large"


def pawns(score: chess.engine.PovScore, turn: chess.Color) -> float:
    return max(-CLIP, min(CLIP, score.pov(turn).score(mate_score=MATE) / 100))


def judge(card: str, kind: str, fen: str, infos: list) -> dict:
    board = chess.Board(fen)
    lines = [(i['pv'][0], pawns(i['score'], board.turn)) for i in infos if i.get('pv')]
    best_move, best = lines[0]
    v = {'eval': round(best, 2)}
    if kind == 'tap':
        v['ok'] = abs(best) <= BALANCED
        v['reason'] = None if v['ok'] else 'unbalanced'
        return v
    non_idea = [s for m, s in lines if not is_idea_move(card, board, m)]
    runner_up = lines[1][1] if len(lines) > 1 else -CLIP
    # Only MULTIPV lines are known: an unlisted non-idea move scores at most the last line.
    best_non_idea = non_idea[0] if non_idea else lines[-1][1]
    v.update(best=best_move.uci(), gap=round(best - best_non_idea, 2), runner_gap=round(best - runner_up, 2))
    return decide(card, board, v)


def decide(card: str, board: chess.Board, v: dict) -> dict:
    """Set reason/ok on a move verdict from its best/gap/runner_gap/eval and the card's gap."""
    gap = min_gap(card)
    if not is_idea_move(card, board, chess.Move.from_uci(v['best'])):
        v['reason'] = 'best move is not the idea'
    elif v['gap'] < gap:
        v['reason'] = f'gap < {gap} to best non-idea move'
    elif v['runner_gap'] < gap:
        v['reason'] = f'gap < {gap} to runner-up idea move'
    elif v['eval'] < NOT_LOSING:
        v['reason'] = 'losing after the move'
    else:
        v['reason'] = None
    v['ok'] = v['reason'] is None
    return v


def rejudge(c: dict) -> dict:
    """A stored move verdict under today's per-card gap; the answer follows the verdict."""
    decide(c['card'], chess.Board(c['fen']), c['verdict'])
    if c['verdict']['ok']:
        c['answer'] = c['verdict']['best']
    return c


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('candidates')
    ap.add_argument('out')
    ap.add_argument('--engine', default='/usr/games/stockfish')
    ap.add_argument('--time', type=float, default=0, help='seconds per position')
    ap.add_argument('--depth', type=int, default=0, help='fixed depth (instead of --time)')
    ap.add_argument('--threads', type=int, default=3)
    ap.add_argument('--rejudge', action='store_true', help='re-apply the gap to stored move verdicts (no engine)')
    args = ap.parse_args()

    if args.rejudge:
        with open(args.candidates) as f, open(args.out, 'w') as out:
            for line in f:
                c = json.loads(line)
                out.write(json.dumps(rejudge(c) if c['type'] == 'move' else c, ensure_ascii=False) + '\n')
        return
    if bool(args.time) == bool(args.depth):
        ap.error('give exactly one of --time / --depth')
    limit = chess.engine.Limit(time=args.time) if args.time else chess.engine.Limit(depth=args.depth)
    done = set()
    if os.path.exists(args.out):
        with open(args.out) as f:
            done = {(j['card'], j['type'], j['fen']) for j in map(json.loads, f)}
    engine = chess.engine.SimpleEngine.popen_uci(args.engine)
    engine.configure({'Threads': args.threads, 'Hash': 256})
    n = 0
    try:
        with open(args.candidates) as f, open(args.out, 'a') as out:
            for line in f:
                c = json.loads(line)
                if (c['card'], c['type'], c['fen']) in done:
                    continue
                board = chess.Board(c['fen'])
                infos = engine.analyse(board, limit, multipv=1 if c['type'] == 'tap' else MULTIPV)
                c['verdict'] = judge(c['card'], c['type'], c['fen'], infos)
                c['verdict']['depth'] = infos[0].get('depth')
                if c['verdict']['ok'] and c['type'] == 'move':
                    c['answer'] = c['verdict']['best']
                out.write(json.dumps(c, ensure_ascii=False) + '\n')
                out.flush()
                n += 1
                if n % 25 == 0:
                    print(f'verified {n}', flush=True)
    finally:
        engine.quit()
    print(f'done, {n} verified', flush=True)


if __name__ == '__main__':
    main()
