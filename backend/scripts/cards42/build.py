"""Assemble backend/data/card_exercises_42/<card>.json and the coverage report.

Inputs (all JSONL): puzzle hits (mine_puzzles.py), tablebase items (endgames.py),
TWIC candidates (mine_twic.py) and their verdicts (verify.py).

  puzzle cards  the card level's rating band only (no widening), RD <= 80 before RD > 80,
                most popular first, spread over four rating steps, each pick re-checked with
                the current detectors; a puzzle serves one card only (scarcest cards pick first)
  tablebase     defence cards: find_move items first, then hold_draw; mate cards spread
                over their mate-in band
  TWIC          verified items, one per game, answers spread across the options; A5 cards
                are filled up with verified Syzygy-generated trades (transitions.py) after the TWIC ones

Usage (from backend/, SUPABASE_DB_URL in the environment for card levels):
    venv/bin/python -m scripts.cards42.build --puzzles P --tb T --twic C [C2] --verified V [V2] --report R
"""

import argparse
import collections
import json
import os
import sys

from .common import BANDS, OUT_DIR, TARGET, write_card
from .mates import classify_solution
from .tactics import detect_solution

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from gen_card_prove_specs import DROPPED, load_cards

PUZZLE_CARDS = ['J1·1', 'J2·1', 'J2·2', 'J2·4', 'J2·6', 'J3·5', 'J4·1', 'J4·2', 'J4·6', 'J4·7', 'J5·10',
                'E1·2', 'E1·5', 'E1·10', 'E2·6', 'E2·8', 'E3·7', 'E3·8']
TB_CARDS = ['G1·3', 'J5·1', 'J5·2', 'H1·3', 'H1·6', 'I1·14', 'A4·7', 'A4·9']
TWIC_CARDS = ['C1·1', 'C1·2', 'C1·3', 'C1·4', 'C1·5', 'C1·6', 'C1·7', 'A4·3', 'A4·5',
              'A5·1', 'A5·2', 'A5·3', 'A5·4', 'A5·5', 'A5·6', 'J1·3']
STEPS = 4
RESERVE = 25  # re-checked matches kept per rating step


def read(path):
    with open(path) as f:
        return [json.loads(line) for line in f if line.strip()]


def read_card(card):
    with open(os.path.join(OUT_DIR, f'{card}.json')) as f:
        return json.load(f)['items']


def spread(items, key, n=TARGET):
    """Round-robin over groups of `key` (keeps each group's order) until n are picked."""
    groups = collections.OrderedDict()
    for it in items:
        groups.setdefault(key(it), []).append(it)
    out = []
    while len(out) < n and any(groups.values()):
        for g in list(groups):
            if groups[g] and len(out) < n:
                out.append(groups[g].pop(0))
    return out


def puzzle_items(hits, levels, stats):
    by_card = collections.defaultdict(dict)
    for h in hits:
        by_card[h['card']].setdefault(h['id'], h)
    in_band = {}
    for card in PUZZLE_CARDS:
        lo, hi = BANDS[levels[card]]
        in_band[card] = [h for h in by_card[card].values() if lo <= h['rating'] <= hi]
        stats[card]['hits (all ratings)'] = len(by_card[card])
        stats[card]['in level band'] = len(in_band[card])
    used, out = set(), {}
    for card in sorted(PUZZLE_CARDS, key=lambda c: len(in_band[c])):
        lo, hi = BANDS[levels[card]]
        detect = classify_solution if card.startswith('J') else detect_solution
        steps = collections.defaultdict(list)
        for h in sorted(in_band[card], key=lambda h: (h['rd'] > 80, -h['popularity'], h['id'])):
            steps[min(STEPS - 1, (h['rating'] - lo) * STEPS // (hi - lo + 1))].append(h)
        # Re-check with the current detectors, best first, until each rating step has a reserve.
        checked = matching = 0
        pool = []
        for step in sorted(steps):
            kept = 0
            for h in steps[step]:
                if kept >= RESERVE:
                    break
                if h['id'] in used:
                    continue
                checked += 1
                if card in detect(h['fen'], h['solution']):
                    matching += 1
                    kept += 1
                    pool.append(h)
        stats[card]['re-checked with current detector'] = checked
        stats[card]['still matching'] = matching
        picked = spread(pool, key=lambda h: min(STEPS - 1, (h['rating'] - lo) * STEPS // (hi - lo + 1)))
        used.update(h['id'] for h in picked)
        out[card] = [{'id': f'lichess:{h["id"]}', 'fen': h['fen'], 'type': 'puzzle', 'solution': h['solution'],
                      'pass': 'play the whole solution line',
                      'source': {'lichess_puzzle': h['id'], 'rating': h['rating'], 'rd': h['rd'],
                                 'popularity': h['popularity']},
                      'verification': 'Lichess puzzle: unique solution at every move'} for h in picked]
    return out


def tb_items(rows, stats):
    out = {}
    for card in TB_CARDS:
        rows_c = [r for r in rows if r['card'] == card]
        stats[card]['tablebase-generated'] = len(rows_c)
        for t, n in collections.Counter(r['type'] for r in rows_c).items():
            stats[card][f'  of which {t}'] = n
        if card in ('G1·3', 'J5·1', 'J5·2'):
            picked = spread(sorted(rows_c, key=lambda r: r['fen']), key=lambda r: r['mate_in'])
        else:
            finds = [r for r in rows_c if r['type'] == 'find_move'][:TARGET // 2]
            holds = [r for r in rows_c if r['type'] == 'hold_draw']
            picked = finds + holds[:TARGET - len(finds)]
        items = []
        for i, r in enumerate(picked, 1):
            item = {k: v for k, v in r.items() if k not in ('card', 'source', 'tb')}
            item.update(id=f'{card}-tb-{i:02d}', source='Syzygy 3-4-5 generated position',
                        verification={'tablebase': r['tb']})
            items.append({'id': item.pop('id'), 'fen': item.pop('fen'), 'type': item.pop('type'), **item})
        out[card] = items
    return out


def twic_items(candidates, verdicts, stats):
    """TWIC game positions first; synthetic (Syzygy-generated) A5 positions only fill the rest."""
    def synthetic(c):
        return 'generated' in c['source']

    cand = collections.Counter((c['card'], synthetic(c)) for c in candidates)
    checked = collections.Counter((v['cand'], synthetic(v)) for v in verdicts)
    out = {card: [] for card in TWIC_CARDS}
    ok = collections.defaultdict(list)
    for v in verdicts:
        if v['ok']:
            ok[v['card']].append(v)
        else:
            key = v['cand'] if v['cand'] != 'A5' else 'A5 (shared trade candidates, ' + (
                'synthetic)' if synthetic(v) else 'TWIC)')
            reason = f'rejected: {v["reason"]}'
            stats[key][reason] = stats[key].get(reason, 0) + 1
    for card in TWIC_CARDS:
        group = 'A5' if card.startswith('A5') else card
        shared = ' (shared by A5·1-6)' if group == 'A5' else ''
        stats[card][f'TWIC candidates{shared}'] = cand[(group, False)]
        stats[card][f'TWIC engine-checked{shared}'] = checked[(group, False)]
        stats[card]['TWIC passed'] = sum(not synthetic(v) for v in ok[card])
        if group == 'A5':
            stats[card][f'synthetic candidates{shared}'] = cand[(group, True)]
            stats[card]['synthetic passed'] = sum(synthetic(v) for v in ok[card])
        seen, pool = set(), []
        for v in sorted(ok[card], key=synthetic):
            key = v['fen'] if synthetic(v) else (v['source']['white'], v['source']['black'], v['source']['event'])
            if key not in seen:
                seen.add(key)
                pool.append(v)
        real = [v for v in pool if not synthetic(v)]
        picked = spread(real, key=lambda v: v.get('answer'))
        picked += [v for v in pool if synthetic(v)][:TARGET - len(picked)]
        for i, v in enumerate(picked, 1):
            kind = 'syn' if synthetic(v) else 'twic'
            item = {'id': f'{card}-{kind}-{i:02d}', 'fen': v['fen'], 'type': v['type']}
            for k in ('question', 'options', 'answer', 'line'):
                if k in v:
                    item[k] = v[k]
            item['pass'] = ('pick the correct option' if v['type'] == 'choose' else 'play the answer move')
            item['source'] = v['source']
            item['verification'] = {k: v[k] for k in ('white_eval', 'gap', 'eval', 'depth', 'tb_after_trade',
                                                      'best_alt', 'eval_safe') if k in v}
            out[card].append(item)
    return out


NOTES = """## Method and caveats

- Puzzle cards: Lichess puzzles (popularity >= 80) whose solution line or final mate matches the
  card's detector (`mates.py`, `tactics.py`), strictly inside the card level's rating band. Uniqueness
  comes from Lichess (one solution at every move); no extra engine pass.
- Tablebase cards: random placements inside each card's motif, judged by Syzygy 3-4-5 on vps3.
  `mate_the_bot` / `hold_draw` need a tablebase (or engine) opponent at runtime to grade.
- TWIC cards: every 6th game of `twic_master_database.pgn` was sampled and the scan was stopped at
  about 22% of the file (the yield was already enough). Stockfish on vps3: Threads=2, depth >= 18
  or 1 s, multipv 5, Syzygy path set. `find_move` = the idea move is best and >= 0.7 better than the
  best non-idea move and the runner-up, and not losing. `choose` "who is better" buckets: >= +1.0 /
  |eval| <= 0.3 / <= -1.0 (0.7 apart; evals in between dropped).
- A5 cards: TWIC gave only 9 usable trades out of 1500 engine-checked candidates, so each card is
  topped up with Syzygy-checked synthetic positions in the card's material (`transitions.py`),
  judged by the same rule as the TWIC ones. Their ids end in `-syn-NN`.
- J1·1 (Légal's mate): a knight mate of the uncastled king after a queen sacrifice, with bishop and
  knight helping. The whole puzzle DB has 2 such lines, both rated 2100+, none in the ivory band
  600-1100. It needs another exercise type (e.g. a hand-built set of Légal-trap positions, or a
  J1·3-style "which capture is safe?" choice) — not mined here.
"""


def report(cards, levels, items, stats, kinds, path):
    lines = ['# Cards 42 — mined exercise sets (Phase A, data only)', '',
             ('Generated by `backend/scripts/cards42/build.py`. Counts below are read back from '
              '`backend/data/card_exercises_42/*.json`.'), '',
             '| Card | Level | Title idea | Exercise type | Count (target 20) | Source |', '|---|---|---|---|---|---|']
    for cid in cards:
        types = ', '.join(sorted({i['type'] for i in items[cid]})) or kinds[cid][0]
        lines.append(f'| {cid} | {levels[cid]} | {DROPPED[cid].split(": ", 1)[1]} | {types} | '
                     f'{len(items[cid])} | {kinds[cid][1]} |')
    short = [c for c in cards if len(items[c]) < TARGET]
    lines += ['', (f'Total items: {sum(len(items[c]) for c in cards)} across {len(cards)} cards; '
                   f'{len(cards) - len(short)} cards at 20.'), '', '## Cards short of 20', '']
    for c in short:
        lines.append(f'- **{c}** ({len(items[c])}): ' + '; '.join(f'{k} {v}' for k, v in stats[c].items()))
    if not short:
        lines.append('None.')
    lines += ['', NOTES, '## Funnel and discard reasons per card', '']
    for c in [*cards, 'A5 (shared trade candidates, TWIC)', 'A5 (shared trade candidates, synthetic)']:
        if stats.get(c):
            lines.append(f'- **{c}**: ' + '; '.join(f'{k.strip()} {v}' for k, v in stats[c].items()))
    lines += ['', '## Samples for coach review (3 per card)', '']
    for c in cards:
        lines.append(f'### {c}')
        for it in items[c][:3]:
            answer = it.get('solution') or it.get('answer')
            if it['type'] == 'choose':
                answer = f'{it["question"]} {it["options"]} -> {it["options"][it["answer"]]}'
            elif it['type'] == 'mate_the_bot':
                answer = f'mate in {it["mate_in"]} (pass within {it["mate_in"] + it["slack"]})'
            elif it['type'] == 'hold_draw':
                answer = f'hold {it["moves"]} moves; idea move(s) {it["idea"]}'
            lines.append(f'- `{it["fen"]}` — {it["type"]}: {answer}')
        if not items[c]:
            lines.append('- (none)')
        lines.append('')
    with open(path, 'w') as f:
        f.write('\n'.join(lines) + '\n')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--puzzles', required=True)
    ap.add_argument('--tb', required=True)
    ap.add_argument('--twic', required=True, nargs='+', help='candidates: mine_twic outputs, transitions output')
    ap.add_argument('--verified', required=True, nargs='+', help='verify.py outputs')
    ap.add_argument('--report', required=True)
    args = ap.parse_args()

    cards_db = load_cards()
    cards = sorted(DROPPED)
    levels = {c: cards_db[c]['level'] for c in cards}
    stats = collections.defaultdict(dict)
    items = {}
    items.update(puzzle_items(read(args.puzzles), levels, stats))
    items.update(tb_items(read(args.tb), stats))
    items.update(twic_items([c for p in args.twic for c in read(p)], [v for p in args.verified for v in read(p)],
                            stats))
    assert set(items) == set(cards), set(cards) ^ set(items)
    kinds = {c: ('puzzle', 'Lichess puzzles') for c in PUZZLE_CARDS}
    kinds.update({c: ('mate_the_bot' if c in ('G1·3', 'J5·1', 'J5·2') else 'find_move/hold_draw', 'Syzygy')
                  for c in TB_CARDS})
    kinds.update({c: ('choose' if c.startswith('C1') or c == 'J1·3' else 'find_move', 'TWIC + Stockfish'
                      + (' + Syzygy (+ Syzygy-generated trades)' if c.startswith('A5') else '')) for c in TWIC_CARDS})
    for c in cards:
        write_card(c, items[c])
    # Counts in the report are read back from the files just written.
    items = {c: read_card(c) for c in cards}
    report(cards, levels, items, stats, kinds, args.report)
    for c in cards:
        print(f'{c:6} {len(items[c]):3}')


if __name__ == '__main__':
    main()
