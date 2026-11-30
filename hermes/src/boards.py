"""Boards: the positions a coaching session is working on.

A session used to hold one FEN string (``board_state``) that was persisted
and never restored. A session now owns a list of :class:`Board` records —
the study board, puzzles, master games opened from search, and (later) a
game against the coach — one of which is *active*. Every coach turn talks
about the active board; ``board_control`` actions are applied to it on the
server so the board survives a reload, and the client mirrors the same
records as its tabs.
"""

import io
import time
import uuid
from typing import Any, Optional

import chess
import chess.pgn
from pydantic import BaseModel, Field

BOARD_KINDS = ("study", "puzzle", "game", "master_game")
DEFAULT_TITLE = {"study": "Доска тренера", "puzzle": "Задача", "game": "Партия", "master_game": "Партия мастеров"}


def _fens_from_pgn(pgn: str) -> list[str]:
    """FEN after every ply of a PGN's main line (index 0 = start position)."""
    game = chess.pgn.read_game(io.StringIO(pgn or ""))
    if game is None or game.errors:
        raise ValueError("Could not parse PGN")
    board = game.board()
    fens = [board.fen()]
    for move in game.mainline_moves():
        board.push(move)
        fens.append(board.fen())
    if len(fens) == 1 and (pgn or "").strip():
        raise ValueError("PGN contains no moves")
    return fens


def position_key(fen: str) -> str:
    """Pieces + side + castling: the part of a FEN that identifies a position
    for navigation (en-passant and move clocks differ between sources)."""
    return " ".join((fen or "").split()[:3])


def line_key(fen: Optional[str]) -> str:
    """Pieces and side to move: what tells a position of a puzzle's line (castling, en passant and the clocks
    differ between the puzzle set, the page and the server)."""
    return " ".join((fen or "").split()[:2])


def puzzle_line_keys(fen: Optional[str], solution) -> list[str]:
    """The positions of a puzzle from its start to the end of its solution (SAN or UCI moves), as ``line_key``s;
    the keys up to the first move that does not fit."""
    try:
        board = chess.Board(fen)
    except (ValueError, TypeError):
        return []
    keys = [line_key(board.fen())]
    for token in solution or []:
        try:
            move = board.parse_san(str(token))
        except ValueError:
            try:
                move = chess.Move.from_uci(str(token))
            except ValueError:
                break
            if move not in board.legal_moves:
                break
        board.push(move)
        keys.append(line_key(board.fen()))
    return keys


class Board(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    session_id: str
    kind: str = "study"
    title: str = ""
    pgn: str = ""
    fen: str = chess.STARTING_FEN
    ply: int = 0
    orientation: str = "white"
    # Last arrows / highlights the coach drew, so a reload shows them again.
    annotations: dict = Field(default_factory=dict)
    # set_puzzle payload (puzzle_id, solution …) when kind == "puzzle".
    puzzle: Optional[dict] = None
    # Play mode state (opponent, strength, clocks, result) when kind == "game".
    game_state: Optional[dict] = None
    # Where the board came from: {"twic_game_id": 123} / {"lichess": "abc"} …
    source: Optional[dict] = None
    created_at: float = Field(default_factory=time.time)
    updated_at: float = Field(default_factory=time.time)

    # ── mutation helpers (return True when something changed) ─────────
    def touch(self) -> None:
        self.updated_at = time.time()

    def mark_coach(self, what: str) -> None:
        """The position now on the board was put there by the coach (an example, an opening line, a
        puzzle) — not the student's own to keep (src/question_position.student_owns, 2026-10-20)."""
        self.source = {**(self.source or {}), "coach": what}

    def _unmark_coach(self) -> None:
        if self.source and "coach" in self.source:
            self.source = {k: v for k, v in self.source.items() if k != "coach"} or None

    def _forget_db_game(self, fens: Optional[list] = None) -> None:
        """Another game or position replaced the database game on the board: its id goes (the answer check and the
        next turn's tools read it as the game on the board — src/answer_check_db.py, review 03.11). The same game
        saved again by the page (*fens* equal to the board's) keeps it."""
        if not (self.source and "twic_game_id" in self.source):
            return
        if fens is not None and self.pgn:
            try:
                if _fens_from_pgn(self.pgn) == fens:
                    return
            except ValueError:
                pass
        self.source = {k: v for k, v in self.source.items() if k != "twic_game_id"} or None

    def set_fen(self, fen: str) -> None:
        chess.Board(fen)  # validates
        # The page saving the very position the coach has just put up (it stores the board after every change) is
        # not the student setting a position of their own: the coach's mark stays. It was dropped on that save, so
        # in voice the next example («а что такое мат?» after the lesson's diagram of a check) stayed on the hidden
        # board and the coach offered «хочешь, покажу?» instead of showing it (real-page run 11.11).
        same = not self.pgn and bool(self.fen) and position_key(self.fen) == position_key(fen)
        self._forget_db_game()
        self.fen = fen
        self.pgn = ""
        self.ply = 0
        self.annotations = {}
        if not same:
            self._unmark_coach()
        if self.kind == "puzzle":
            self.kind = "study"
            self.puzzle = None
        self.touch()

    def on_puzzle_line(self, fen: Optional[str]) -> bool:
        """*fen* is a position of the solution line of the puzzle on this board (its start, any move of it, its end)."""
        pz = self.puzzle or {}
        if self.kind != "puzzle" or not pz.get("fen") or not fen:
            return False
        return line_key(fen) in puzzle_line_keys(pz["fen"], pz.get("solution") or [])

    def load_pgn(self, pgn: str, ply: Optional[int] = None) -> None:
        fens = _fens_from_pgn(pgn)
        self._forget_db_game(fens)
        self.pgn = pgn
        self.ply = len(fens) - 1 if ply is None else max(0, min(ply, len(fens) - 1))
        self.fen = fens[self.ply]
        self.annotations = {}
        self._unmark_coach()
        if self.kind == "puzzle":
            self.kind = "study"
            self.puzzle = None
        self.touch()

    def set_position(self, fen: str) -> None:
        """Show *fen*: a navigation when it is a position of the loaded game, the student's progress when it is a
        position of the puzzle's own solution line, otherwise a fresh study position that replaces the history."""
        chess.Board(fen)  # validates
        if self.on_puzzle_line(fen):
            # The page reports its board after every change (PATCH …/boards/{id} {position}, and the turn's `fen`):
            # the puzzle's start right after it went up, then every move of its solution — the student's and, since
            # 18.11, the opponent's reply the page plays itself. That is the puzzle being solved, not a new position:
            # it stays a puzzle, and its progress is read off the position (src/tools/puzzles.solution_line). It
            # turned into a study board on the first save, so the solution block, the hint guard
            # (src/solution_guard.secret_moves) and «сдаюсь» lost the puzzle in the middle of it (18.11).
            if line_key(fen) != line_key(self.fen):
                self.annotations = {}
            self.fen = fen
            self.touch()
            return
        if self.pgn:
            try:
                keys = [position_key(f) for f in _fens_from_pgn(self.pgn)]
            except ValueError:
                keys = []
            if position_key(fen) in keys:
                self.ply = keys.index(position_key(fen))
                self.fen = fen
                self.touch()
                return
        self.set_fen(fen)

    def navigate(self, direction: str) -> None:
        if not self.pgn:
            return
        fens = _fens_from_pgn(self.pgn)
        last = len(fens) - 1
        target = {"first": 0, "last": last, "prev": self.ply - 1, "next": self.ply + 1}.get(direction, self.ply)
        self.ply = max(0, min(target, last))
        self.fen = fens[self.ply]
        self.touch()

    def apply_action(self, action: dict) -> bool:
        """Apply one board_control action (validated dict). Returns True if the board changed."""
        kind = action.get("type")
        try:
            if kind == "set_fen":
                self.set_fen(action["fen"])
            elif kind == "load_pgn":
                self.load_pgn(action["pgn"])
            elif kind == "set_puzzle":
                self.set_fen(action["fen"])
                self.kind = "puzzle"
                # …with its place in the set («Задача 2 из 5»), so the page opened again shows it (29.11: the place
                # was the action's alone, and a reload left the panel titled «Задача»).
                self.puzzle = {k: v for k, v in action.items() if k in ("puzzle_id", "solution", "fen", "place")}
                self.title = self.title or DEFAULT_TITLE["puzzle"]
            elif kind == "navigate":
                self.navigate(action.get("direction", ""))
            elif kind == "flip_board":
                self.orientation = "black" if self.orientation == "white" else "white"
                self.touch()
            elif kind == "clear_board":
                self.set_fen(chess.STARTING_FEN)
            elif kind == "draw_arrows":
                self.annotations = {**self.annotations, "arrows": action.get("arrows", [])}
                self.touch()
            elif kind == "highlight_squares":
                self.annotations = {**self.annotations, "highlights": action.get("squares", []),
                                    "highlight_color": action.get("color")}
                self.touch()
            else:
                return False
        except (ValueError, KeyError):
            return False
        return True

    def to_public(self) -> dict:
        return self.model_dump()


def new_board(
    session_id: str,
    kind: str = "study",
    title: str = "",
    pgn: str = "",
    fen: Optional[str] = None,
    orientation: str = "white",
    source: Optional[dict] = None,
    ply: Optional[int] = None,
) -> Board:
    if kind not in BOARD_KINDS:
        raise ValueError(f"Unknown board kind {kind!r}")
    if orientation not in ("white", "black"):
        raise ValueError("orientation must be 'white' or 'black'")
    board = Board(session_id=session_id, kind=kind, title=title or DEFAULT_TITLE[kind],
                  orientation=orientation, source=source)
    if pgn:
        board.load_pgn(pgn, ply=ply)
    elif fen:
        board.set_fen(fen)
    return board


def board_from_row(row: dict[str, Any]) -> Board:
    """Rebuild a Board from a coach_boards row (timestamps are ISO strings there)."""
    data = dict(row)
    for key in ("created_at", "updated_at"):
        value = data.get(key)
        if isinstance(value, str):
            from datetime import datetime

            try:
                data[key] = datetime.fromisoformat(value.replace("Z", "+00:00")).timestamp()
            except ValueError:
                data[key] = time.time()
    data.setdefault("annotations", {})
    if data.get("annotations") is None:
        data["annotations"] = {}
    return Board(**{k: v for k, v in data.items() if k in Board.model_fields})
