"""A hint never draws the puzzle's solution on the board (17.11).

Tester's report of 16.11: the puzzle panel's «Подсказка» sends «Подскажи идею в этой задаче, не называя ход.» — the
coach answered in words as asked, and a green arrow a1→a8, the solution itself, appeared on the board. The arrow was
the model's own mark ([[arrows: …]], src/board_markup.py) or a board_control call; nothing on the way to the board
knew that the move it drew was the one the student is solving for.

The server knows it exactly: the puzzle on the board carries its verified solution, and how far along it the board
is (src/tools/puzzles.solution_line). While that puzzle is unsolved and the system itself has not shown the solution
(``reveal`` — the student gave up or asked for it: the server's solution step and the puzzle_solution tool), every
board action that draws a move still to be played of it is withheld — the text turn's marks and tools and the voice
tools alike. An arrow that is not a solution move is never touched, and nothing is once the puzzle is solved, left
or revealed.
"""

import re
from types import SimpleNamespace
from typing import Optional

REVEALED = "revealed"


def guarded(session, board_rec):
    """The board the guards read: *board_rec* itself, or — when it shows a task the student left unsolved and may
    come back to (src/tasks.left_here) — a stand-in that still holds that task as its puzzle, so its solution is
    kept from the answer's words and from the board's arrows exactly as while the panel was open. Once the student
    asks for the solution the task is ``shown`` (tasks.shown_left) and the board is theirs again."""
    try:
        from src import tasks

        entry = tasks.left_here(session, board_rec)
    except Exception:  # noqa: BLE001 — bookkeeping never breaks a turn
        entry = None
    if not entry:
        return board_rec
    puzzle = {"fen": entry["fen"], "solution": list(entry["solution"])}
    if entry.get("puzzle_id"):
        puzzle["puzzle_id"] = entry["puzzle_id"]
    return SimpleNamespace(kind="puzzle", puzzle=puzzle, fen=board_rec.fen, id=getattr(board_rec, "id", None),
                           left_task=entry)


def secret_moves(board_rec) -> list[tuple[str, str]]:
    """The (from, to) squares of the solution moves still to be played of the unsolved puzzle on *board_rec*, in the
    solution's order — [] when the board is no puzzle, the puzzle is solved or left, or its solution was shown."""
    pz = getattr(board_rec, "puzzle", None) or {}
    if not pz or pz.get(REVEALED):
        return []
    try:
        from src.tools.puzzles import solution_line

        sol = solution_line(board_rec)
    except Exception:  # noqa: BLE001 — a puzzle that cannot be read hides nothing
        return []
    if not sol:
        return []
    return [(u[:2], u[2:4]) for u in sol["ucis"][sol["reached"]:]]


def _plain(san: str) -> str:
    return (san or "").rstrip("+#!?")


def solution_split(board_rec, student_words: Optional[str] = None) -> tuple:
    """(the moves of the puzzle on *board_rec* already on the board, the moves still to be found) — each a list of
    (fen the move is played from, uci), in the solution's order. ([], []) when there is nothing to keep: no puzzle,
    solved, its solution shown.

    A move the student has named themself (*student_words*: «а если Rf1?») is theirs to talk about: it is left out of
    the second list. What ``secret_moves`` is for the board's arrows, this is for the answer's words
    (src/answer_check_more._solution_told_issues): the solution's arrow was withheld since 16.11 while «ищи жертву
    ладьи: Rf1+» went out in the text (live run 29.11; the theme of the tester's reports of 16, 20, 24, 25, 26.11)."""
    import chess

    if not secret_moves(board_rec):
        return [], []
    try:
        from src.tools.puzzles import solution_line

        sol = solution_line(board_rec)
        board = chess.Board((getattr(board_rec, "puzzle", None) or {}).get("fen"))
    except Exception:  # noqa: BLE001 — a puzzle that cannot be read hides nothing
        return [], []
    if not sol:
        return [], []
    named: set = set()
    squares: set = set()
    if student_words:
        try:
            from src.answer_check import _MOVE, _to_san

            named = {_plain(m.group("san")) for m in _MOVE.finditer(_to_san(student_words)[0])}
        except Exception:  # noqa: BLE001
            named = set()
        # «а если на e7?» — an empty square named is a move there asked about (30.11, ``tell_squares``)
        squares = set(_SQUARE_WORD.findall(student_words.lower()))
    played, secret = [], []
    for i, uci in enumerate(sol["ucis"]):
        move = chess.Move.from_uci(uci)
        if i < sol["reached"]:
            played.append((board.fen(), uci))
        elif _plain(board.san(move)) not in named and not (
                chess.square_name(move.to_square) in squares and board.piece_at(move.to_square) is None):
            secret.append((board.fen(), uci))
        board.push(move)
    return played, secret


_SQUARE_WORD = re.compile(r"(?<![a-z0-9])([a-h][1-8])(?![0-9a-z])")


def tell_squares(played: list, secret: list, current=None) -> dict:
    """{square: san} — the squares that tell a move of the student's still to be found: where such a move goes when
    nothing stands there, neither when it is played nor on the board now (*current*, a chess.Board). An empty square
    has nothing on it to speak of — «с e7 конь бьёт и короля, и слона», "the knight, and the square is e7", a
    highlight of e7 — so naming it names the move (prod 30.11: the notation was kept back, the square was not).
    A square a piece stands on is spoken of for the piece («слон f5 не защищён»): that is where things stand.
    *played*, *secret* — ``solution_split``; the student's side is the one that moves first in the solution."""
    import chess

    line = list(played or []) + list(secret or [])
    if not line:
        return {}
    out: dict = {}
    try:
        student = chess.Board(line[0][0]).turn
        for fen, uci in secret or []:
            board = chess.Board(fen)
            if board.turn != student:
                continue
            move = chess.Move.from_uci(uci)
            if board.piece_at(move.to_square) is not None or board.is_en_passant(move):
                continue
            if current is not None and current.piece_at(move.to_square) is not None:
                continue
            out.setdefault(chess.square_name(move.to_square), board.san(move))
    except Exception:  # noqa: BLE001 — a line that cannot be read hides no square
        return out
    return out


def secret_line(board_rec, student_words: Optional[str] = None) -> list:
    """The moves of the puzzle on *board_rec* still to be found (``solution_split``)."""
    return solution_split(board_rec, student_words)[1]


def reveal(session, board_rec) -> None:
    """The system has shown the solution of the puzzle on *board_rec* (the student asked for it): from now on its
    moves may be drawn — «а почему не сразу Nh3?» on the next turn is answered with arrows. A new puzzle on the board
    is a new record (src/boards.Board.apply_action), hidden again."""
    pz = getattr(board_rec, "puzzle", None)
    if not pz or pz.get(REVEALED):
        return
    board_rec.puzzle = {**pz, REVEALED: True}
    try:
        # A task whose solution was shown is not one the student solved (src/tasks.py; a warm-up counts by it).
        from src import tasks

        tasks.revealed(session, board_rec)
    except Exception:  # noqa: BLE001 — bookkeeping never keeps the solution from the student
        pass
    try:
        session.save_board(board_rec)
    except Exception:  # noqa: BLE001 — the flag still holds for this process
        pass


def is_revealed(board_rec) -> bool:
    return bool((getattr(board_rec, "puzzle", None) or {}).get(REVEALED))


def withhold_solution(actions: list, board_rec) -> tuple[list, list]:
    """(*actions* without the marks that draw a remaining solution move of the puzzle on *board_rec*, the moves
    withheld as 'a1a8').

    An arrow from → to of such a move goes; a highlight that holds both squares of one loses those two (the same
    move drawn as two squares). An action left with nothing to draw goes whole. The board follows the position
    actions of the list, as the arrows' own check does (src/board_markup.prune_board_actions): after a set_puzzle the
    marks are judged against that puzzle from its start, after any other position there is nothing to hide."""
    secret = set(secret_moves(board_rec))
    telling = _telling(board_rec)
    kept, withheld = [], []
    for action in actions or []:
        if not isinstance(action, dict):
            kept.append(action)
            continue
        kind = action.get("type")
        if kind == "set_puzzle" and action.get("fen"):
            put_up = SimpleNamespace(kind="puzzle", fen=action["fen"],
                                     puzzle={"fen": action["fen"], "solution": action.get("solution") or []})
            secret = set(secret_moves(put_up))
            telling = _telling(put_up)
        elif kind in ("set_fen", "load_pgn", "clear_board"):
            secret = set()
            telling = {}
        elif kind == "draw_arrows" and secret:
            arrows = []
            for arrow in action.get("arrows") or []:
                move = _squares_of(arrow)
                if move in secret:
                    withheld.append("".join(move))
                else:
                    arrows.append(arrow)
            if not arrows:
                continue
            if len(arrows) != len(action.get("arrows") or []):
                action = {**action, "arrows": arrows}
        elif kind == "highlight_squares" and secret:
            squares = [str(s).lower() for s in action.get("squares") or []]
            hide = set()
            for a, b in secret:
                if a in squares and b in squares:
                    hide |= {a, b}
                    withheld.append(a + b)
            for sq, san in telling.items():
                if sq in squares and sq not in hide:
                    hide.add(sq)                       # the move drawn as the one square it goes to (30.11)
                    withheld.append(sq)
            if hide:
                left = [s for s in action.get("squares") or [] if str(s).lower() not in hide]
                if not left:
                    continue
                action = {**action, "squares": left}
        kept.append(action)
    return kept, list(dict.fromkeys(withheld))


def _telling(board_rec) -> dict:
    """``tell_squares`` of the puzzle on *board_rec* as it stands."""
    try:
        import chess

        played, secret = solution_split(board_rec)
        fen = getattr(board_rec, "fen", None)
        return tell_squares(played, secret, chess.Board(fen) if fen else None)
    except Exception:  # noqa: BLE001
        return {}


def _squares_of(arrow) -> Optional[tuple[str, str]]:
    try:
        return str(arrow.get("from")).lower(), str(arrow.get("to")).lower()
    except AttributeError:
        return None
