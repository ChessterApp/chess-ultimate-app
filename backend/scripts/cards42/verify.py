"""Verify TWIC candidates with Stockfish + Syzygy (runs on vps3, not the app box).

Reads candidates from mine_twic.py, keeps up to --per-card per card (seeded
sample), and appends one verdict line per candidate (resumable). Kept items
carry the exercise fields; rejected ones a `reason`.

  C1·1      choose: "How many points is <side> ahead?" (3 options); kept if the engine
            agrees the side ahead is better (>= +1.0 for it)
  C1·2..7   choose: "Who is better?" White (eval >= +1.0) / about equal (|eval| <= 0.3) /
            Black (<= -1.0); evals in between are dropped, so buckets are >= 0.7 apart
  A4·3/A4·5 find_move: Stockfish's best move is an idea move (positions.is_idea_move),
            >= GAP better than the best non-idea move and than the runner-up, not losing
  A5·*      find_move: a piece capture whose best recapture (tablebase, or the engine's PV
            when 6 men remain after the capture) leaves the card's <= 5-man ending
            (positions.trade_card); the engine's best move is that capture, and
            every other move is >= GAP worse: for a win (A5·1/3/5) no other move is
            winning (<= +2.0), for a draw (A5·2/4/6) every other move loses (<= -GAP)
  J1·3      choose: the safe move (the game move) among two Fool's-mate blunders;
            kept if the safe move is not losing (>= NOT_LOSING)

Usage (on vps3):
    python -m cards42.verify twic.jsonl verified.jsonl --time 1 --threads 2
"""

import argparse
import collections
import json
import os
import random

import chess
import chess.engine
import chess.syzygy

from .common import GAP, NOT_LOSING
from .positions import fools_blunders, is_idea_move, point_lead, trade_candidates, trade_card

MULTIPV = 5
MATE = 100000
CLIP = 15.0
BETTER, EQUAL = 1.0, 0.3
NOT_WINNING = 2.0
WHO = ['White is better', 'About equal', 'Black is better']
# Candidates checked per card (default --per-card): the find-the-move cards pass far less often.
CAPS = {'A4·3': 400, 'A4·5': 400, 'A5': 1500}


def pawns(score: chess.engine.PovScore, turn: chess.Color) -> float:
    return max(-CLIP, min(CLIP, score.pov(turn).score(mate_score=MATE) / 100))


def lines(board: chess.Board, infos: list) -> list[tuple[chess.Move, float]]:
    return [(i['pv'][0], pawns(i['score'], board.turn)) for i in infos if i.get('pv')]


def judge_choose_who(white_eval: float) -> dict:
    if white_eval >= BETTER:
        answer = 0
    elif abs(white_eval) <= EQUAL:
        answer = 1
    elif white_eval <= -BETTER:
        answer = 2
    else:
        return {'reason': 'eval between buckets'}
    return {'type': 'choose', 'question': 'Who is better?', 'options': WHO, 'answer': answer}


def judge_counting(board: chess.Board, white_eval: float, rng: random.Random) -> dict:
    lead = point_lead(board)
    side = 'White' if lead > 0 else 'Black'
    if (white_eval if lead > 0 else -white_eval) < BETTER:
        return {'reason': 'side ahead in material is not better'}
    n = abs(lead)
    options = sorted({n, *rng.sample([x for x in range(1, 12) if x != n and abs(x - n) <= 3], 2)})
    return {'type': 'choose', 'question': f'How many points is {side} ahead?', 'options': [str(o) for o in options],
            'answer': options.index(n)}


def judge_find(card: str, board: chess.Board, infos: list) -> dict:
    ls = lines(board, infos)
    best_move, best = ls[0]
    non_idea = [s for m, s in ls if not is_idea_move(card, board, m)]
    best_non_idea = non_idea[0] if non_idea else ls[-1][1]
    runner_up = ls[1][1] if len(ls) > 1 else -CLIP
    v = {'gap': round(best - best_non_idea, 2), 'eval': round(best, 2)}
    if not is_idea_move(card, board, best_move):
        v['reason'] = 'best move is not the idea'
    elif best - best_non_idea < GAP or best - runner_up < GAP:
        v['reason'] = f'gap < {GAP}'
    elif best < NOT_LOSING:
        v['reason'] = 'losing after the move'
    else:
        v.update(type='find_move', answer=best_move.uci())
    return v


def _value(tb: chess.syzygy.Tablebase, board: chess.Board) -> int:
    """Tablebase WDL for the side to move, cursed results counted as draws."""
    if board.is_checkmate():
        return -2
    if board.is_game_over():
        return 0
    wdl = tb.probe_wdl(board)
    return wdl if abs(wdl) == 2 else 0


def trade_outcome(tb: chess.syzygy.Tablebase, board: chess.Board, move: chess.Move, engine_reply: chess.Move | None):
    """(board after the best recapture, captured piece type, tablebase result for the trader),
    or None when the best reply is not a recapture into <= 5 men. With <= 5 men after the
    capture the tablebase picks the reply; otherwise the engine's (its PV) must recapture."""
    captured = board.piece_type_at(move.to_square)
    after = board.copy(stack=False)
    after.push(move)
    if chess.popcount(after.occupied) > 5:
        if engine_reply is None or engine_reply.to_square != move.to_square or not after.is_capture(engine_reply):
            return None
        after.push(engine_reply)
        return after, captured, _value(tb, after)
    scored = []
    for r in after.legal_moves:
        after.push(r)
        scored.append((-_value(tb, after), r))
        after.pop()
    if not scored:
        return None
    best = max(s for s, _ in scored)
    recaptures = [r for s, r in scored if s == best and r.to_square == move.to_square]
    if not recaptures:
        return None
    after.push(recaptures[0])
    return after, captured, -best


def judge_trade(tb: chess.syzygy.Tablebase, board: chess.Board, infos: list) -> dict:
    ls = lines(board, infos)
    best_move, _ = ls[0]
    if best_move not in trade_candidates(board):
        return {'reason': 'best move is not a piece trade'}
    pv = infos[0]['pv']
    out = trade_outcome(tb, board, best_move, pv[1] if len(pv) > 1 else None)
    if out is None:
        return {'reason': 'no forced recapture into a tablebase ending'}
    after, captured, result = out
    alts = [s for m, s in ls if m != best_move]
    best_alt = alts[0] if alts else -CLIP
    worse = best_alt <= -GAP
    card = trade_card(board, after, captured, result, worse)
    v = {'tb_after_trade': {2: 'win', 0: 'draw', -2: 'loss'}[result], 'best_alt': round(best_alt, 2)}
    if card is None:
        v['reason'] = 'trade does not give a card ending'
    elif result == 2 and best_alt > NOT_WINNING:
        v['reason'] = 'another move also wins'
    else:
        v.update(card=card, type='find_move', answer=best_move.uci(), line=[best_move.uci(), after.peek().uci()])
    return v


def judge_fools(c: dict, board: chess.Board, infos: list, rng: random.Random) -> dict:
    """`infos` analyse the position after the safe (game) move."""
    safe = chess.Move.from_uci(c['game_move'])
    blunders = sorted(m.uci() for m in fools_blunders(board))
    if len(blunders) < 2 or safe.uci() in blunders:
        return {'reason': 'fewer than two Fool\'s-mate blunders'}
    score = pawns(infos[0]['score'], board.turn)
    if score < NOT_LOSING:
        return {'reason': 'safe move is losing'}
    blunders.sort(key=lambda u: (chess.square_file(chess.parse_square(u[:2])) not in (5, 6), u))
    options = [safe.uci(), *blunders[:2]]
    rng.shuffle(options)
    return {'type': 'choose', 'question': 'Which move is safe?', 'options': options, 'answer': options.index(safe.uci()),
            'eval_safe': round(score, 2)}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('candidates')
    ap.add_argument('out')
    ap.add_argument('--engine', default='/usr/games/stockfish')
    ap.add_argument('--tb', default='/root/syzygy')
    ap.add_argument('--time', type=float, default=1.0)
    ap.add_argument('--depth', type=int, default=18)
    ap.add_argument('--threads', type=int, default=2)
    ap.add_argument('--per-card', type=int, default=150)
    ap.add_argument('--cards', default='', help='only these candidate cards (comma-separated)')
    args = ap.parse_args()

    rng = random.Random(20261219)
    by_card = collections.defaultdict(list)
    with open(args.candidates) as f:
        for line in f:
            c = json.loads(line)
            by_card[c['card']].append(c)
    todo = []
    for card, cs in sorted(by_card.items()):
        if args.cards and card not in args.cards.split(','):
            continue
        rng.shuffle(cs)
        todo += cs[:CAPS.get(card, args.per_card)]
    done = set()
    if os.path.exists(args.out):
        with open(args.out) as f:
            done = {(j['cand'], j['fen']) for j in map(json.loads, f)}

    engine = chess.engine.SimpleEngine.popen_uci(args.engine)
    engine.configure({'Threads': args.threads, 'Hash': 256, 'SyzygyPath': args.tb})
    limit = chess.engine.Limit(time=args.time, depth=args.depth)
    n = 0
    with chess.syzygy.open_tablebase(args.tb) as tb, open(args.out, 'a') as out:
        try:
            for c in todo:
                if (c['card'], c['fen']) in done:
                    continue
                board = chess.Board(c['fen'])
                card = c['card']
                multipv = MULTIPV if card in ('A4·3', 'A4·5', 'A5') else 1
                probe = board
                if card == 'J1·3':
                    probe = board.copy(stack=False)
                    probe.push_uci(c['game_move'])
                infos = engine.analyse(probe, limit, multipv=multipv)
                white_eval = pawns(infos[0]['score'], chess.WHITE)
                if card == 'C1·1':
                    v = judge_counting(board, white_eval, rng)
                elif card.startswith('C1'):
                    v = judge_choose_who(white_eval)
                elif card in ('A4·3', 'A4·5'):
                    v = judge_find(card, board, infos)
                elif card == 'A5':
                    v = judge_trade(tb, board, infos)
                else:
                    v = judge_fools(c, board, infos, rng)
                v.setdefault('card', card)
                v.update(cand=card, fen=c['fen'], source=c['source'], white_eval=round(white_eval, 2),
                         depth=infos[0].get('depth'), ok='reason' not in v)
                out.write(json.dumps(v, ensure_ascii=False) + '\n')
                out.flush()
                n += 1
                if n % 25 == 0:
                    print(f'verified {n}/{len(todo)}', flush=True)
        finally:
            engine.quit()
    print(f'done, {n} verified', flush=True)


if __name__ == '__main__':
    main()
