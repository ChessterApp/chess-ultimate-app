"""Tablebase-generated endgame exercises: "mate the bot" and "hold the draw".

Positions are random legal placements inside each card's motif (motif() says
whether a board shows it), judged by Syzygy 3-4-5:

  mate_the_bot  G1·3 (K+B+N v K), J5·1 (K+R+R v K, ladder), J5·2 (K+R v K, box).
      The attacker (White) to move and wins; DTZ (= plies to mate here: the bare
      king can capture nothing without drawing) inside the card's band.
      Pass: mate within `mate_in` + `slack` moves against tablebase defence.
  hold_draw / find_move  H1·3 Philidor, H1·6 Vančura, I1·14 fortress (K+R+P v K+Q),
      A4·7 / A4·9 (K+P on the 7th v K+Q). White defends and draws with White to move.
      find_move when exactly one legal move keeps the draw and it is the card's idea
      move; otherwise hold_draw when at least a third of White's moves lose and an idea
      move keeps the draw. Pass: still a tablebase draw after `moves` White moves.

Usage (on vps3, /root/syzygy holds the 3-4-5 tables):
    python -m cards42.endgames OUT.jsonl [--per-card 3000] [--tb /root/syzygy]
"""

import argparse
import json
import random

import chess
import chess.syzygy

W, B = chess.WHITE, chess.BLACK
S = chess.parse_square

MATE_CARDS = {
    # card: (white pieces, band of mate-in moves, slack)
    'G1·3': ('BN', (10, 30), 6),
    'J5·1': ('RR', (3, 6), 2),
    'J5·2': ('R', (6, 16), 4),
}
HOLD_MOVES = 10


def _rank(sq: int) -> int:
    return chess.square_rank(sq)


def _file(sq: int) -> int:
    return chess.square_file(sq)


def motif(card: str, board: chess.Board) -> bool:
    """The card's setup (White = the side that mates / defends)."""
    def pieces(color):
        return sorted(p.symbol().upper() for p in board.piece_map().values() if p.color == color)

    wk, bk = board.king(W), board.king(B)
    if card == 'G1·3':
        return pieces(W) == ['B', 'K', 'N'] and pieces(B) == ['K']
    if card == 'J5·1':
        # Ladder: two rooks do it alone, the white king is out of play.
        return (pieces(W) == ['K', 'R', 'R'] and pieces(B) == ['K'] and chess.square_distance(wk, bk) >= 4
                and min(_file(bk), 7 - _file(bk), _rank(bk), 7 - _rank(bk)) >= 2)
    if card == 'J5·2':
        return pieces(W) == ['K', 'R'] and pieces(B) == ['K'] and min(_file(bk), 7 - _file(bk), _rank(bk), 7 - _rank(bk)) >= 2
    if card in ('H1·3', 'H1·6'):
        if pieces(W) != ['K', 'R'] or pieces(B) != ['K', 'P', 'R']:
            return False
        pawn = next(iter(board.pieces(chess.PAWN, B)))
        if card == 'H1·3':
            # Philidor: pawn and Black's king not yet on White's 3rd rank, White's king in front of the pawn.
            return (_file(pawn) not in (0, 7) and _rank(pawn) in (3, 4) and _rank(wk) <= 1
                    and abs(_file(wk) - _file(pawn)) <= 1 and abs(_file(bk) - _file(pawn)) <= 1
                    and _rank(bk) in (_rank(pawn), _rank(pawn) - 1) and _rank(bk) >= 3
                    and not any(_rank(r) == 2 for r in board.pieces(chess.ROOK, W)))
        # Vančura: rook's pawn, Black's rook in front of it, Black's king near, White's far on the other wing.
        rook = next(iter(board.pieces(chess.ROOK, B)))
        return (_file(pawn) in (0, 7) and _rank(pawn) in (2, 3) and _file(rook) == _file(pawn)
                and _rank(rook) < _rank(pawn) and abs(_file(wk) - _file(pawn)) >= 5
                and chess.square_distance(bk, pawn) <= 4
                and not any(_rank(r) == _rank(pawn) for r in board.pieces(chess.ROOK, W)))
    if card == 'I1·14':
        if pieces(W) != ['K', 'P', 'R'] or pieces(B) != ['K', 'Q']:
            return False
        pawn = next(iter(board.pieces(chess.PAWN, W)))
        return _rank(pawn) == 1 and 0 < _file(pawn) < 7 and chess.square_distance(wk, pawn) == 1
    if card in ('A4·7', 'A4·9'):
        if pieces(W) != ['K', 'P'] or pieces(B) != ['K', 'Q']:
            return False
        pawn = next(iter(board.pieces(chess.PAWN, W)))
        files = (0, 7) if card == 'A4·7' else (2, 5)
        return _rank(pawn) == 6 and _file(pawn) in files and chess.square_distance(wk, pawn) <= 2
    raise KeyError(card)


def is_idea_move(card: str, board: chess.Board, move: chess.Move) -> bool:
    """The defending move each card teaches (White to move); never a capture (a trade is another idea)."""
    piece = board.piece_type_at(move.from_square)
    if board.is_capture(move):
        return False
    if card == 'H1·3':
        return piece == chess.ROOK and _rank(move.to_square) == 2
    if card == 'H1·6':
        pawn = next(iter(board.pieces(chess.PAWN, B)))
        return (piece == chess.ROOK and _rank(move.to_square) == _rank(pawn)
                and not chess.between(move.to_square, pawn) & board.occupied)
    if card == 'I1·14':
        pawn = next(iter(board.pieces(chess.PAWN, W)))
        return piece == chess.ROOK and move.to_square in chess.SquareSet(chess.BB_PAWN_ATTACKS[W][pawn])
    if card in ('A4·7', 'A4·9'):
        return piece == chess.KING
    raise KeyError(card)


def defence_verdict(card: str, board: chess.Board, wdl) -> dict | None:
    """find_move / hold_draw item for a White-to-move motif position, or None.
    `wdl(board)` is the tablebase WDL for the side to move."""
    if wdl(board) != 0:
        return None
    moves = list(board.legal_moves)
    holding = []
    for move in moves:
        board.push(move)
        result = 0 if board.is_stalemate() or board.is_insufficient_material() else -wdl(board)
        board.pop()
        if result >= 0:
            holding.append(move)
    ideas = [m for m in holding if is_idea_move(card, board, m)]
    if not ideas:
        return None
    if len(holding) == 1:
        return {'type': 'find_move', 'answer': holding[0].uci(), 'pass': 'the only move that keeps the draw',
                'tb': {'holding': 1, 'legal': len(moves)}}
    if (len(moves) - len(holding)) * 3 >= len(moves):
        return {'type': 'hold_draw', 'moves': HOLD_MOVES, 'idea': sorted(m.uci() for m in ideas),
                'pass': f'still a tablebase draw after {HOLD_MOVES} White moves vs tablebase attack',
                'tb': {'holding': len(holding), 'legal': len(moves)}}
    return None


def random_board(rng: random.Random, white: str, black: str, regions: dict | None = None) -> chess.Board | None:
    """Random placement; `regions` maps 'wP'/'bK'/... to candidate squares."""
    regions = regions or {}
    board = chess.Board(None)
    used = set()
    for color, letters in ((W, 'K' + white), (B, 'K' + black)):
        for letter in letters:
            key = ('w' if color == W else 'b') + letter
            squares = regions.get(key) or (range(8, 56) if letter == 'P' else range(64))
            free = [s for s in squares if s not in used]
            if not free:
                return None
            sq = rng.choice(free)
            used.add(sq)
            board.set_piece_at(sq, chess.Piece(chess.Piece.from_symbol(letter).piece_type, color))
    board.turn = W
    if not board.is_valid() or board.is_game_over():
        return None
    return board


def regions_for(card: str, rng: random.Random) -> tuple[str, str, dict]:
    sq = chess.square
    if card in MATE_CARDS:
        return MATE_CARDS[card][0], '', {}
    if card == 'H1·3':
        f = rng.randint(1, 6)
        r = rng.choice((3, 4))
        return 'R', 'RP', {'bP': [sq(f, r)], 'wK': [sq(x, y) for x in range(f - 1, f + 2) for y in (0, 1)],
                           'bK': [sq(x, y) for x in range(f - 1, f + 2) for y in (r - 1, r) if y >= 3]}
    if card == 'H1·6':
        f = rng.choice((0, 7))
        r = rng.choice((2, 3))
        wk_files = range(3) if f == 7 else range(5, 8)
        return 'R', 'RP', {'bP': [sq(f, r)], 'bR': [sq(f, y) for y in range(r)],
                           'wK': [sq(x, y) for x in wk_files for y in range(8)]}
    if card == 'I1·14':
        f = rng.randint(1, 6)
        return 'RP', 'Q', {'wP': [sq(f, 1)], 'wK': [s for s in chess.SquareSet(chess.BB_KING_ATTACKS[sq(f, 1)])]}
    if card in ('A4·7', 'A4·9'):
        f = rng.choice((0, 7) if card == 'A4·7' else (2, 5))
        p = sq(f, 6)
        return 'P', 'Q', {'wP': [p], 'wK': [s for s in range(64) if chess.square_distance(s, p) <= 2]}
    raise KeyError(card)


def mate_item(card: str, board: chess.Board, tb: chess.syzygy.Tablebase) -> dict | None:
    if not motif(card, board) or tb.probe_wdl(board) != 2:
        return None
    plies = tb.probe_dtz(board)
    mate_in = (plies + 1) // 2
    lo, hi = MATE_CARDS[card][1]
    if not lo <= mate_in <= hi:
        return None
    slack = MATE_CARDS[card][2]
    return {'type': 'mate_the_bot', 'mate_in': mate_in, 'slack': slack,
            'pass': f'checkmate within {mate_in + slack} moves vs tablebase defence',
            'tb': {'wdl': 2, 'dtz': plies}}


def generate(card: str, tb: chess.syzygy.Tablebase, want: int, rng: random.Random, tries: int = 400000) -> list[dict]:
    out, seen = [], set()
    for _ in range(tries):
        if len(out) >= want:
            break
        white, black, regions = regions_for(card, rng)
        board = random_board(rng, white, black, regions)
        if board is None or board.board_fen() in seen:
            continue
        seen.add(board.board_fen())
        if card in MATE_CARDS:
            item = mate_item(card, board, tb)
        else:
            item = defence_verdict(card, board, tb.probe_wdl) if motif(card, board) else None
        if item:
            out.append({'card': card, 'fen': board.fen(), 'source': 'syzygy-generated', **item})
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('out')
    ap.add_argument('--per-card', type=int, default=3000)
    ap.add_argument('--tb', default='/root/syzygy')
    ap.add_argument('--cards', default=','.join([*MATE_CARDS, 'H1·3', 'H1·6', 'I1·14', 'A4·7', 'A4·9']))
    args = ap.parse_args()
    rng = random.Random(20261219)
    with chess.syzygy.open_tablebase(args.tb) as tb, open(args.out, 'w') as f:
        for card in args.cards.split(','):
            items = generate(card, tb, args.per_card, rng)
            f.writelines(json.dumps(item, ensure_ascii=False) + '\n' for item in items)
            f.flush()
            print(f'{card}: {len(items)}', flush=True)


if __name__ == '__main__':
    main()
