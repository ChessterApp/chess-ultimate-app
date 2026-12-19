"""Named-mate classifiers: which card's pattern a final mate position shows.

classify(board) takes a checkmate position (any colour mated) and returns the
card ids whose pattern it matches, most specific first. Each pattern is defined
from the card's own diagram, on the normalized board: White mated Black and
Black's king stands on files e-h.

  J2·1 pawn mate      a pawn gives the (only) check
  J4·7 kiss of death  the queen checks from a square next to the king, defended
  J4·1 Damiano        kiss on h7 vs Kg8, the queen defended by a g6-pawn
  J4·2 Lolli          kiss on g7 vs Kg8/Kh8, the queen defended by an f6-pawn
  J4·6 Max Lange      kiss on g8 vs Kh7, the queen defended by a bishop
  J3·5 Anderssen      a rook mates next to the king on the back rank, defended by a 7th-rank pawn
  J5·10 Greco         Kh8 with its own g7-pawn, a rook/queen mates down the h-file, a bishop covers g8
  J2·2 Blackburne     a bishop mates a back-rank king; two bishops and a knight do the work, no Q/R
  J2·4 double knight  a knight mates; two knights do the work, no Q/R/B
  J2·6 Réti           a bishop mates, a rook guards it, the king's own pieces fill 2+ flight squares, no Q
  J1·1 Légal          a knight mates the uncastled king (d-f file, 7th/8th rank) with a bishop and the
                      other knight helping, after the queen was given up
"""

import chess

from .common import normalize

W, B = chess.WHITE, chess.BLACK
S = chess.parse_square


def _defended_by(board: chess.Board, sq: int, piece_type: int) -> bool:
    return any(board.piece_type_at(a) == piece_type for a in board.attackers(W, sq))


def _flight(board: chess.Board) -> chess.SquareSet:
    return chess.SquareSet(chess.BB_KING_ATTACKS[board.king(B)])


def _participants(board: chess.Board) -> dict[int, int]:
    """White piece type -> how many of them attack the king, a flight square or a checker."""
    king = board.king(B)
    zone = _flight(board) | chess.SquareSet.from_square(king)
    checkers = board.checkers()
    out: dict[int, int] = {}
    for sq, piece in board.piece_map().items():
        if piece.color != W or piece.piece_type == chess.KING:
            continue
        att = board.attacks(sq)
        if att & zone or any(c != sq and c in att for c in checkers):
            out[piece.piece_type] = out.get(piece.piece_type, 0) + 1
    return out


def _kiss(board: chess.Board, checker: int) -> bool:
    return (board.piece_type_at(checker) == chess.QUEEN
            and chess.square_distance(checker, board.king(B)) == 1
            and bool(board.attackers(W, checker)))


def classify(board: chess.Board, queen_sacrificed: bool = False) -> list[str]:
    if not board.is_checkmate():
        return []
    b = normalize(board, not board.turn, king_side_of=board.turn)
    king = b.king(B)
    checkers = list(b.checkers())
    single = checkers[0] if len(checkers) == 1 else None
    kind = b.piece_type_at(single) if single is not None else None
    part = _participants(b)
    out = []

    if kind == chess.PAWN:
        out.append('J2·1')
    if single is not None and _kiss(b, single):
        if king == S('g8') and single == S('h7') and b.piece_at(S('g6')) == chess.Piece(chess.PAWN, W):
            out.append('J4·1')
        if king in (S('g8'), S('h8')) and single == S('g7') and b.piece_at(S('f6')) == chess.Piece(chess.PAWN, W):
            out.append('J4·2')
        if king == S('h7') and single == S('g8') and _defended_by(b, single, chess.BISHOP):
            out.append('J4·6')
    if (kind == chess.ROOK and chess.square_rank(king) == 7 and chess.square_rank(single) == 7
            and chess.square_distance(single, king) == 1 and _defended_by(b, single, chess.PAWN)):
        out.append('J3·5')
    if (king == S('h8') and kind in (chess.ROOK, chess.QUEEN) and chess.square_file(single) == 7
            and b.piece_at(S('g7')) == chess.Piece(chess.PAWN, B)
            and any(b.piece_type_at(a) == chess.BISHOP for a in b.attackers(W, S('g8')))):
        out.append('J5·10')
    no_heavy = not part.get(chess.QUEEN) and not part.get(chess.ROOK)
    if (kind == chess.BISHOP and chess.square_rank(king) == 7 and no_heavy
            and part.get(chess.BISHOP, 0) >= 2 and part.get(chess.KNIGHT, 0) >= 1):
        out.append('J2·2')
    if (chess.KNIGHT in [b.piece_type_at(c) for c in checkers] and no_heavy and not part.get(chess.BISHOP)
            and part.get(chess.KNIGHT, 0) >= 2):
        out.append('J2·4')
    if kind == chess.BISHOP and not part.get(chess.QUEEN) and _defended_by(b, single, chess.ROOK):
        own = sum(1 for sq in _flight(b) if b.color_at(sq) == B)
        rook_covers = any(b.piece_type_at(r) == chess.ROOK and b.attacks(r) & _flight(b)
                          for r in b.pieces(chess.ROOK, W))
        if own >= 2 and rook_covers:
            out.append('J2·6')
    if (queen_sacrificed and kind == chess.KNIGHT and no_heavy and part.get(chess.BISHOP, 0) >= 1
            and part.get(chess.KNIGHT, 0) >= 2 and chess.square_file(king) in (4, 5) and chess.square_rank(king) >= 6):
        out.append('J1·1')
    named = {'J4·1', 'J4·2', 'J4·6'}
    if single is not None and _kiss(b, single) and not named & set(out):
        out.append('J4·7')
    return out


def classify_line(fen: str, moves: list[str]) -> list[str]:
    """Card ids for a Lichess puzzle (fen before the opponent's first move, UCI moves)."""
    board = chess.Board(fen)
    board.push_uci(moves[0])
    return classify_solution(board.fen(), moves[1:])


def classify_solution(fen: str, solution: list[str]) -> list[str]:
    """Card ids for a solution line from the solving position; it must end in the solver's mate."""
    board = chess.Board(fen)
    solver = board.turn
    queen_sacrificed = False
    for uci in solution:
        move = chess.Move.from_uci(uci)
        if board.turn != solver and board.piece_at(move.to_square) == chess.Piece(chess.QUEEN, solver):
            queen_sacrificed = True
        board.push(move)
    if not board.is_checkmate() or board.turn == solver:
        return []
    return classify(board, queen_sacrificed)
