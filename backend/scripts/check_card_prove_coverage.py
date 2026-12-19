"""Prove every mapped pattern card can fill a fresh puzzle set.

For each card in gen_card_prove_specs.MAPPING, runs the same pack query the
Prove-it session makes (that card's themes, its level's rating band, strict
in-band: no widening) against the real Lichess puzzles DB and asserts it returns
at least MIN_PUZZLES distinct puzzles. Prints each card's pool size, per-category
counts, the smallest pool, and the dropped cards. Exits 1 when any card falls short.

Usage (from backend/, SUPABASE_DB_URL in the environment):
    venv/bin/python scripts/check_card_prove_coverage.py [--db PATH]
"""

import argparse
import collections
import os
import random
import sys

BACKEND = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, BACKEND)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from gen_card_prove_specs import BANDS, DROPPED, MAPPING, load_cards  # noqa: E402
from services import tug_pack  # noqa: E402
from services.puzzle_rush_source import PuzzleSource  # noqa: E402

MIN_PUZZLES = 20


def pool_size(source: PuzzleSource, themes, lo: int, hi: int) -> int:
    """Distinct quality puzzles the pack can draw from for these themes and band."""
    sql = ('SELECT count(DISTINCT t.puzzle_id) FROM puzzle_themes t JOIN puzzles p ON p.id = t.puzzle_id '
           f"WHERE t.theme IN ({','.join('?' * len(themes))}) AND t.rating BETWEEN ? AND ? "
           f'AND {source._quality_sql(lo, hi)}')
    return source._conn().execute(sql, (*themes, lo, hi)).fetchone()[0]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--db', default=None, help='puzzles.db path (default: PUZZLE_RUSH_DB_PATH or hermes DB)')
    args = parser.parse_args()

    cards = load_cards()
    source = PuzzleSource(args.db)
    rng = random.Random(20261219)
    short = []
    per_category = collections.Counter()
    counts = {}
    for cid, (themes, _) in MAPPING.items():
        card = cards[cid]
        lo, hi = BANDS[card['level']]
        puzzles = tug_pack.pack_band(lo, hi, themes, MIN_PUZZLES, (), source, rng)
        assert all(lo <= p['rating'] <= hi and set(themes) & set(p['themes']) for p in puzzles)
        counts[cid] = pool_size(source, themes, lo, hi)
        per_category[card['category']] += 1
        print(f'{cid:7} {card["level"]:6} {lo}-{hi} {",".join(themes):32} pack={len(puzzles)} pool={counts[cid]}')
        if len({p['id'] for p in puzzles}) < MIN_PUZZLES:
            short.append(cid)

    print(f'\nmapped: {len(MAPPING)}')
    for category, n in per_category.most_common():
        print(f'  {category}: {n}')
    worst = min(counts, key=counts.get)
    print(f'min puzzle pool per card: {counts[worst]} ({worst})')
    print(f'dropped: {len(DROPPED)}')
    for cid, reason in DROPPED.items():
        print(f'  {cid} [{cards[cid]["category"]}] {reason}')
    if short:
        print(f'\nFAIL: under {MIN_PUZZLES} puzzles: {", ".join(short)}')
        sys.exit(1)
    print('\nOK: every mapped card fills a set')


if __name__ == '__main__':
    main()
