"""Detector tests: each card's own diagram (or a hand-made position) as a positive,
plus negatives that differ in the one detail the pattern depends on."""

import random

import chess
import chess.engine
import pytest
from scripts.cards42 import endgames, mates, positions, tactics, verify
from scripts.cards42.mine_twic import replay, scan_game


def mated(fen: str, *sans: str) -> chess.Board:
    board = chess.Board(fen if ' ' in fen else f'{fen} w - - 0 1')
    for san in sans:
        board.push_san(san)
    return board


def line(fen: str, *sans: str) -> list[str]:
    return tactics.detect_line(chess.Board(fen if ' ' in fen else f'{fen} w - - 0 1'), _moves(fen, sans))


def _moves(fen, sans):
    board = chess.Board(fen if ' ' in fen else f'{fen} w - - 0 1')
    out = []
    for san in sans:
        out.append(board.parse_san(san))
        board.push(out[-1])
    return out


# --- named mates -----------------------------------------------------------

@pytest.mark.parametrize('card, fen, sans', [
    ('J4·1', '5rk1/6p1/6P1/8/8/7Q/8/6K1', ['Qh7#']),
    ('J4·2', '6k1/5p1p/5PpQ/8/8/8/8/6K1', ['Qg7#']),
    ('J4·6', '1Q6/5Bpk/7p/8/8/8/8/6K1', ['Qg8#']),
    ('J4·7', '3k4/7Q/3K4/8/8/8/8/8', ['Qd7#']),
    ('J3·5', '6k1/6P1/5K2/8/8/8/7R/8', ['Rh8#']),
    ('J5·10', '7k/6p1/8/3B4/8/4R3/8/6K1', ['Rh3#']),
    ('J2·1', '8/8/R7/5bkp/8/6KP/8/8', ['h4#']),
    ('J2·2', '2q1rrk1/5p2/1pp1p3/2b1B1Np/4BP2/8/6PP/5R1K', ['Bh7#']),
    ('J2·4', '5nk1/5ppp/8/3N2N1/8/8/8/4K3', ['Ne7+', 'Kh8', 'Nxf7#']),
    ('J2·6', 'rnb2b1r/ppk2ppp/2p5/4q1B1/4n3/8/PPP2PPP/2KR1BNR', ['Bd8#']),
])
def test_card_diagram_mates(card, fen, sans):
    assert mates.classify(mated(fen, *sans)) == [card]


def test_legal_needs_the_queen_sacrifice():
    board = mated('r2qkbnr/ppp2ppp/2np4/4p2b/2B1P3/2N2N1P/PPPP1PP1/R1BQK2R w KQkq - 0 1',
                  'Nxe5', 'Bxd1', 'Bxf7+', 'Ke7', 'Nd5#')
    assert mates.classify(board, queen_sacrificed=True) == ['J1·1']
    assert mates.classify(board) == []


def test_mates_are_colour_and_wing_blind():
    board = chess.Board('5rk1/6p1/6P1/8/8/7Q/8/6K1 w - - 0 1').mirror().transform(chess.flip_horizontal)
    board.push_uci('a6a2')
    assert mates.classify(board) == ['J4·1']


@pytest.mark.parametrize('fen, sans', [
    ('5rk1/5pp1/8/8/8/3B3Q/8/6K1', ['Qh7#']),     # queen defended by a bishop, not a g6-pawn: only kiss
    ('6k1/5ppp/8/8/8/8/8/R5K1', ['Ra8#']),          # back-rank mate, rook not defended by a pawn
    ('6k1/5ppp/8/8/8/8/5PPP/3Q2K1', ['Qd8#']),      # queen mate from a distance
])
def test_mate_negatives(fen, sans):
    out = mates.classify(mated(fen, *sans))
    assert not set(out) - {'J4·7'}
    assert out == (['J4·7'] if fen.startswith('5rk1') else [])


def test_classify_line_requires_the_solver_to_mate():
    # Puzzle format: opponent's move first, then the solver's mate.
    assert mates.classify_line('5rk1/6p1/6P1/8/8/p6Q/8/5K2 b - - 0 1', ['a3a2', 'h3h7']) == ['J4·1']
    assert mates.classify_line('5rk1/6p1/6P1/8/8/p6Q/8/5K2 b - - 0 1', ['a3a2', 'h3h6']) == []


# --- tactics -----------------------------------------------------------------

@pytest.mark.parametrize('card, fen, sans', [
    ('E1·10', '5nk1/pb3pp1/1pp4p/8/3B2R1/qP3NPP/p4PK1/8', ['Rxg7+', 'Kh8', 'Rxf7+', 'Kg8', 'Rg7+', 'Kh8', 'Rxb7+']),
    ('E3·8', 'r1bq1rk1/pp1n1ppp/2n1p3/2ppP3/3P2Q1/2PB1N2/PP3PPP/R1B1K2R w KQ - 0 1',
     ['Bxh7+', 'Kxh7', 'Qh5+', 'Kg8', 'Ng5']),
    ('E2·8', '7k/1p1qn1p1/5p2/r7/4Q3/2P3P1/p1P2P1P/R3B1K1', ['Qh4+', 'Kg8', 'Qc4+', 'Nd5', 'Rxa2']),
    ('E2·6', '2r2rk1/5ppp/4q3/p1n2N2/Pp6/1P5P/5PP1/1RQ2RK1', ['Qg5', 'g6']),
    ('E1·5', '1r3k2/p1rqn1p1/Ppn1p2p/1B1pPp2/1P1P1P2/2R1QN2/2R3PP/6K1',
     ['Qc1', 'Kg8', 'Bxc6', 'Nxc6', 'Rxc6']),
    ('E1·2', '6k1/5ppp/8/8/8/3B4/2Q2PPP/6K1', ['Bxh7+']),
    ('E3·7', '6k1/1rr5/4p3/3N4/8/8/8/6K1', ['Nxc7', 'Rxc7']),
])
def test_tactic_signatures(card, fen, sans):
    assert card in line(fen, *sans)


@pytest.mark.parametrize('card, fen, sans', [
    # One discovered check is not a windmill.
    ('E1·10', '5nk1/pb3pp1/1pp4p/8/3B2R1/qP3NPP/p4PK1/8', ['Rxg7+', 'Kh8', 'Rxf7+']),
    # Bxh7+ without a knight coming to g5.
    ('E3·8', 'r1bq1rk1/pp1n1ppp/2n1p3/2ppP3/3P2Q1/2PB1N2/PP3PPP/R1B1K2R w KQ - 0 1', ['Bxh7+', 'Kxh7', 'Qh5+']),
    # A single-piece fork is not a double attack by two pieces.
    ('E2·6', 'q3r2k/8/8/1N6/8/8/8/6K1', ['Nc7']),
    # Not en prise: the knight is defended and only a queen hits it.
    ('E3·7', '6k1/1rr5/8/3N4/8/3R4/8/6K1', ['Nxc7', 'Rxc7']),
    # Queen in front, nothing behind it.
    ('E1·2', '6k1/5ppp/8/8/8/8/2Q2PPP/6K1', ['Qxh7+']),
])
def test_tactic_negatives(card, fen, sans):
    assert card not in line(fen, *sans)


def test_detect_normalizes_black_solver():
    # Mirror of the Greek gift: Black plays ...Bxh2+ and ...Ng4.
    white = chess.Board('r1bq1rk1/pp1n1ppp/2n1p3/2ppP3/3P2Q1/2PB1N2/PP3PPP/R1B1K2R w KQ - 0 1')
    black = white.mirror()
    pre = black.copy()
    pre.turn = chess.WHITE
    opening = chess.Move.from_uci('a2a3')
    assert opening in pre.legal_moves
    pre.push(opening)
    moves = [opening.uci()] + [m.uci() for m in _moves(pre.fen(), ['Bxh2+', 'Kxh2', 'Qh4+', 'Kg1', 'Ng4'])]
    pre.pop()
    assert 'E3·8' in tactics.detect(pre.fen(), moves)


# --- tablebase endgames ------------------------------------------------------

@pytest.mark.parametrize('card, fen, idea', [
    ('H1·3', '8/R7/8/8/4pk2/8/7r/4K3', 'a7a3'),
    ('H1·6', '2R5/8/8/4k3/8/7p/1K6/7r', 'c8c3'),
    ('I1·14', '2R5/8/8/3q4/4k3/8/3P4/3K4', 'c8c3'),
    ('A4·7', '5K2/7P/8/8/3q4/8/8/1k6', 'f8g8'),
    ('A4·9', '8/K1P5/2q5/8/3k4/8/8/8', 'a7b8'),
])
def test_defence_motifs_on_card_diagrams(card, fen, idea):
    board = chess.Board(f'{fen} w - - 0 1')
    assert endgames.motif(card, board)
    assert endgames.is_idea_move(card, board, chess.Move.from_uci(idea))


def test_trading_rooks_is_not_the_philidor_idea():
    board = chess.Board('8/8/8/8/3kpR2/5r2/8/5K2 w - - 0 1')
    assert not endgames.is_idea_move('H1·3', board, chess.Move.from_uci('f4f3'))


@pytest.mark.parametrize('card, fen', [
    ('H1·3', '8/R7/8/8/8/4p3/5k1r/4K3'),     # pawn already on White's 3rd rank
    ('H1·6', '2R5/8/8/4k3/8/7p/6K1/7r'),     # White's king next to the pawn
    ('I1·14', '2R5/8/8/3q4/4k3/8/3P4/7K'),   # king away from the pawn
    ('A4·7', '5K2/2P5/8/8/3q4/8/8/1k6'),     # bishop's pawn, not a rook's pawn
    ('A4·9', '5K2/7P/8/8/3q4/8/8/1k6'),
    ('J5·1', '8/8/8/8/4k3/4K3/RR6/8'),       # king helping: not the ladder
    ('J5·2', '4k3/8/8/8/8/8/1R6/K7'),        # already on the edge
])
def test_defence_and_mate_motif_negatives(card, fen):
    assert not endgames.motif(card, chess.Board(f'{fen} w - - 0 1'))


def _stub_wdl(losing_after: set[str]):
    """WDL stub: the root is a draw; after White's move, Black wins iff the move is listed."""
    def wdl(board):
        if not board.move_stack:
            return 0
        return 2 if board.peek().uci() in losing_after else 0
    return wdl


def test_defence_verdict_only_move_and_hold():
    board = chess.Board('5K2/7P/8/8/3q4/8/8/1k6 w - - 0 1')
    legal = {m.uci() for m in board.legal_moves}
    only = endgames.defence_verdict('A4·7', board, _stub_wdl(legal - {'f8g8'}))
    assert only['type'] == 'find_move' and only['answer'] == 'f8g8'
    hold = endgames.defence_verdict('A4·7', board, _stub_wdl(legal - {'f8g8', 'f8e8'}))
    assert hold['type'] == 'hold_draw' and hold['idea'] == ['f8e8', 'f8g8']
    # The only holding move is not the idea (a pawn move can't be): no item.
    assert endgames.defence_verdict('A4·7', board, _stub_wdl(legal - {'h7h8q'})) is None


# --- TWIC position detectors -------------------------------------------------

@pytest.mark.parametrize('card, fen', [
    ('C1·2', '5rk1/pq4pp/5p2/2p1p3/4P3/Q1N3B1/1PP3PP/K7'),
    ('C1·3', '6k1/1p4p1/p3pp1p/3n4/8/Q4PP1/1P2P1KP/2r5'),
    ('C1·4', '8/rp1p1kp1/4p2p/1R6/5P2/5NK1/7P/8'),
    ('C1·5', '7r/4p3/1kprp1p1/6P1/8/PKP2Q2/1P6/8'),
    ('C1·6', '8/p1q2k1p/1p1p2p1/4np2/1PPQ4/4R3/P5PP/6K1'),
    ('C1·7', '8/2q4k/p3p2p/4Np2/P7/1P1NB1P1/2P2K2/8'),
])
def test_imbalances_on_card_diagrams(card, fen):
    assert positions.imbalance(chess.Board(f'{fen} w - - 0 1'))[0] == card


def test_counting():
    board = chess.Board('3r2k1/p2rn1pp/1p3p2/2p5/2P3Q1/P1P5/1R3KPP/1R6 w - - 0 1')
    assert positions.point_lead(board) == 5 and positions.counting_card(board)
    assert not positions.counting_card(chess.Board())
    assert positions.imbalance(chess.Board()) is None


def test_passers_and_idea_moves():
    a43 = chess.Board('r2q1rk1/p4pbp/1p4p1/3P4/8/6BP/PQ3PP1/3RR1K1 w - - 0 1')
    assert positions.passer_card(a43) == 'A4·3'
    assert positions.is_idea_move('A4·3', a43, chess.Move.from_uci('d5d6'))
    assert not positions.is_idea_move('A4·3', a43, chess.Move.from_uci('g3f4'))
    a45 = chess.Board('r1r3k1/3q1pp1/6bp/p1P5/1p1P4/1P6/PB1QBPP1/2R2K2 w - - 0 1')
    assert positions.passer_card(a45) == 'A4·5'
    assert positions.is_idea_move('A4·5', a45, chess.Move.from_uci('d4d5'))
    assert positions.is_idea_move('A4·5', a45, chess.Move.from_uci('e2f3'))  # guards d5
    assert not positions.is_idea_move('A4·5', a45, chess.Move.from_uci('f2f4'))
    # A pawn with a neighbour is not isolated; a blocked pawn is not passed.
    assert positions.isolated_passers(chess.Board('6k1/8/8/2PP4/8/8/8/6K1 w - - 0 1'), chess.WHITE) == []
    assert not positions.passed(chess.Board('6k1/8/3p4/3P4/8/8/8/6K1 w - - 0 1'), chess.D5)


def test_trade_cards():
    # A5·4 card: after Rf3 Rxf3+ Kxf3 Black has the wrong bishop for the h-pawn.
    before = chess.Board('8/5kb1/5r2/8/7p/R7/5K2/8 w - - 0 1')
    mid = before.copy()
    mid.push_san('Rf3')
    after = mid.copy()
    after.push_san('Rxf3+')
    after.push_san('Kxf3')
    assert positions.wrong_bishop(after, chess.BLACK)
    # Same pawn with a light-squared bishop queens: not the wrong bishop.
    assert not positions.wrong_bishop(chess.Board('8/5k2/8/8/7p/5K2/4b3/8 w - - 0 1'), chess.BLACK)
    # A5·5: queens traded, pawn ending won.
    q = chess.Board('8/1q6/2k5/8/3P1K1Q/8/8/8 w - - 0 1')
    pawn_end = chess.Board('8/1K6/2k5/8/3P4/8/8/8 b - - 0 2')
    assert positions.trade_card(q, pawn_end, chess.QUEEN, 2, False) == 'A5·5'
    assert positions.trade_card(q, pawn_end, chess.QUEEN, 0, True) == 'A5·6'
    assert positions.trade_card(q, pawn_end, chess.QUEEN, 0, False) is None
    pawnless = chess.Board('8/8/3k4/4b3/5n2/8/7K/4Q3 b - - 0 1')
    assert positions.trade_card(q, pawnless, chess.ROOK, 2, False) == 'A5·1'
    assert set(positions.trade_candidates(chess.Board('8/8/3k4/3rb3/5n2/8/3R3K/4Q3 w - - 0 1'))) == {
        chess.Move.from_uci('d2d5'), chess.Move.from_uci('e1e5')}
    assert positions.trade_candidates(chess.Board('8/8/3k4/3rb3/5n2/8/3RP2K/4Q3 w - - 0 1')) == []  # 8 men


def test_fools_blunders():
    board = chess.Board('rnbqkbnr/pppp1ppp/8/4p3/8/5P2/PPPPP1PP/RNBQKBNR w KQkq - 0 2')
    assert [board.san(m) for m in positions.fools_blunders(board)] == ['g4']
    assert positions.fools_blunders(chess.Board()) == []
    # Scholar's-mate Qxf7# is not the Fool's pattern.
    assert positions.fools_blunders(chess.Board('rnbqkb1r/pppp1ppp/8/4p2Q/2B1n3/2N5/PPPP1PPP/R1B1K1NR b KQkq - 1 4')) == []


def test_twic_replay_and_scan():
    plies = replay('1. f3 e5 2. Nc3 {comment} Qh4+ 3. g3 $1 Qxg3+ 1-0')
    assert [b.fullmove_number for b, _ in plies][:3] == [1, 1, 2] and len(plies) == 6
    out = scan_game({'White': 'A', 'Black': 'B', 'Event': 'E', 'Date': '2020.01.01'},
                    '1. e4 f6 2. d4 Nc6 3. Nf3 e5 4. Nc3 a6 5. Bc4 b6 6. O-O *')
    assert out == [] or all(c['source']['year'] == '2020' for c in out)


# --- verify judges (no engine) -------------------------------------------------

def _info(board, uci, cp):
    return {'pv': [chess.Move.from_uci(uci)], 'score': chess.engine.PovScore(chess.engine.Cp(cp), board.turn)}


def test_judge_find_gap_rule():
    board = chess.Board('r1r3k1/3q1pp1/6bp/p1P5/1p1P4/1P6/PB1QBPP1/2R2K2 w - - 0 1')
    ok = verify.judge_find('A4·5', board, [_info(board, 'd4d5', 150), _info(board, 'f2f4', 50)])
    assert ok['type'] == 'find_move' and ok['answer'] == 'd4d5'
    close = verify.judge_find('A4·5', board, [_info(board, 'd4d5', 150), _info(board, 'f2f4', 100)])
    assert 'reason' in close
    other = verify.judge_find('A4·5', board, [_info(board, 'f2f4', 150), _info(board, 'd4d5', 0)])
    assert other['reason'] == 'best move is not the idea'


def test_judge_choose_buckets():
    assert verify.judge_choose_who(1.2)['answer'] == 0
    assert verify.judge_choose_who(-0.2)['answer'] == 1
    assert verify.judge_choose_who(-3)['answer'] == 2
    assert 'reason' in verify.judge_choose_who(0.6)
    board = chess.Board('3r2k1/p2rn1pp/1p3p2/2p5/2P3Q1/P1P5/1R3KPP/1R6 w - - 0 1')
    c = verify.judge_counting(board, 4.0, random.Random(1))
    assert c['options'][c['answer']] == '5' and len(c['options']) == 3
    assert 'reason' in verify.judge_counting(board, 0.2, random.Random(1))
