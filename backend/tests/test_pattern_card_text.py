"""Rewritten card text batches (EN/RU/KK) for the pattern-card deck."""
import importlib.util
import os

_HERE = os.path.dirname(__file__)


def _load(name):
    spec = importlib.util.spec_from_file_location(name, os.path.join(_HERE, '..', 'scripts', f'{name}.py'))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


text = _load('load_pattern_card_text')
seed = _load('seed_pattern_cards')

CARDS = text.load_cards()
SEED = {c['card_id']: c for c in seed.load_seed()}


def test_batches_have_unique_known_cards():
    ids = [c['card_id'] for c in CARDS]
    assert len(ids) >= 10
    assert len(ids) == len(set(ids))
    assert set(ids) <= set(SEED)


def test_every_language_has_title_idea_and_body():
    for c in CARDS:
        for lang in text.LANGS:
            for field in ('title', 'category', 'idea', 'body'):
                assert c[lang][field].strip(), (c['card_id'], lang, field)


def test_languages_share_the_same_structure():
    for c in CARDS:
        shapes = {lang: (tuple(sorted(c[lang])), len(c[lang].get('list', [])), len(c[lang].get('tips', [])))
                  for lang in text.LANGS}
        assert len(set(shapes.values())) == 1, (c['card_id'], shapes)


def test_board_annotations_use_real_squares():
    squares = {f + r for f in 'abcdefgh' for r in '12345678'}
    for c in CARDS:
        for a, b in c.get('arrows', []):
            assert a in squares and b in squares, c['card_id']


def test_sql_only_touches_text_columns():
    sql = text.build_sql(CARDS[:1])
    assert 'title = title ||' in sql and 'body =' in sql
    for col in ('level', 'fen', 'status'):
        assert f'{col} =' not in sql


def test_sql_escapes_quotes():
    sql = text.build_sql([c for c in CARDS if c['card_id'] == 'A1·1'])
    assert "King''s Pawn Opening" in sql


def test_c3_3_board_fix_is_in_seed():
    assert SEED['C3·3']['fen'] == '8/4k3/3R4/1q5p/8/P2R3P/3K4/8'


def test_boardless_cards_carry_a_quote_and_no_annotations():
    for c in CARDS:
        if SEED[c['card_id']]['fen'] is None:
            assert not c.get('arrows') and not c.get('marks'), c['card_id']
            for lang in text.LANGS:
                assert c[lang].get('quote', '').strip(), (c['card_id'], lang)
