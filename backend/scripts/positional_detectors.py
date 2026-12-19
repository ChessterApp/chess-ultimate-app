"""Positional-idea detectors for the pattern-card exercise pilot.

Each card has two detectors:
  * a tap answer: the one square (or file) on the board that shows the idea,
    or None when the position has zero or several (ambiguous → discard);
  * an idea-move set: the legal moves for the side to move that play the idea.

Cards with no clean single-square answer (space, development, plans…)
have no tap detector: they are served as move-only exercise sets.

Used by mine_positional_exercises.py (candidates) and
verify_positional_exercises.py (Stockfish split into idea / non-idea moves).
Pure python-chess, no I/O.
"""

from dataclasses import dataclass
from typing import Callable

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
    if card in DETECTORS:
        tap = DETECTORS[card].tap
        return tap(board) if tap else None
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
    if card in DETECTORS:
        return DETECTORS[card].idea(board, move)
    raise ValueError(card)


def idea_moves(card: str, board: chess.Board) -> list[chess.Move]:
    return [m for m in board.legal_moves if is_idea_move(card, board, m)]


# --- the other positional cards ----------------------------------------------
# One Detector per card: `tap` (None → move-only card), `idea`, and the mining
# window: `endgame` cards may use positions past move 40, `max_material` is the
# allowed material difference in pawns (1 unless the card is about an imbalance).

@dataclass(frozen=True)
class Detector:
    idea: Callable[[chess.Board, chess.Move], bool]
    tap: Callable[[chess.Board], str | None] | None = None
    endgame: bool = False
    max_material: int = 1


DETECTORS: dict[str, Detector] = {}

QUEENSIDE = range(0, 4)  # a..d
KINGSIDE = range(4, 8)   # e..h


def rel_rank(sq: int, color: chess.Color) -> int:
    """0-based rank seen from `color`'s side (its own back rank is 0)."""
    return chess.square_rank(sq) if color == chess.WHITE else 7 - chess.square_rank(sq)


def _forward(sq: int, color: chess.Color, n: int = 1) -> int | None:
    rank = chess.square_rank(sq) + (n if color == chess.WHITE else -n)
    return chess.square(chess.square_file(sq), rank) if 0 <= rank <= 7 else None


def _name(sq: int | None) -> str | None:
    return chess.square_name(sq) if sq is not None else None


def _both(fn) -> set[int]:
    return fn(chess.WHITE) | fn(chess.BLACK)


def _after(board: chess.Board, move: chess.Move) -> chess.Board:
    after = board.copy(stack=False)
    after.push(move)
    return after


def newly_attacks(board: chess.Board, move: chess.Move, targets) -> bool:
    """After `move`, the moved piece attacks a target square it did not attack before."""
    us = board.turn
    after = _after(board, move)
    return any(move.to_square in after.attackers(us, t) and move.from_square not in board.attackers(us, t)
               for t in targets)


def hits(board: chess.Board, move: chess.Move, targets) -> bool:
    """Captures a target, or newly attacks one."""
    targets = set(targets)
    return bool(targets) and (move.to_square in targets if board.is_capture(move) else newly_attacks(board, move, targets))


def quiet(board: chess.Board, move: chess.Move) -> bool:
    return not board.is_capture(move)


def pawn_push(board: chess.Board, move: chess.Move) -> bool:
    return board.piece_type_at(move.from_square) == chess.PAWN and not board.is_capture(move)


def pawn_can_attack(board: chess.Board, sq: int, by: chess.Color) -> bool:
    """Can a pawn of `by` attack `sq` now or later (a pawn on a neighbouring file still behind it)?"""
    return any(abs(chess.square_file(p) - chess.square_file(sq)) == 1 and rel_rank(p, by) < rel_rank(sq, by)
               for p in board.pieces(chess.PAWN, by))


def pawn_attacked(board: chess.Board, sq: int, by: chess.Color) -> bool:
    return any(board.piece_type_at(a) == chess.PAWN for a in board.attackers(by, sq))


def is_passed(board: chess.Board, pawn: int, color: chess.Color) -> bool:
    f = chess.square_file(pawn)
    return not any(abs(chess.square_file(e) - f) <= 1 and rel_rank(e, color) > rel_rank(pawn, color)
                   for e in board.pieces(chess.PAWN, not color))


def passed_pawns(board: chess.Board, color: chess.Color) -> set[int]:
    return {p for p in board.pieces(chess.PAWN, color) if is_passed(board, p, color)}


def pawn_count(board: chess.Board, color: chess.Color, files) -> int:
    return sum(1 for p in board.pieces(chess.PAWN, color) if chess.square_file(p) in files)


def islands(board: chess.Board, color: chess.Color) -> list[list[int]]:
    groups: list[list[int]] = []
    for f in sorted(_pawn_files(board, color)):
        if groups and groups[-1][-1] == f - 1:
            groups[-1].append(f)
        else:
            groups.append([f])
    return groups


def doubled_files(board: chess.Board, color: chess.Color) -> set[int]:
    return {f for f in range(8) if sum(1 for p in board.pieces(chess.PAWN, color) if chess.square_file(p) == f) >= 2}


def _isolated_file(board: chess.Board, color: chess.Color, f: int) -> bool:
    return not {f - 1, f + 1} & _pawn_files(board, color)


def trapped(after: chess.Board, sq: int) -> bool:
    """The piece on `sq` (side to move in `after`) is attacked and every move of it lands on an attacked square."""
    them = not after.turn
    if not after.is_attacked_by(them, sq):
        return False
    for m in after.legal_moves:
        if m.from_square == sq:
            nxt = after.copy(stack=False)
            nxt.push(m)
            if not nxt.is_attacked_by(them, m.to_square):
                return False
    return True


def _register(card: str, idea, tap=None, **kw) -> str:
    DETECTORS[card] = Detector(idea=idea, tap=tap, **kw)
    return card


# A2·1 Pawn Islands — textbook: the side split into three or more islands, one
# of them a lone pawn (like a5 in the card).

def lone_pawns(board: chess.Board, color: chess.Color) -> set[int]:
    """Pawns that make up a whole island on their own."""
    singles = {g[0] for g in islands(board, color) if len(g) == 1}
    return {p for p in board.pieces(chess.PAWN, color)
            if chess.square_file(p) in singles and chess.square_file(p) not in doubled_files(board, color)}


def _more_islands(board: chess.Board, color: chess.Color) -> bool:
    return len(islands(board, color)) >= 3 and len(islands(board, color)) > len(islands(board, not color))


def _islands_tap(board):
    lone = _both(lambda c: lone_pawns(board, c))
    sq = _single(lone)
    return _name(sq) if sq is not None and _more_islands(board, board.color_at(sq)) else None


def _islands_idea(board, move):
    them = not board.turn
    return _more_islands(board, them) and hits(board, move, lone_pawns(board, them))


PAWN_ISLANDS = _register('A2·1', _islands_idea, _islands_tap)


# A2·2 / A2·4 Pawn chains — a diagonal of ≥3 pawns each guarding the next; the
# play goes to the wing the chain leans to (its head is nearer that wing).

def chains(board: chess.Board, color: chess.Color) -> list[list[int]]:
    """Diagonal pawn chains of length ≥ 3, base first."""
    pawns = board.pieces(chess.PAWN, color)
    out = []
    for step in (-1, 1):
        for p in pawns:
            prev = _forward(p, color, -1)
            pf = chess.square_file(p) - step
            if prev is not None and 0 <= pf <= 7 and chess.square(pf, chess.square_rank(prev)) in pawns:
                continue  # not the base
            chain = [p]
            while True:
                nxt = _forward(chain[-1], color)
                nf = chess.square_file(chain[-1]) + step
                if nxt is None or not 0 <= nf <= 7 or chess.square(nf, chess.square_rank(nxt)) not in pawns:
                    break
                chain.append(chess.square(nf, chess.square_rank(nxt)))
            if len(chain) >= 3:
                out.append(chain)
    return out


def leans(chain: list[int]) -> range:
    return QUEENSIDE if chess.square_file(chain[-1]) < chess.square_file(chain[0]) else KINGSIDE


def _chain_tap(wing):
    def tap(board):
        all_chains = chains(board, chess.WHITE) + chains(board, chess.BLACK)
        return _name(all_chains[0][-1]) if len(all_chains) == 1 and leans(all_chains[0]) == wing else None
    return tap


WING_FILES = {QUEENSIDE: range(0, 3), KINGSIDE: range(5, 8)}  # a..c, f..h: the wing itself


def _chain_idea(wing):
    def idea(board, move):
        own = chains(board, board.turn)
        if not own or any(leans(c) != wing for c in own):  # every chain of yours points there
            return False
        return quiet(board, move) and board.piece_type_at(move.from_square) != chess.KING \
            and chess.square_file(move.to_square) in WING_FILES[wing]
    return idea


CHAIN_QUEENSIDE = _register('A2·2', _chain_idea(QUEENSIDE), _chain_tap(QUEENSIDE))
CHAIN_KINGSIDE = _register('A2·4', _chain_idea(KINGSIDE), _chain_tap(KINGSIDE))


# A2·3 / A2·5 Pawn majorities — push a pawn of the wing where you have more
# pawns (and the opponent has more on the other wing). Queenside textbook:
# the enemy king is far away on the kingside.

def has_majority(board: chess.Board, color: chess.Color, wing: range) -> bool:
    other = KINGSIDE if wing == QUEENSIDE else QUEENSIDE
    return pawn_count(board, color, wing) > pawn_count(board, not color, wing) \
        and pawn_count(board, color, other) < pawn_count(board, not color, other)


def _majority_idea(wing):
    def idea(board, move):
        us = board.turn
        if not has_majority(board, us, wing) or not pawn_push(board, move):
            return False
        if wing == QUEENSIDE and chess.square_file(board.king(not us)) not in KINGSIDE:
            return False
        return chess.square_file(move.from_square) in wing
    return idea


QS_MAJORITY = _register('A2·3', _majority_idea(QUEENSIDE))
KS_MAJORITY = _register('A2·5', _majority_idea(KINGSIDE))


# A3·1 Non-isolated doubled pawns — tap the file; the move uses the healthy
# majority, where the opponent's doubled pawn doesn't count (e5 in the card).

def doubled(board: chess.Board, color: chess.Color, isolated: bool) -> set[int]:
    return {f for f in doubled_files(board, color) if _isolated_file(board, color, f) == isolated}


def _all_doubled(board):
    return [(c, f) for c in chess.COLORS for f in doubled_files(board, c)]


def _doubled_tap(isolated: bool):
    """The only doubled pair on the board, on a central file (c–f): rim doubled
    pawns are a degenerate case, like rim isolanis in the pilot."""
    def tap(board):
        found = _all_doubled(board)
        if len(found) != 1:
            return None
        c, f = found[0]
        n = sum(1 for p in board.pieces(chess.PAWN, c) if chess.square_file(p) == f)
        ok = n == 2 and _isolated_file(board, c, f) == isolated and f in ISOLATED_TAP_FILES
        return chess.FILE_NAMES[f] if ok else None
    return tap


def _doubled_idea(board, move):
    us = board.turn
    if not doubled(board, not us, isolated=False) or not pawn_push(board, move):
        return False
    wing = QUEENSIDE if chess.square_file(move.from_square) in QUEENSIDE else KINGSIDE
    return pawn_count(board, us, wing) > pawn_count(board, not us, wing)


DOUBLED = _register('A3·1', _doubled_idea, _doubled_tap(isolated=False))


# A3·2 Isolated doubled pawns — tap the file; blockade, attack or win them.

def _iso_doubled_idea(board, move):
    them = not board.turn
    targets = {p for p in board.pieces(chess.PAWN, them)
               if chess.square_file(p) in doubled(board, them, isolated=True)}
    if not targets:
        return False
    fronts = {max(targets, key=lambda p: rel_rank(p, them))}
    blockade = {_forward(p, them) for p in fronts} - {None}
    if quiet(board, move) and move.to_square in blockade and board.piece_type_at(move.from_square) != chess.PAWN:
        return True
    return hits(board, move, targets)


ISOLATED_DOUBLED = _register('A3·2', _iso_doubled_idea, _doubled_tap(isolated=True))


# A3·3 Backward pawn — textbook: on a half-open file, its neighbours ahead of
# it, and its stop square covered by an enemy pawn (the hole is yours).

def backward_pawns(board: chess.Board, color: chess.Color) -> set[int]:
    out = set()
    for p in board.pieces(chess.PAWN, color):
        f = chess.square_file(p)
        neighbours = [q for q in board.pieces(chess.PAWN, color) if abs(chess.square_file(q) - f) == 1]
        stop = _forward(p, color)
        if not neighbours or stop is None or any(rel_rank(q, color) <= rel_rank(p, color) for q in neighbours):
            continue
        half_open = not any(chess.square_file(e) == f and rel_rank(e, color) > rel_rank(p, color)
                            for e in board.pieces(chess.PAWN, not color))
        if half_open and pawn_attacked(board, stop, not color):
            out.add(p)
    return out


def _backward_tap(board):
    return _name(_single(_both(lambda c: backward_pawns(board, c))))


def _backward_idea(board, move):
    targets = backward_pawns(board, not board.turn)
    holes = {_forward(p, not board.turn) for p in targets}
    if quiet(board, move) and move.to_square in holes and board.piece_type_at(move.from_square) != chess.PAWN:
        return True
    return hits(board, move, targets)


BACKWARD = _register('A3·3', _backward_idea, _backward_tap)


# A3·5 Hanging pawns — two side-by-side pawns on half-open files with no
# friendly pawn next to them (textbook c+d or d+e). Move-only: attack them.

def hanging_pawns(board: chess.Board, color: chess.Color) -> set[int]:
    own = board.pieces(chess.PAWN, color)
    enemy_files = _pawn_files(board, not color)
    out = set()
    for p in own:
        f = chess.square_file(p)
        if f not in (2, 3):
            continue
        q = chess.square(f + 1, chess.square_rank(p))
        files = [x for x in (chess.square_file(o) for o in own)]
        if q in own and files.count(f) == 1 and files.count(f + 1) == 1 \
                and not {f - 1, f + 2} & set(files) and not {f, f + 1} & enemy_files:
            out |= {p, q}
    return out


def _hanging_idea(board, move):
    return hits(board, move, hanging_pawns(board, not board.turn))


HANGING = _register('A3·5', _hanging_idea)


# A3·6 Poisoned pawn — the pawn-grabbing queen sits in your camp: trap it.
# Move-only.

def _poisoned_idea(board, move):
    us = board.turn
    queens = [q for q in board.pieces(chess.QUEEN, not us) if rel_rank(q, us) <= 2]
    if not queens or not quiet(board, move):
        return False
    after = _after(board, move)
    return any(trapped(after, q) for q in queens)


POISONED = _register('A3·6', _poisoned_idea)


# A3·7 Wedge pawn — a pawn on its 6th rank next to the enemy king, which no
# enemy pawn can take: it guards the mating squares in front of the king.

def wedges(board: chess.Board, color: chess.Color) -> set[int]:
    king = board.king(not color)
    if king is None or rel_rank(king, not color) > 1:
        return set()
    return {p for p in board.pieces(chess.PAWN, color)
            if rel_rank(p, color) == 5 and abs(chess.square_file(p) - chess.square_file(king)) <= 1
            and not pawn_attacked(board, p, not color)}


def _wedge_tap(board):
    return _name(_single(_both(lambda c: wedges(board, c))))


def _wedge_idea(board, move):
    us = board.turn
    if not quiet(board, move):
        return False
    if board.piece_type_at(move.from_square) == chess.PAWN:
        return move.to_square in wedges(_after(board, move), us) and move.to_square not in wedges(board, us)
    king = board.king(not us)
    mating = {s for w in wedges(board, us) for s in board.attacks(w) if chess.square_distance(s, king) == 1}
    return board.piece_type_at(move.from_square) != chess.KING and newly_attacks(board, move, mating)


WEDGE = _register('A3·7', _wedge_idea, _wedge_tap)

