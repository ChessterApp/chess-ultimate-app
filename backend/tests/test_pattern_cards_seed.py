"""Seed data for the pattern-card deck (migration 062)."""
import collections
import importlib.util
import os

import chess

_SPEC = importlib.util.spec_from_file_location(
    'seed_pattern_cards',
    os.path.join(os.path.dirname(__file__), '..', 'scripts', 'seed_pattern_cards.py'),
)
seed = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(seed)

CARDS = seed.load_seed()


def test_deck_has_190_unique_cards():
    assert len(CARDS) == 190
    assert len({c['card_id'] for c in CARDS}) == 190
    assert len({(c['group_code'], c['seq']) for c in CARDS}) == 190


def test_card_id_matches_group_and_seq():
    for c in CARDS:
        assert c['card_id'] == f"{c['group_code']}·{c['seq']}"


def test_every_card_has_exactly_one_approved_level():
    counts = collections.Counter(c['level'] for c in CARDS)
    assert counts == {'ivory': 32, 'gold': 47, 'royal': 67, 'noir': 44}


def test_positions_are_legal_or_empty():
    empty = [c for c in CARDS if c['fen'] is None]
    assert len(empty) == 6  # Body and Mind cards
    for c in CARDS:
        if c['fen'] is None:
            continue
        board = chess.Board(c['fen'] + ' w - - 0 1')
        # side to move isn't stored; a legal position is valid for one of the two sides
        if not board.is_valid():
            board.turn = chess.BLACK
        assert board.is_valid(), c['card_id']


def test_every_card_has_an_english_title():
    assert all(c['title_en'].strip() for c in CARDS)


def test_sql_escapes_quotes_and_keeps_existing_text_on_rerun():
    sql = seed.build_sql([{'card_id': 'A1·2', 'group_code': 'A1', 'seq': 2, 'level': 'ivory',
                           'fen': None, 'title_en': "Queen's Pawn Opening"}])
    assert "Queen''s Pawn Opening" in sql
    assert 'NULL' in sql
    assert 'body =' not in sql
    assert "public.pattern_cards.title || jsonb_build_object('en'" in sql
