"""Positional-idea detectors for the pattern-card exercise pilot.

Each card has two detectors:
  * a tap answer: the one square (or file) on the board that shows the idea,
    or None when the position has zero or several (ambiguous → discard);
  * an idea-move set: the legal moves for the side to move that play the idea.

Used by mine_positional_exercises.py (candidates) and
verify_positional_exercises.py (Stockfish split into idea / non-idea moves).
Pure python-chess, no I/O.
"""

import chess

OUTPOST = 'B3·2'
OPEN_FILE = 'B4·3'
ISOLATED_PAWN = 'A3·4'
CARDS = (OUTPOST, OPEN_FILE, ISOLATED_PAWN)

# Outposts sit on the owner's 5th/6th rank, off the rim.
OUTPOST_RANKS = {chess.WHITE: (4, 5), chess.BLACK: (3, 2)}  # 0-based rank indexes
OUTPOST_FILES = range(1, 7)  # b..g
# Isolated-pawn taps ask for a central pawn: rim pawns are isolated too, but
# not the classic weakness the card teaches.
ISOLATED_TAP_FILES = range(2, 6)  # c..f


def _pawn_files(board: chess.Board, color: chess.Color) -> set[int]:
    return {chess.square_file(sq) for sq in board.pieces(chess.PAWN, color)}


def outposts(board: chess.Board, color: chess.Color) -> set[int]:
    """Squares that are outposts for `color`: on its 5th/6th rank, defended by
    its own pawn, never attackable by an enemy pawn, not held by an enemy piece,
    and `color` still has a knight to use them."""
    if not board.pieces(chess.KNIGHT, color):
        return set()
    enemy_pawns = board.pieces(chess.PAWN, not color)
    out = set()
    for rank in OUTPOST_RANKS[color]:
        for file in OUTPOST_FILES:
            sq = chess.square(file, rank)
            occupant = board.piece_at(sq)
            if occupant and (occupant.color != color or occupant.piece_type == chess.PAWN):
                continue
            if not any(
                p.piece_type == chess.PAWN and p.color == color
                for p in (board.piece_at(a) for a in board.attackers(color, sq))
            ):
                continue
            # An enemy pawn on a neighbouring file still "behind" the square
            # (from its own side) can arrive next to it and attack.
            if any(
                abs(chess.square_file(p) - file) == 1
                and (chess.square_rank(p) > rank if color == chess.WHITE else chess.square_rank(p) < rank)
                for p in enemy_pawns
            ):
                continue
            out.add(sq)
    return out


def open_files(board: chess.Board) -> set[int]:
    """Files with no pawn of either colour."""
    return set(range(8)) - _pawn_files(board, chess.WHITE) - _pawn_files(board, chess.BLACK)


def isolated_pawns(board: chess.Board, color: chess.Color) -> set[int]:
    files = _pawn_files(board, color)
    return {
        sq for sq in board.pieces(chess.PAWN, color)
        if not {chess.square_file(sq) - 1, chess.square_file(sq) + 1} & files
    }


def _single(found: set):
    return next(iter(found)) if len(found) == 1 else None


def tap_answer(card: str, board: chess.Board) -> str | None:
    """The unique answer to "Tap the …" for this card, or None if not unique.
    Outpost / isolated pawn → a square name; open file → a file letter."""
    if card == OUTPOST:
        sq = _single(outposts(board, chess.WHITE) | outposts(board, chess.BLACK))
        return chess.square_name(sq) if sq is not None else None
    if card == OPEN_FILE:
        if not (board.pieces(chess.ROOK, chess.WHITE) or board.pieces(chess.ROOK, chess.BLACK)):
            return None
        f = _single(open_files(board))
        return chess.FILE_NAMES[f] if f is not None else None
    if card == ISOLATED_PAWN:
        # Unique among all isolated pawns (any file), and then it must be central.
        sq = _single(isolated_pawns(board, chess.WHITE) | isolated_pawns(board, chess.BLACK))
        return chess.square_name(sq) if sq is not None and chess.square_file(sq) in ISOLATED_TAP_FILES else None
    raise ValueError(card)


def _blockade_square(pawn: int, color: chess.Color) -> int | None:
    rank = chess.square_rank(pawn) + (1 if color == chess.WHITE else -1)
    return chess.square(chess.square_file(pawn), rank) if 0 <= rank <= 7 else None


def is_idea_move(card: str, board: chess.Board, move: chess.Move) -> bool:
    """Does `move` (legal in `board`) play the card's idea for the side to move?"""
    us = board.turn
    piece = board.piece_at(move.from_square)
    if piece is None:
        return False
    capture = board.is_capture(move)
    if card == OUTPOST:
        return (not capture and piece.piece_type in (chess.KNIGHT, chess.BISHOP)
                and move.to_square in outposts(board, us))
    if card == OPEN_FILE:
        to_file = chess.square_file(move.to_square)
        return (not capture and piece.piece_type == chess.ROOK
                and chess.square_file(move.from_square) != to_file and to_file in open_files(board))
    if card == ISOLATED_PAWN:
        targets = isolated_pawns(board, not us)
        if not targets:
            return False
        if capture:
            return move.to_square in targets
        if move.to_square in {_blockade_square(p, not us) for p in targets}:
            return True
        before = {p for p in targets if move.from_square in board.attackers(us, p)}
        after = board.copy(stack=False)
        after.push(move)
        return any(move.to_square in after.attackers(us, p) for p in targets - before)
    raise ValueError(card)


def idea_moves(card: str, board: chess.Board) -> list[chess.Move]:
    return [m for m in board.legal_moves if is_idea_move(card, board, m)]
