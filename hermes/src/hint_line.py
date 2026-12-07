"""The server's own hint to a puzzle, for the place where the model's was cut and nothing stood in for it (30.11).

The answer check cuts a sentence that names a move of the puzzle the student is solving
(src/answer_check_more._solution_told_issues) and asks the model for another; that rewrite is thrown away when it is
wrong or tells the move again, and the draft goes on after the hole. On production 30.11 the student read «I'll check
the position for a hint. Which square lets it do both?»; on the stand, after the checks stopped throwing true hints
away, two answers of sixteen still went on from the middle of a thought.

The server knows the move, so it can say what a coach says first: which piece, and what kind of move — a check, a mate,
a capture, a quiet one. Never the square: that is the move (src/solution_guard.tell_squares). One sentence, in the
student's language, once in an answer, and only about a puzzle that was already on the board when the student wrote —
the words that put a puzzle up say nothing of its solution, with or without a hole.
"""

from __future__ import annotations

import logging
from typing import Optional

import chess

logger = logging.getLogger(__name__)

# The piece as the sentence needs it: «конём» (the instrumental), "knight", «атпен».
_PIECES = {
    "ru": {chess.PAWN: "пешкой", chess.KNIGHT: "конём", chess.BISHOP: "слоном", chess.ROOK: "ладьёй",
           chess.QUEEN: "ферзём", chess.KING: "королём"},
    "en": {chess.PAWN: "pawn", chess.KNIGHT: "knight", chess.BISHOP: "bishop", chess.ROOK: "rook",
           chess.QUEEN: "queen", chess.KING: "king"},
    "kk": {chess.PAWN: "сарбазбен", chess.KNIGHT: "атпен", chess.BISHOP: "пілмен", chess.ROOK: "турамен",
           chess.QUEEN: "уәзірмен", chess.KING: "патшамен"},
}
_LINES = {
    "ru": {"mate": "ищи мат {p}.", "check": "ищи шах {p}.", "capture": "ищи взятие {p}.", "quiet": "ищи тихий ход {p}."},
    "en": {"mate": "look for a mate with your {p}.", "check": "look for a check with your {p}.",
           "capture": "look for a capture with your {p}.", "quiet": "look for a quiet move with your {p}."},
    "kk": {"mate": "{p} мат ізде.", "check": "{p} шах ізде.", "capture": "{p} алуды ізде.",
           "quiet": "{p} тыныш жүріс ізде."},
}
_CONNECTORS = (":", ",", "—", "–", "-")


def told(issues) -> bool:
    """*issues* of a cut sentence say it named a move of the solution (src/answer_check_more._solution_told_issues)."""
    return any("is a move of the solution of the puzzle" in str(i) for i in issues or ())


def _language(language: Optional[str]) -> str:
    code = (language or "ru").lower()[:2]
    return "kk" if code in ("kk", "kz") else code if code in _LINES else "ru"


def next_move(board_rec) -> Optional[tuple]:
    """(board the move is played on, move) — the student's next move still to find in the puzzle on *board_rec*; None
    when there is none (no puzzle, solved, its solution shown, the reply of the other side due first)."""
    try:
        from src.solution_guard import solution_split

        played, secret = solution_split(board_rec)
        line = list(played) + list(secret)
        if not secret or not line:
            return None
        student = chess.Board(line[0][0]).turn
        board = chess.Board(secret[0][0])
        if board.turn != student:
            return None
        return board, chess.Move.from_uci(secret[0][1])
    except Exception:  # noqa: BLE001 — no hint is better than a wrong one
        logger.debug("the next move of the puzzle was not read", exc_info=True)
        return None


def kind_of(board: chess.Board, move: chess.Move) -> str:
    after = board.copy(stack=False)
    after.push(move)
    if after.is_checkmate():
        return "mate"
    if after.is_check():
        return "check"
    return "capture" if board.is_capture(move) else "quiet"


def went_up_this_turn(session, board_rec) -> bool:
    """The puzzle on *board_rec* was put up in the turn being answered: its first words are not a hint."""
    try:
        from src import tasks

        entry = tasks.find(session, fen=(getattr(board_rec, "puzzle", None) or {}).get("fen"))
        return entry is not None and int(entry.get("turn") or 0) >= session.user_turns()
    except Exception:  # noqa: BLE001
        return True


def line(session, board_rec, language: Optional[str], shown: str = "") -> Optional[str]:
    """The hint for the hole in an answer about the puzzle on *board_rec*, or None. *shown* — the answer so far: after
    «Смотри: » the sentence goes on in lower case, after a full stop (or at the start) it begins with a capital."""
    if board_rec is None or went_up_this_turn(session, board_rec):
        return None
    return for_board(board_rec, language, shown)


def for_board(board_rec, language: Optional[str], shown: str = "") -> Optional[str]:
    """``line`` without a coach session: the hint for the puzzle on *board_rec* as it stands (the lesson tutor's puzzle,
    07.12 — a lesson page's puzzle is always one the student is already solving)."""
    if board_rec is None:
        return None
    found = next_move(board_rec)
    if found is None:
        return None
    board, move = found
    piece = board.piece_at(move.from_square)
    if piece is None:
        return None
    lang = _language(language)
    text = _LINES[lang][kind_of(board, move)].format(p=_PIECES[lang][piece.piece_type])
    before = (shown or "").rstrip()
    if not before or not before.endswith(_CONNECTORS):
        text = text[0].upper() + text[1:]
    lead = "" if not shown or shown.endswith((" ", "\n")) else " "
    return f"{lead}{text} "
