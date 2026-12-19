"""Generate the pattern-card "Prove it" spec map (frontend prove-specs.ts).

The card -> Lichess puzzle theme mapping is authored by hand below (MAPPING).
Cards in the puzzle categories that no theme really trains are listed in DROPPED
with the reason, so coverage stays honest. Level and board data are read live
from public.pattern_cards (read-only), which this script uses to:
  - check every mapped card is published, has a diagram, and sits in a puzzle category;
  - set each card's rating band from its level (BANDS);
  - check every authored check question: the answer square holds a piece, is one
    of the card's marks or arrow endpoints, and for "gives mate" questions every
    mate in one from the diagram (White to move) starts on that square.

Usage (from backend/, SUPABASE_DB_URL in the environment):
    venv/bin/python scripts/gen_card_prove_specs.py            # validate + write prove-specs.ts
    venv/bin/python scripts/gen_card_prove_specs.py --check    # validate only
Puzzle coverage per card: scripts/check_card_prove_coverage.py.
"""

import argparse
import json
import os
import subprocess
import sys

import chess

BACKEND = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, BACKEND)

from services.tug_pack import CARD_THEMES  # noqa: E402

OUT = os.path.join(BACKEND, '..', 'frontend', 'src', 'components', 'pattern-cards', 'prove-specs.ts')

PUZZLE_CATEGORIES = frozenset({
    'Tactics', 'Checkmate', 'Endgame', 'Sacrifices', 'Material', 'Passed pawns', 'Saving the game',
})
BANDS = {'ivory': (600, 1100), 'gold': (1100, 1500), 'royal': (1500, 1900), 'noir': (1900, 2400)}

PROMPTS = {
    'pinned': ('Tap the pinned piece', 'Нажмите на связанную фигуру', 'Байланған фигураны басыңыз'),
    'trapped': ('Tap the trapped piece', 'Нажмите на пойманную фигуру', 'Қамалған фигураны басыңыз'),
    'exposedKing': ('Tap the king with no shelter', 'Нажмите на короля без укрытия', 'Қорғансыз патшаны басыңыз'),
    'overloaded': ('Tap the overloaded defender', 'Нажмите на перегруженного защитника',
                   'Шамадан тыс жүктелген қорғаушыны басыңыз'),
    'blocker': ('Tap the piece that blocks the line', 'Нажмите на фигуру, которая загораживает линию',
                'Сызықты жауып тұрған фигураны басыңыз'),
    'uncovers': ('Tap the piece that moves to uncover the attack', 'Нажмите на фигуру, которая уйдёт и откроет нападение',
                 'Кетіп, шабуылды ашатын фигураны басыңыз'),
    'uncoversCheck': ('Tap the piece that uncovers the check', 'Нажмите на фигуру, которая откроет шах',
                      'Шахты ашатын фигураны басыңыз'),
    'losesGuard': ('Tap the piece that will lose its defender', 'Нажмите на фигуру, которая лишится защиты',
                   'Қорғаушысынан айырылатын фигураны басыңыз'),
    'doubleCheck': ('Tap the piece that moves to give double check', 'Нажмите на фигуру, которая пойдёт и даст двойной шах',
                    'Жүріп, қос шах беретін фигураны басыңыз'),
    'queenGuard': ("Tap the queen's only defender", 'Нажмите на единственного защитника ферзя',
                   'Уәзірдің жалғыз қорғаушысын басыңыз'),
    'chaseDefender': ('Tap the defender White will chase away', 'Нажмите на защитника, которого белые прогонят',
                      'Ақтар қуып жіберетін қорғаушыны басыңыз'),
    'inTheWay': ("Tap White's piece that is in the way", 'Нажмите на белую фигуру, которая мешает',
                 'Жолға кедергі болып тұрған ақ фигураны басыңыз'),
    'forker': ('Tap the piece that can fork', 'Нажмите на фигуру, которая может сделать вилку',
               'Айыр жасай алатын фигураны басыңыз'),
    'guardF6': ('Tap the only guard of f6', 'Нажмите на единственного защитника поля f6',
                'f6 өрісінің жалғыз қорғаушысын басыңыз'),
    'mates': ('Tap the piece that gives mate', 'Нажмите на фигуру, которая поставит мат', 'Мат қоятын фигураны басыңыз'),
}

# card_id -> (themes, check) where check is (prompt key, answer square) or None.
# Themes: the most specific Lichess tag for the card's idea. A second tag only
# where one alone can't fill a 20-puzzle band (see check_card_prove_coverage.py).
MAPPING = {
    # Tactics
    'D2·1': (['trappedPiece'], ('trapped', 'h5')),
    'D2·2': (['hangingPiece'], None),
    'D2·3': (['exposedKing'], ('exposedKing', 'a8')),
    'D2·4': (['capturingDefender', 'deflection'], ('overloaded', 'e6')),
    'D2·5': (['discoveredAttack'], ('blocker', 'f3')),
    'D2·6': (['fork'], None),
    'E1·1': (['pin'], ('pinned', 'f6')),
    'E1·3': (['discoveredAttack'], ('uncovers', 'd3')),
    'E1·4': (['skewer'], None),
    'E1·6': (['discoveredCheck'], ('uncoversCheck', 'f3')),
    'E1·7': (['xRayAttack'], None),
    'E1·8': (['interference'], ('losesGuard', 'c4')),
    'E1·9': (['doubleCheck'], ('doubleCheck', 'h4')),
    'E1·11': (['deflection'], ('queenGuard', 'e8')),
    'E2·1': (['deflection'], ('chaseDefender', 'b8')),
    'E2·2': (['clearance'], ('inTheWay', 'a3')),
    'E2·3': (['fork'], ('forker', 'd6')),
    'E2·4': (['attraction'], None),
    'E2·5': (['intermezzo'], None),
    'E2·7': (['capturingDefender'], ('guardF6', 'c3')),
    'E2·9': (['underPromotion'], None),
    # Sacrifices: Lichess tags the sacrifice, not the piece given up.
    'E3·1': (['sacrifice'], None),
    'E3·2': (['sacrifice'], None),
    'E3·3': (['sacrifice'], None),
    'E3·4': (['sacrifice'], None),
    'E3·5': (['sacrifice'], None),
    'E3·6': (['sacrifice'], None),
    # Checkmate
    'G1·5': (['mateIn3', 'mateIn4'], None),
    'J1·2': (['attackingF2F7'], None),
    'J2·3': (['smotheredMate'], ('mates', 'h6')),
    'J2·5': (['cornerMate'], ('mates', 'd6')),
    'J3·1': (['arabianMate'], ('mates', 'g2')),
    'J3·2': (['hookMate'], ('mates', 'a8')),
    'J3·3': (['killBoxMate'], ('mates', 'b7')),
    'J3·4': (['operaMate'], ('mates', 'd1')),
    'J3·6': (['vukovicMate'], ('mates', 'a7')),
    'J3·7': (['operaMate'], ('mates', 'd1')),  # Mayet's mate is Lichess's operaMate shape
    'J3·8': (['blindSwineMate'], ('mates', 'b7')),
    'J4·3': (['swallowstailMate'], ('mates', 'f2')),
    'J4·4': (['dovetailMate'], ('mates', 'f8')),
    'J4·5': (['triangleMate'], ('mates', 'a5')),
    'J5·3': (['backRankMate'], ('mates', 'f1')),
    'J5·4': (['anastasiaMate'], ('mates', 'f1')),
    'J5·5': (['pillsburysMate'], ('mates', 'h1')),
    'J5·6': (['morphysMate'], ('mates', 'c7')),
    'J5·7': (['epauletteMate'], ('mates', 'h6')),
    'J5·8': (['bodenMate'], ('mates', 'f4')),
    'J5·9': (['doubleBishopMate'], ('mates', 'f5')),
    'J5·11': (['balestraMate'], ('mates', 'g4')),
    # Endgame / Passed pawns: the ending type the card's technique lives in.
    'A4·1': (['pawnEndgame'], None),
    'A4·2': (['pawnEndgame'], None),
    'A4·4': (['pawnEndgame'], None),
    'A4·6': (['advancedPawn'], None),
    'A4·8': (['knightEndgame'], None),
    'F1·1': (['pawnEndgame'], None),
    'F1·6': (['pawnEndgame'], None),
    'F1·7': (['zugzwang'], None),
    'G1·4': (['bishopEndgame'], None),
    'G1·6': (['bishopEndgame'], None),
    'H1·2': (['rookEndgame'], None),
    'H1·4': (['underPromotion'], None),
    'I1·1': (['zugzwang'], None),
    'I1·2': (['pawnEndgame'], None),
    'I1·4': (['pawnEndgame'], None),
    'I1·5': (['pawnEndgame'], None),
    'I1·7': (['pawnEndgame'], None),
    'I1·8': (['pawnEndgame'], None),
    'I1·10': (['rookEndgame'], None),
    'I1·12': (['pawnEndgame'], None),
    'I1·13': (['pawnEndgame'], None),
    'I1·15': (['pawnEndgame'], None),
    # Saving the game: Lichess "equality" = come back from a losing position to a draw.
    'I1·6': (['equality'], None),
    'I1·9': (['equality'], None),
    'I1·11': (['equality'], None),
}

NO_THEME = 'no Lichess theme trains this'
DROPPED = {
    'C1·1': f'{NO_THEME}: counting material is an evaluation skill',
    'C1·2': f'{NO_THEME}: material imbalance evaluation',
    'C1·3': f'{NO_THEME}: material imbalance evaluation',
    'C1·4': f'{NO_THEME}: material imbalance evaluation',
    'C1·5': f'{NO_THEME}: material imbalance evaluation',
    'C1·6': f'{NO_THEME}: material imbalance evaluation',
    'C1·7': f'{NO_THEME}: material imbalance evaluation',
    'E1·2': f'{NO_THEME}: battery',
    'E1·5': f'{NO_THEME}: Alekhine\'s gun',
    'E1·10': f'{NO_THEME}: windmill (discoveredCheck puzzles are one-shot, not a repeat)',
    'E2·6': f'{NO_THEME}: double attack by two pieces (Lichess "fork" is one piece)',
    'E2·8': f'{NO_THEME}: gain of tempo',
    'E3·7': f'{NO_THEME}: desperado',
    'E3·8': f'{NO_THEME}: Greek gift (sacrifice/kingsideAttack are too broad)',
    'G1·3': f'{NO_THEME}: B+N mate technique',
    'J1·1': f'{NO_THEME}: Légal\'s mate',
    'J1·3': f'{NO_THEME}: Fool\'s mate (the lesson is defensive)',
    'J2·1': f'{NO_THEME}: pawn mate',
    'J2·2': f'{NO_THEME}: Blackburne\'s mate',
    'J2·4': f'{NO_THEME}: double knight mate',
    'J2·6': f'{NO_THEME}: Réti\'s mate',
    'J3·5': f'{NO_THEME}: Anderssen\'s mate',
    'J4·1': f'{NO_THEME}: Damiano\'s mate',
    'J4·2': f'{NO_THEME}: Lolli\'s mate',
    'J4·6': f'{NO_THEME}: Max Lange\'s mate',
    'J4·7': f'{NO_THEME}: kiss of death (generic mateIn1 would not train it)',
    'J5·1': f'{NO_THEME}: ladder mate technique',
    'J5·2': f'{NO_THEME}: box mate technique',
    'J5·10': f'{NO_THEME}: Greco\'s mate',
    'A4·3': f'{NO_THEME}: isolated passer backed by pieces',
    'A4·5': f'{NO_THEME}: connected passers (advancedPawn is single pawns)',
    'A4·7': f'{NO_THEME}: queen vs rook\'s pawn stalemate draw',
    'A4·9': f'{NO_THEME}: queen vs bishop\'s pawn stalemate draw',
    'A5·1': f'{NO_THEME}: trading into a known pieces-only win',
    'A5·2': f'{NO_THEME}: trading into a known pieces-only draw',
    'A5·3': f'{NO_THEME}: trading into a won ending',
    'A5·4': f'{NO_THEME}: trading into a wrong-bishop draw',
    'A5·5': f'{NO_THEME}: trading queens into a won pawn ending',
    'A5·6': f'{NO_THEME}: trading queens into a drawn pawn ending',
    'H1·3': f'{NO_THEME}: Philidor defence (rookEndgame puzzles are mostly wins)',
    'H1·6': f'{NO_THEME}: Vančura defence (rookEndgame puzzles are mostly wins)',
    'I1·14': f'{NO_THEME}: fortress',
}


def load_cards():
    """Published cards from public.pattern_cards, read-only via psql."""
    url = os.environ.get('SUPABASE_DB_URL')
    if not url:
        sys.exit('SUPABASE_DB_URL is not set (source backend/.env)')
    sql = ("select coalesce(json_agg(json_build_object('id', card_id, 'level', level, 'fen', fen, "
           "'category', body->'en'->>'category', 'board', body->'board')), '[]') "
           "from public.pattern_cards where status = 'published'")
    out = subprocess.run(['psql', url, '-Atc', sql], capture_output=True, text=True, check=True).stdout
    return {c['id']: c for c in json.loads(out)}


def mating_squares(fen: str) -> set[str]:
    """From-squares of every White mate in one in a card diagram."""
    board = chess.Board(f'{fen} w - - 0 1')
    out = set()
    for move in board.legal_moves:
        board.push(move)
        if board.is_checkmate():
            out.add(chess.square_name(move.from_square))
        board.pop()
    return out


def validate(cards: dict) -> list[str]:
    errors = []
    for cid in set(MAPPING) & set(DROPPED):
        errors.append(f'{cid}: both mapped and dropped')
    puzzle_cards = {cid for cid, c in cards.items() if c['category'] in PUZZLE_CATEGORIES}
    for cid in sorted(puzzle_cards - set(MAPPING) - set(DROPPED)):
        errors.append(f'{cid}: puzzle-category card neither mapped nor dropped')
    for cid, (themes, check) in MAPPING.items():
        card = cards.get(cid)
        if card is None:
            errors.append(f'{cid}: not a published card')
            continue
        if card['category'] not in PUZZLE_CATEGORIES:
            errors.append(f'{cid}: category {card["category"]} has no puzzles')
        if not card['fen']:
            errors.append(f'{cid}: no diagram')
        if card['level'] not in BANDS:
            errors.append(f'{cid}: unknown level {card["level"]}')
        errors += [f'{cid}: theme {t} not in CARD_THEMES' for t in themes if t not in CARD_THEMES]
        if check is None:
            continue
        key, answer = check
        board = chess.Board(f'{card["fen"]} w - - 0 1')
        targets = set(card['board'].get('marks') or []) | {sq for a in card['board'].get('arrows') or [] for sq in a}
        if board.piece_at(chess.parse_square(answer)) is None:
            errors.append(f'{cid}: check answer {answer} is empty')
        if answer not in targets:
            errors.append(f'{cid}: check answer {answer} is not marked or on an arrow')
        if key == 'mates' and mating_squares(card['fen']) != {answer}:
            errors.append(f'{cid}: mates from {sorted(mating_squares(card["fen"]))}, not only {answer}')
    return errors


def ts_str(text: str) -> str:
    return "'" + text.replace('\\', '\\\\').replace("'", "\\'") + "'"


def spec_ts(cid: str, card: dict) -> str:
    themes, check = MAPPING[cid]
    lo, hi = BANDS[card['level']]
    line = f"  '{cid}': {{ themes: [{', '.join(map(ts_str, themes))}], rating: [{lo}, {hi}]"
    if not check:
        return line + ' },'
    en, ru, kk = PROMPTS[check[0]]
    return (f"{line},\n    check: {{\n      prompt: {{ en: {ts_str(en)}, ru: {ts_str(ru)}, kk: {ts_str(kk)} }},\n"
            f"      answer: '{check[1]}',\n    }},\n  }},")


HEADER = '''/**
 * "Prove it" spec per pattern card, keyed by card_id.
 *
 * GENERATED by backend/scripts/gen_card_prove_specs.py from its hand-authored
 * card -> Lichess theme map and the live public.pattern_cards rows (level ->
 * rating band, check answers validated against each diagram). Do not edit by
 * hand; change the generator and re-run it. Puzzle coverage per card:
 * backend/scripts/check_card_prove_coverage.py.
 */
import type { ProveSpec } from './prove';

export const PROVE_SPECS: Record<string, ProveSpec> = {
'''


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--check', action='store_true', help='validate only, do not write')
    args = parser.parse_args()
    cards = load_cards()
    errors = validate(cards)
    if errors:
        print('\n'.join(errors), file=sys.stderr)
        sys.exit(1)
    print(f'{len(MAPPING)} mapped, {len(DROPPED)} dropped, '
          f'{sum(1 for _, c in MAPPING.values() if c)} with a check question')
    if args.check:
        return
    order = {cid: i for i, cid in enumerate(sorted(cards, key=lambda c: (c.split('·')[0], int(c.split('·')[1]))))}
    body = '\n'.join(spec_ts(cid, cards[cid]) for cid in sorted(MAPPING, key=order.get))
    with open(OUT, 'w', encoding='utf-8') as f:
        f.write(HEADER + body + '\n};\n')
    print(f'wrote {os.path.relpath(OUT)}')


if __name__ == '__main__':
    main()
