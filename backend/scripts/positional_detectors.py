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


# B1·1 Closed centre — the d- and e-pawns are locked head to head: the fight
# moves to the wings. Move-only: a pawn move on a wing.

def centre_locked(board: chess.Board) -> bool:
    w = board.pieces(chess.PAWN, chess.WHITE)
    bl = board.pieces(chess.PAWN, chess.BLACK)
    return all(any(chess.square_file(p) == f and p + 8 in bl for p in w) for f in (3, 4))


def _closed_idea(board, move):
    return centre_locked(board) and pawn_push(board, move) and chess.square_file(move.from_square) in (0, 1, 2, 5, 6, 7)


CLOSED_CENTRE = _register('B1·1', _closed_idea)


# B1·2 Strong pawn centre — d- and e-pawns side by side on the 4th/5th rank
# with free squares ahead. Its owner pushes one on; the other side strikes
# at it with a pawn (…c5 in the card). Move-only.

def centre_pair(board: chess.Board, color: chess.Color) -> set[int]:
    for p in board.pieces(chess.PAWN, color):
        q = p + 1
        if chess.square_file(p) == 3 and rel_rank(p, color) in (3, 4) and q in board.pieces(chess.PAWN, color):
            if all(board.piece_type_at(_forward(x, color)) != chess.PAWN for x in (p, q)):
                return {p, q}
    return set()


def _strong_centre_idea(board, move):
    us = board.turn
    if not pawn_push(board, move):
        return False
    mine = centre_pair(board, us)
    if mine:
        return move.from_square in mine and move.to_square == _forward(move.from_square, us)
    theirs = centre_pair(board, not us)
    return bool(theirs) and newly_attacks(board, move, theirs)


STRONG_CENTRE = _register('B1·2', _strong_centre_idea)


# B1·3 Open centre — at most one pawn left on the d- and e-files: heavy pieces
# take the central files. Move-only.

def _open_centre_idea(board, move):
    centre_pawns = sum(1 for p in board.pieces(chess.PAWN, chess.WHITE) | board.pieces(chess.PAWN, chess.BLACK)
                       if chess.square_file(p) in (3, 4))
    return centre_pawns <= 1 and quiet(board, move) \
        and board.piece_type_at(move.from_square) in (chess.ROOK, chess.QUEEN) \
        and chess.square_file(move.to_square) in (3, 4)


OPEN_CENTRE = _register('B1·3', _open_centre_idea)


# B1·4 Centre controlled indirectly — no own pawn on the d/e files from the 4th
# rank up: a piece move that adds control of the enemy-side centre (d5/e5 for
# White). Move-only.

def _indirect_idea(board, move):
    us = board.turn
    if any(chess.square_file(p) in (3, 4) and rel_rank(p, us) >= 3 for p in board.pieces(chess.PAWN, us)):
        return False
    if not quiet(board, move) or board.piece_type_at(move.from_square) not in (chess.KNIGHT, chess.BISHOP, chess.ROOK, chess.QUEEN):
        return False
    targets = [chess.square(f, 4 if us == chess.WHITE else 3) for f in (3, 4)]
    after = _after(board, move)
    return sum(len(after.attackers(us, t)) for t in targets) > sum(len(board.attackers(us, t)) for t in targets)


INDIRECT_CENTRE = _register('B1·4', _indirect_idea)


# B1·5 Centre occupied by pieces — no pawn on d4/d5/e4/e5: put a minor piece or
# the queen there, where no enemy pawn hits it. Move-only.

CENTRE = [chess.D4, chess.D5, chess.E4, chess.E5]


def _occupied_idea(board, move):
    if any(board.piece_type_at(s) == chess.PAWN for s in CENTRE):
        return False
    return quiet(board, move) and move.to_square in CENTRE \
        and board.piece_type_at(move.from_square) in (chess.KNIGHT, chess.BISHOP, chess.QUEEN) \
        and not pawn_attacked(board, move.to_square, not board.turn)


OCCUPIED_CENTRE = _register('B1·5', _occupied_idea)


# B2·1–3 Space — more pawns past your 4th rank on a wing than the opponent:
# bring pieces or pawns there. Move-only.

def advanced(board: chess.Board, color: chess.Color, files) -> int:
    return sum(1 for p in board.pieces(chess.PAWN, color) if chess.square_file(p) in files and rel_rank(p, color) >= 4)


def _space_idea(count_files, land_files):
    def idea(board, move):
        us = board.turn
        if advanced(board, us, count_files) <= advanced(board, not us, count_files):
            return False
        return quiet(board, move) and board.piece_type_at(move.from_square) != chess.KING \
            and chess.square_file(move.to_square) in land_files
    return idea


SPACE_KINGSIDE = _register('B2·1', _space_idea(range(4, 8), range(3, 8)))
SPACE_CENTRE = _register('B2·2', _space_idea(range(2, 6), range(2, 6)))
SPACE_QUEENSIDE = _register('B2·3', _space_idea(range(0, 4), range(0, 5)))


# B3·1 Weak squares — a hole on the weak side's 4th rank, files c–f, that its
# pawns can never guard again because a neighbouring pawn already went past
# (…c5 leaves d5). Knight or bishop to the hole.

def holes(board: chess.Board, weak: chess.Color) -> set[int]:
    out = set()
    own = board.pieces(chess.PAWN, weak)
    for f in range(2, 6):
        sq = chess.square(f, 3 if weak == chess.WHITE else 4)
        if board.piece_type_at(sq) == chess.PAWN or pawn_can_attack(board, sq, weak):
            continue
        if any(abs(chess.square_file(p) - f) == 1 and rel_rank(p, weak) >= 3 for p in own):
            out.add(sq)
    return out


def _holes_tap(board):
    return _name(_single(_both(lambda c: holes(board, c))))


def _holes_idea(board, move):
    return quiet(board, move) and board.piece_type_at(move.from_square) in (chess.KNIGHT, chess.BISHOP) \
        and move.to_square in holes(board, not board.turn)


WEAK_SQUARES = _register('B3·1', _holes_idea, _holes_tap)


# B3·3 Control of the promotion square — a passed pawn on the 6th/7th rank:
# tap where it queens; the move brings a piece to cover that square.

def far_passers(board: chess.Board, color: chess.Color) -> set[int]:
    return {p for p in passed_pawns(board, color) if rel_rank(p, color) >= 5}


def _queening_square(p: int, color: chess.Color) -> int:
    return chess.square(chess.square_file(p), 7 if color == chess.WHITE else 0)


def _promotion_tap(board):
    found = [(c, p) for c in chess.COLORS for p in far_passers(board, c)]
    return chess.square_name(_queening_square(found[0][1], found[0][0])) if len(found) == 1 else None


def _promotion_idea(board, move):
    us = board.turn
    squares = {_queening_square(p, us) for p in far_passers(board, us)}
    return quiet(board, move) and board.piece_type_at(move.from_square) != chess.PAWN \
        and move.to_square not in squares and newly_attacks(board, move, squares)


PROMOTION_SQUARE = _register('B3·3', _promotion_idea, _promotion_tap, endgame=True)


# B3·4 Pawn blockade — an enemy passed pawn past its 3rd rank: tap the square
# in front of it; put a knight, bishop or king there (a knight does it best,
# a queen or rook is wasted on the job).

def blockade_squares(board: chess.Board, color: chess.Color) -> set[int]:
    """Squares in front of `color`'s advanced passed pawns, free for the other side's blockader."""
    out = set()
    for p in passed_pawns(board, color):
        stop = _forward(p, color)
        if rel_rank(p, color) >= 3 and stop is not None and board.color_at(stop) != color:
            out.add(stop)
    return out


def _blockade_tap(board):
    return _name(_single(_both(lambda c: blockade_squares(board, c))))


def _blockade_idea(board, move):
    return quiet(board, move) and board.piece_type_at(move.from_square) in (chess.KNIGHT, chess.BISHOP, chess.KING) \
        and move.to_square in blockade_squares(board, not board.turn)


BLOCKADE = _register('B3·4', _blockade_idea, _blockade_tap, endgame=True)


# B3·5 Colour complex — the opponent has no bishop for the colour yours runs on:
# a piece to such a square in their half that no pawn can hit, or a pawn
# lever against a pawn on that colour. Move-only.

def _bishop_colours(board: chess.Board, color: chess.Color) -> set[bool]:
    return {bool(chess.BB_SQUARES[s] & chess.BB_LIGHT_SQUARES) for s in board.pieces(chess.BISHOP, color)}


def _colour_complex_idea(board, move):
    us = board.turn
    weak = _bishop_colours(board, us) - _bishop_colours(board, not us)
    if len(weak) != 1 or not quiet(board, move):
        return False
    light = weak.pop()
    on_colour = lambda s: bool(chess.BB_SQUARES[s] & chess.BB_LIGHT_SQUARES) == light  # noqa: E731
    piece = board.piece_type_at(move.from_square)
    if piece == chess.PAWN:
        return newly_attacks(board, move, {p for p in board.pieces(chess.PAWN, not us) if on_colour(p)})
    return piece != chess.KING and on_colour(move.to_square) and rel_rank(move.to_square, us) >= 4 \
        and not pawn_attacked(board, move.to_square, not us)


COLOUR_COMPLEX = _register('B3·5', _colour_complex_idea)


# B3·6 Key square — the square in front of a central enemy pawn that no enemy
# pawn can ever guard, on a file with no pawn of yours (d4 in the card):
# occupy it or add a piece's control of it.

def key_squares(board: chess.Board, color: chess.Color) -> set[int]:
    them = not color
    files = _pawn_files(board, color)
    out = set()
    for p in board.pieces(chess.PAWN, them):
        stop = _forward(p, them)
        if chess.square_file(p) not in range(2, 6) or chess.square_file(p) in files or stop is None \
                or is_passed(board, p, them) or board.piece_type_at(stop) == chess.PAWN or board.color_at(stop) == them:
            continue
        if not pawn_can_attack(board, stop, them):
            out.add(stop)
    return out


def _key_tap(board):
    return _name(_single(_both(lambda c: key_squares(board, c))))


def _key_idea(board, move):
    keys = key_squares(board, board.turn)
    if not quiet(board, move) or board.piece_type_at(move.from_square) in (chess.PAWN, chess.KING):
        return False
    return move.to_square in keys or newly_attacks(board, move, keys)


KEY_SQUARE = _register('B3·6', _key_idea, _key_tap)


# B4·1 Half-open file — only enemy pawns on it. Tap the one such file with a
# rook of the side it is half-open for; a rook moves onto a half-open file.

def half_open_files(board: chess.Board, color: chess.Color) -> set[int]:
    return _pawn_files(board, not color) - _pawn_files(board, color)


def _half_open_tap(board):
    found = {(c, f) for c in chess.COLORS for f in half_open_files(board, c)
             if any(chess.square_file(r) == f for r in board.pieces(chess.ROOK, c))}
    return chess.FILE_NAMES[next(iter(found))[1]] if len(found) == 1 else None


def _half_open_idea(board, move):
    to_file = chess.square_file(move.to_square)
    return quiet(board, move) and board.piece_type_at(move.from_square) == chess.ROOK \
        and chess.square_file(move.from_square) != to_file and to_file in half_open_files(board, board.turn)


HALF_OPEN = _register('B4·1', _half_open_idea, _half_open_tap)


# B4·2 Key rank — with the queens off, a rook steps up its file to the rank
# next to the enemy king, on your side of it, and holds the whole rank up to
# the king's file: the king can't cross. Move-only.

def _key_rank_idea(board, move):
    us = board.turn
    king = board.king(not us)
    if board.pieces(chess.QUEEN, chess.WHITE) or board.pieces(chess.QUEEN, chess.BLACK):
        return False
    if not quiet(board, move) or board.piece_type_at(move.from_square) != chess.ROOK \
            or chess.square_file(move.from_square) != chess.square_file(move.to_square):
        return False
    to = move.to_square
    if rel_rank(king, us) - rel_rank(to, us) != 1 or chess.square_distance(to, king) <= 1:
        return False
    after = _after(board, move)
    cut = chess.square(chess.square_file(king), chess.square_rank(to))
    return to in after.attackers(us, cut) or to == cut


KEY_RANK = _register('B4·2', _key_rank_idea)


# B4·4 Key diagonal — queen and bishop lined up on a long diagonal that runs
# past the enemy king. Move-only: the move that completes the battery.

A1H8 = [chess.square(i, i) for i in range(8)]
H1A8 = [chess.square(7 - i, i) for i in range(8)]


def _battery(board: chess.Board, color: chess.Color, diag: list[int]) -> bool:
    on = [s for s in diag if board.piece_at(s) and board.color_at(s) == color
          and board.piece_type_at(s) in (chess.BISHOP, chess.QUEEN)]
    for a, b_ in zip(on, on[1:]):
        types = {board.piece_type_at(a), board.piece_type_at(b_)}
        between = diag[diag.index(a) + 1:diag.index(b_)]
        if types == {chess.BISHOP, chess.QUEEN} and not any(board.piece_at(s) for s in between):
            return True
    return False


def _diagonal_idea(board, move):
    us = board.turn
    king = board.king(not us)
    if not quiet(board, move) or board.piece_type_at(move.from_square) not in (chess.BISHOP, chess.QUEEN):
        return False
    after = _after(board, move)
    for diag in (A1H8, H1A8):
        if move.to_square in diag and any(chess.square_distance(s, king) <= 1 for s in diag) \
                and _battery(after, us, diag) and not _battery(board, us, diag):
            return True
    return False


KEY_DIAGONAL = _register('B4·4', _diagonal_idea)

