"""Load our rewritten card text (EN/RU/KK) into public.pattern_cards (migration 062).

Reads every batch file in backend/data/pattern_cards_content/ and writes:
  title  -> {"en", "ru", "kk"}            (merged into the existing title)
  body   -> {"en": {...}, "ru": {...}, "kk": {...}, "board": {hero, arrows, marks}}
Never touches card_id, level, fen or status, so cards stay drafts until published.

Usage:
    python backend/scripts/load_pattern_card_text.py --sql > /tmp/text.sql
    psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f /tmp/text.sql
"""
import glob
import json
import os
import sys

CONTENT_DIR = os.path.join(os.path.dirname(__file__), '..', 'data', 'pattern_cards_content')
LANGS = ('en', 'ru', 'kk')


def load_cards(content_dir=CONTENT_DIR):
    cards = []
    for path in sorted(glob.glob(os.path.join(content_dir, 'batch*.json'))):
        with open(path, encoding='utf-8') as f:
            cards.extend(json.load(f)['cards'])
    return cards


def _lit(value):
    return "'" + str(value).replace("'", "''") + "'"


def card_payload(card):
    title = {lang: card[lang]['title'] for lang in LANGS}
    body = {lang: {k: v for k, v in card[lang].items() if k != 'title'} for lang in LANGS}
    body['board'] = {'hero': card.get('hero'), 'arrows': card.get('arrows', []),
                     'marks': card.get('marks', [])}
    return title, body


def build_sql(cards):
    stmts = []
    for card in cards:
        title, body = card_payload(card)
        stmts.append(
            'UPDATE public.pattern_cards SET\n'
            f'  title = title || {_lit(json.dumps(title, ensure_ascii=False))}::jsonb,\n'
            f'  body = {_lit(json.dumps(body, ensure_ascii=False))}::jsonb,\n'
            '  updated_at = now()\n'
            f'WHERE card_id = {_lit(card["card_id"])};'
        )
    return 'BEGIN;\n' + '\n'.join(stmts) + '\nCOMMIT;\n'


if __name__ == '__main__':
    if '--sql' not in sys.argv:
        sys.exit(__doc__)
    sys.stdout.write(build_sql(load_cards()))
