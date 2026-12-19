"""Position detectors for cards mined from TWIC master games.

  C1·1      counting: one side is 2-9 points up, otherwise plain material
  C1·2..7   the card's imbalance (imbalance())
  A4·3      the side to move has an isolated passed pawn on its 4th-6th rank
  A4·5      the side to move has two connected passed pawns
  A5·*      the side to move can start a piece trade (capture + recapture) into a <=5-man tablebase ending
            (trade_candidates(); the card is decided by the tablebase on vps3, trade_card())
  J1·3      opening position where two or more moves allow a Fool's-mate-type queen mate

is_idea_move() is the answer key for the find_move cards (A4·3, A4·5).
"""

import chess

from .common import VALUES, piece_count

W, B = chess.WHITE, chess.BLACK
MINORS = (chess.KNIGHT, chess.BISHOP)


def _count(board: chess.Board, color: chess.Color) -> dict[int, int]:
    return {pt: len(board.pieces(pt, color)) for pt in chess.PIECE_TYPES}


def imbalance(board: chess.Board) -> tuple[str, chess.Color] | None:
    """(card, side with the heavier single piece) for the C1·2-C1·7 imbalances."""
    w, b = _count(board, W), _count(board, B)
    for side, me, them in ((W, w, b), (B, b, w)):
        dq = me[chess.QUEEN] - them[chess.QUEEN]
        dr = me[chess.ROOK] - them[chess.ROOK]
        dm = sum(me[t] for t in MINORS) - sum(them[t] for t in MINORS)
        dp = me[chess.PAWN] - them[chess.PAWN]
        if dq == 0 and dr == 1 and dm == -2 and abs(dp) <= 1:
            return 'C1·2', side
        if dq == 1 and dr == -1 and dm == -1 and abs(dp) <= 1:
            return 'C1·3', side
        if dq == 0 and dr == 0 and dm == 1 and dp == -3:
            return 'C1·4', side
        if dq == 1 and dr == -2 and dm == 0 and abs(dp) <= 1:
            return 'C1·5', side
        if dq == 0 and dr == 1 and dm == -1 and dp in (-1, -2):
            return 'C1·6', side
        if dq == 1 and dr == 0 and dm == -3 and abs(dp) <= 1:
            return 'C1·7', side
    return None


def point_lead(board: chess.Board) -> int:
    """White's material lead in points (Black's lead is negative)."""
    return sum((VALUES[p.piece_type] if p.color == W else -VALUES[p.piece_type]) for p in board.piece_map().values())


def counting_card(board: chess.Board) -> bool:
    """C1·1: a clear lead (2-9 points), no imbalance card, at least one minor or major each."""
    lead = abs(point_lead(board))
    heavy = [len(board.pieces(pt, c)) for pt in (chess.KNIGHT, chess.BISHOP, chess.ROOK, chess.QUEEN) for c in (W, B)]
    return 2 <= lead <= 9 and imbalance(board) is None and sum(heavy) >= 4 and piece_count(board) <= 20


def passed(board: chess.Board, sq: int) -> bool:
    color = board.color_at(sq)
    file, rank = chess.square_file(sq), chess.square_rank(sq)
    for f in (file - 1, file, file + 1):
        if not 0 <= f <= 7:
            continue
        for e in board.pieces(chess.PAWN, not color):
            if chess.square_file(e) == f and (chess.square_rank(e) > rank if color == W else chess.square_rank(e) < rank):
                return False
    return True


def _rel_rank(sq: int, color: chess.Color) -> int:
    r = chess.square_rank(sq)
    return r if color == W else 7 - r


def isolated_passers(board: chess.Board, color: chess.Color) -> list[int]:
    own = board.pieces(chess.PAWN, color)
    out = []
    for sq in own:
        f = chess.square_file(sq)
        if 3 <= _rel_rank(sq, color) <= 5 and passed(board, sq) \
                and not any(abs(chess.square_file(o) - f) == 1 for o in own):
            out.append(sq)
    return out


def connected_passers(board: chess.Board, color: chess.Color) -> list[int]:
    ps = [sq for sq in board.pieces(chess.PAWN, color) if passed(board, sq) and _rel_rank(sq, color) >= 3]
    return sorted({a for a in ps for b in ps if abs(chess.square_file(a) - chess.square_file(b)) == 1
                   and abs(chess.square_rank(a) - chess.square_rank(b)) <= 1})


def _has_pieces(board: chess.Board) -> bool:
    return all(board.pieces(chess.ROOK, c) or board.pieces(chess.QUEEN, c) for c in (W, B))


def passer_card(board: chess.Board) -> str | None:
    if not _has_pieces(board) or board.is_check():
        return None
    if connected_passers(board, board.turn):
        return 'A4·5'
    if isolated_passers(board, board.turn):
        return 'A4·3'
    return None


def is_idea_move(card: str, board: chess.Board, move: chess.Move) -> bool:
    """A4·3 / A4·5: push the passer, put a rook/queen behind it, or guard the square in front of it."""
    us = board.turn
    pawns = isolated_passers(board, us) if card == 'A4·3' else connected_passers(board, us)
    step = 8 if us == W else -8
    piece = board.piece_type_at(move.from_square)
    for sq in pawns:
        if move.from_square == sq:
            return True
        front = sq + step
        behind = chess.between(sq, chess.square(chess.square_file(sq), 0 if us == W else 7)) | chess.BB_SQUARES[
            chess.square(chess.square_file(sq), 0 if us == W else 7)]
        if piece in (chess.ROOK, chess.QUEEN) and chess.BB_SQUARES[move.to_square] & behind \
                and chess.square_file(move.from_square) != chess.square_file(sq):
            return True
        if 0 <= front < 64 and front not in board.attacks(move.from_square):
            after = board.copy(stack=False)
            after.push(move)
            if front in after.attacks(move.to_square):
                return True
    return False


def trade_candidates(board: chess.Board) -> list[chess.Move]:
    """Captures of a piece (not a pawn) in a <= 7-man position: with the recapture, <= 5 men remain."""
    if piece_count(board) > 7:
        return []
    return [m for m in board.legal_moves
            if board.is_capture(m) and board.piece_type_at(m.to_square) not in (None, chess.PAWN)]


def trade_card(before: chess.Board, after: chess.Board, captured: int, result: int, worse: bool) -> str | None:
    """Card for a trade (before -> after = capture + recapture), `result` the tablebase WDL
    for the trading side after it (2 win, 0 draw), `worse` whether that side stood worse."""
    me = before.turn
    pawns = after.pieces(chess.PAWN, W) | after.pieces(chess.PAWN, B)
    only_pawns = all(after.pieces(pt, c) == chess.SquareSet() for pt in (chess.KNIGHT, chess.BISHOP, chess.ROOK,
                                                                         chess.QUEEN) for c in (W, B))
    if captured == chess.QUEEN and only_pawns and pawns:
        if result == 2:
            return 'A5·5'
        if result == 0 and worse:
            return 'A5·6'
    if not pawns:
        if result == 2:
            return 'A5·1'
        if result == 0 and worse:
            return 'A5·2'
    if captured == chess.ROOK and pawns:
        if result == 2 and after.pieces(chess.PAWN, me):
            return 'A5·3'
        if result == 0 and worse and wrong_bishop(after, not me):
            return 'A5·4'
    return None


def wrong_bishop(board: chess.Board, color: chess.Color) -> bool:
    """`color` has bishop + rook's pawn(s) on one file only, and the bishop can't cover the queening square."""
    if any(board.pieces(pt, color) for pt in (chess.KNIGHT, chess.ROOK, chess.QUEEN)) or len(board.pieces(chess.BISHOP, color)) != 1:
        return False
    files = {chess.square_file(p) for p in board.pieces(chess.PAWN, color)}
    if len(files) != 1 or files - {0, 7}:
        return False
    corner = chess.square(files.pop(), 7 if color == W else 0)
    bishop = next(iter(board.pieces(chess.BISHOP, color)))
    return bool(chess.BB_LIGHT_SQUARES & chess.BB_SQUARES[corner]) != bool(chess.BB_LIGHT_SQUARES & chess.BB_SQUARES[bishop])


FOOLS_SQUARES = {chess.E1: chess.SquareSet([chess.H4, chess.A5]), chess.E8: chess.SquareSet([chess.H5, chess.A4])}


def fools_blunders(board: chess.Board) -> list[chess.Move]:
    """Pawn moves after which the opponent mates at once with the queen from the far end of a
    diagonal to the king on its home square: Qh4#/Qh5#, or Qa5#/Qa4# on the queen side."""
    out = []
    queens = board.pieces_mask(chess.QUEEN, not board.turn)
    king = board.king(board.turn)
    if not queens or king not in FOOLS_SQUARES:
        return out
    for move in board.generate_legal_moves(from_mask=board.pieces_mask(chess.PAWN, board.turn)):
        board.push(move)
        for reply in board.generate_legal_moves(from_mask=queens, to_mask=int(FOOLS_SQUARES[king])):
            board.push(reply)
            mate = board.is_checkmate()
            board.pop()
            if mate:
                out.append(move)
                break
        board.pop()
    return out
