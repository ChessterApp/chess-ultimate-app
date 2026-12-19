"""Tactic signatures in a Lichess puzzle's solution line.

detect(fen, moves) replays a puzzle (fen before the opponent's first move, UCI
moves) on the board normalized so the solver is White, and returns the card ids
whose idea the solution line uses:

  E1·2  battery: the first move is by the front piece of a battery, along the
        battery line, and lands on a square the rear piece then guards (a capture or check)
  E1·5  Alekhine's gun: a queen stands behind two rooks on one file (before or after the
        first move), and one of the solver's first three moves is a rook capture/check along it
  E1·10 windmill: one piece gives at least two discovered checks and makes at least two
        captures in the line
  E2·6  double attack by two pieces: the first quiet move (not by the king) leaves two
        different pieces with new threats (mate in one, a winning capture, or a safe
        check that hits a loose or bigger piece) on different targets
  E2·8  gain of tempo: the first two moves are non-capturing checks by the same piece, and
        the third is a capture by another piece on a square that piece now guards
  E3·7  desperado: the first move is by a piece attacked by a cheaper one, it captures or
        checks, and the opponent takes it where it landed
  E3·8  Greek gift: Bxh7+ as the first move, Ng5 later
"""

import chess

from .common import VALUES, normalize

W, B = chess.WHITE, chess.BLACK
S = chess.parse_square
LINE_PIECES = {chess.BISHOP: (True, False), chess.ROOK: (False, True), chess.QUEEN: (True, True)}


def _replay(fen: str, moves: list[str]):
    """Solving position (normalized, White to move) and its moves, mirrored the same way."""
    board = chess.Board(fen)
    board.push_uci(moves[0])
    return _normalized(board, moves[1:])


def _normalized(board: chess.Board, solution: list[str]):
    if board.turn == W:
        return board, [chess.Move.from_uci(m) for m in solution]
    flip = [chess.Move(chess.square_mirror(m.from_square), chess.square_mirror(m.to_square), m.promotion)
            for m in map(chess.Move.from_uci, solution)]
    return normalize(board, B), flip


def _slides(piece_type: int, a: int, b: int) -> bool:
    diag, straight = LINE_PIECES.get(piece_type, (False, False))
    same_line = chess.square_file(a) == chess.square_file(b) or chess.square_rank(a) == chess.square_rank(b)
    return (straight and same_line) or (diag and not same_line and bool(chess.BB_RAYS[a][b]))


def _doomed(board: chess.Board, sq: int) -> bool:
    """Attacked by a cheaper enemy piece: lost anyway if it stays."""
    value = VALUES[board.piece_type_at(sq)]
    return any(VALUES[board.piece_type_at(a)] < value for a in board.attackers(not board.color_at(sq), sq))


def battery(board: chess.Board, move: chess.Move) -> bool:
    front = board.piece_type_at(move.from_square)
    if front not in LINE_PIECES or not _slides(front, move.from_square, move.to_square):
        return False
    if not (board.is_capture(move) or board.gives_check(move)):
        return False
    ray = chess.BB_RAYS[move.from_square][move.to_square]
    for rear in board.pieces(chess.QUEEN, W) | board.pieces(chess.ROOK, W) | board.pieces(chess.BISHOP, W):
        if rear in (move.from_square,) or not ray & chess.BB_SQUARES[rear]:
            continue
        # Rear piece behind the front piece: front sits between rear and target.
        if not chess.BB_SQUARES[move.from_square] & chess.between(rear, move.to_square):
            continue
        if not _slides(board.piece_type_at(rear), rear, move.to_square):
            continue
        if chess.between(rear, move.from_square) & board.occupied:
            continue
        after = board.copy(stack=False)
        after.push(move)
        if rear in after.attackers(W, move.to_square):
            return True
    return False


def gun_file(board: chess.Board) -> int | None:
    """File where a white queen stands behind two white rooks with nothing in between."""
    for file in range(8):
        stack = [board.piece_at(chess.square(file, r)) for r in range(8)]
        line = [(r, p.piece_type) for r, p in enumerate(stack) if p is not None]
        for i in range(len(line) - 2):
            (r0, a), (r1, b), (r2, c) = line[i:i + 3]
            pieces = [board.piece_at(chess.square(file, r)) for r in (r0, r1, r2)]
            if all(p.color == W for p in pieces) and (a, b, c) == (chess.QUEEN, chess.ROOK, chess.ROOK):
                return file
    return None


def _safe(board: chess.Board, move: chess.Move) -> bool:
    """After `move` the piece can't be won: no attacker, or guarded and every attacker is worth as much."""
    value = VALUES[board.piece_type_at(move.from_square)]
    after = board.copy(stack=False)
    after.push(move)
    attackers = after.attackers(B, move.to_square)
    if not attackers:
        return True
    guarded = bool(after.attackers(W, move.to_square))
    return guarded and all(VALUES[after.piece_type_at(a)] >= value for a in attackers
                           if after.piece_type_at(a) != chess.KING)


def _threats(board: chess.Board) -> dict[int, set[int]]:
    """White piece square -> targets it threatens with White to move: mate in one (the
    king's square), a winning capture, or a safe check that also hits a loose or bigger piece."""
    out: dict[int, set[int]] = {}
    for move in board.legal_moves:
        targets = set()
        attacker = VALUES[board.piece_type_at(move.from_square)]
        if board.is_capture(move) and not board.is_en_passant(move):
            victim = board.piece_type_at(move.to_square)
            if victim != chess.PAWN and (VALUES[victim] > attacker or not board.attackers(B, move.to_square)):
                targets.add(move.to_square)
        check = board.gives_check(move)
        safe = check and _safe(board, move)
        board.push(move)
        if board.is_checkmate():
            targets.add(board.king(B))
        elif safe:
            for sq in board.attacks(move.to_square) & board.occupied_co[B]:
                victim = board.piece_type_at(sq)
                if victim not in (chess.KING, chess.PAWN) and (
                        VALUES[victim] > attacker or not board.attackers(B, sq)):
                    targets.add(sq)
        board.pop()
        if targets:
            out.setdefault(move.from_square, set()).update(targets)
    return out


def double_attack(board: chess.Board, move: chess.Move) -> bool:
    if board.piece_type_at(move.from_square) == chess.KING or board.is_capture(move) or board.gives_check(move):
        return False
    before = _threats(board)
    after = board.copy(stack=False)
    after.push(move)
    after.push(chess.Move.null())
    if after.is_check():
        return False
    now = _threats(after)
    moved = now.get(move.to_square, set())
    others = {sq: t for sq, t in now.items() if sq != move.to_square and t - before.get(sq, set())}
    return bool(moved) and any(t - moved for t in others.values())


def _knight_to_g5(board: chess.Board, line: list[chess.Move]) -> bool:
    probe = board.copy(stack=False)
    for i, m in enumerate(line):
        if i % 2 == 0 and m.to_square == S('g5') and probe.piece_type_at(m.from_square) == chess.KNIGHT:
            return True
        probe.push(m)
    return False


def detect(fen: str, moves: list[str]) -> list[str]:
    return detect_line(*_replay(fen, moves))


def detect_solution(fen: str, solution: list[str]) -> list[str]:
    """Card ids for a solution line from the solving position (any colour to move)."""
    return detect_line(*_normalized(chess.Board(fen), solution))


def detect_line(board: chess.Board, line: list[chess.Move]) -> list[str]:
    """Card ids for a solution `line` from `board` (normalized: the solver is White, to move)."""
    out = []
    first = line[0]
    mover = board.piece_at(first.from_square)

    if battery(board, first):
        out.append('E1·2')
    if (mover.piece_type == chess.BISHOP and first.to_square == S('h7') and board.is_capture(first)
            and board.gives_check(first) and _knight_to_g5(board, line)):
        out.append('E3·8')
    if double_attack(board, first):
        out.append('E2·6')
    if mover.piece_type != chess.KING and _doomed(board, first.from_square) and (
            board.is_capture(first) or board.gives_check(first)):
        probe = board.copy(stack=False)
        probe.push(first)
        for i, m in enumerate(line[1:], start=1):
            if i % 2 == 1 and m.to_square == first.to_square and probe.is_capture(m):
                out.append('E3·7')
                break
            if i % 2 == 0 and m.from_square == first.to_square:
                break  # the piece moved on; it was not given up where it landed
            probe.push(m)

    probe = board.copy(stack=False)
    windmill: dict[int, tuple[int, int]] = {}  # current square of a piece -> (discovered checks, captures)
    gun_used = False
    gun = gun_file(board)
    for i, m in enumerate(line):
        solver = i % 2 == 0
        moved_from, to = m.from_square, m.to_square
        if i in (0, 2, 4) and gun is not None and probe.piece_type_at(moved_from) == chess.ROOK \
                and chess.square_file(moved_from) == gun == chess.square_file(to) \
                and (probe.is_capture(m) or probe.gives_check(m)):
            gun_used = True
        capture = probe.is_capture(m)
        probe.push(m)
        if solver:
            if i == 0 and gun is None:
                gun = gun_file(probe)
            checks, captures = windmill.pop(moved_from, (0, 0))
            windmill[to] = (checks + any(c != to for c in probe.checkers()), captures + capture)
    if any(checks >= 2 and captures >= 2 for checks, captures in windmill.values()):
        out.append('E1·10')
    if gun_used:
        out.append('E1·5')
    if len(line) >= 5 and line[2].from_square == line[0].to_square:
        p1, p2, cap = line[0], line[2], line[4]
        probe = board.copy(stack=False)
        tempo = probe.gives_check(p1) and not probe.is_capture(p1)
        probe.push(p1)
        probe.push(line[1])
        tempo = tempo and probe.gives_check(p2) and not probe.is_capture(p2)
        probe.push(p2)
        probe.push(line[3])
        if (tempo and cap.from_square != p2.to_square and probe.is_capture(cap)
                and p2.to_square in probe.attackers(W, cap.to_square)):
            out.append('E2·8')
    return out
