"""Load the pattern-card deck skeleton into public.pattern_cards (migration 062).

Seeds only our own data: card ID, group code, seq, level, piece placement and
the English pattern name. Rewritten body text and RU/KK titles are filled in
later; re-running this never overwrites body text or non-English titles.

Usage:
    python backend/scripts/seed_pattern_cards.py --sql > /tmp/seed.sql   # print SQL
    psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f /tmp/seed.sql
"""
import json
import os
import sys

SEED_PATH = os.path.join(os.path.dirname(__file__), '..', 'data', 'pattern_cards_seed.json')


def load_seed(path=SEED_PATH):
    with open(path, encoding='utf-8') as f:
        return json.load(f)


def _lit(value):
    if value is None:
        return 'NULL'
    return "'" + str(value).replace("'", "''") + "'"


def build_sql(cards):
    rows = []
    for c in cards:
        title = json.dumps({'en': c['title_en']}, ensure_ascii=False)
        rows.append(
            f"({_lit(c['card_id'])}, {_lit(c['group_code'])}, {int(c['seq'])}, "
            f"{_lit(c['level'])}, {_lit(c['fen'])}, {_lit(title)}::jsonb)"
        )
    return (
        'BEGIN;\n'
        'INSERT INTO public.pattern_cards (card_id, group_code, seq, level, fen, title) VALUES\n'
        + ',\n'.join(rows)
        + '\nON CONFLICT (card_id) DO UPDATE SET\n'
        '  group_code = EXCLUDED.group_code,\n'
        '  seq = EXCLUDED.seq,\n'
        '  level = EXCLUDED.level,\n'
        '  fen = EXCLUDED.fen,\n'
        "  title = public.pattern_cards.title || jsonb_build_object('en', EXCLUDED.title->>'en'),\n"
        '  updated_at = now();\n'
        'COMMIT;\n'
    )


if __name__ == '__main__':
    if '--sql' not in sys.argv:
        sys.exit(__doc__)
    sys.stdout.write(build_sql(load_seed()))
