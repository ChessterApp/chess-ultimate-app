"""A position the student writes in their message — a FEN — is the position of the turn (07.12).

The page and the app read a PASTED position themselves: the board changes on the screen and the turn comes with it.
A FEN typed, dictated or sent with words around it reached the server as text only, and what happened to it was the
model's to decide. On the stand 07.12 (the tester's «сыграем с этой позиции» scenario, typed):

* the FEN alone — the coach talked about the initial position on the board («из первых ходов движок чуть
  предпочитает d4») while the engine card under the answer showed lines of the FEN's position;
* the FEN and «lets play from this position, I am white» in one message — the server started the game from the
  initial position (the board it had), and the coach described the endgame of the FEN as the game on.

The server reads it now, before anything else of the turn looks at the board:

* ``fen_in(text)``                         the position written in the text, validated, or None;
* ``step(session, board, message)``        puts it on the student's board when the board is nobody's or they ask to
                                           see it (src/question_position.show_on_board — the hidden-board rule of
                                           20.10), else leaves their own position and says the turn is about the
                                           written one (the hidden board);
* a game asked for in a message that carries a position starts from that position (src/server._game_prestep).

A game against the coach keeps its board (the page refuses a paste there too): a position written during it is
looked at on the hidden board.
"""

from __future__ import annotations

import logging
import re
from typing import Optional

import chess

logger = logging.getLogger(__name__)

_RANK = r"[pnbrqkPNBRQK1-8]{1,8}"
_FEN = re.compile(
    r"(?<![\w/])(?P<placement>" + _RANK + r"(?:/" + _RANK + r"){7})"
    r"(?:\s+(?P<turn>[wb])(?![\w/])(?:\s+(?P<castling>-|[KQkqA-Ha-h]{1,4})(?![\w/])"
    r"(?:\s+(?P<ep>-|[a-h][36])(?![\w/])(?:\s+(?P<half>\d{1,3})(?:\s+(?P<full>\d{1,4}))?)?)?)?)?")


def fen_in(text: Optional[str]) -> Optional[str]:
    """The position written in *text* as a FEN — complete, or its placement with whatever follows of the rest (the
    side to move is White when it is not written, as boards read a bare placement) — or None when there is none or
    it is not a position chess allows (kings, pawns on the last ranks, the side not to move in check)."""
    for m in _FEN.finditer(text or ""):
        fen = " ".join([m["placement"], m["turn"] or "w", m["castling"] or "-", m["ep"] or "-", m["half"] or "0",
                        m["full"] or "1"])
        try:
            board = chess.Board(fen)
        except ValueError:
            continue
        if board.is_valid():
            return board.fen()
        # castling rights the placement does not allow are the usual slip of a hand-written FEN: the ones it does
        # allow are kept
        board.castling_rights = board.clean_castling_rights()
        if board.is_valid():
            return board.fen()
    return None


def _same(a: Optional[str], b: Optional[str]) -> bool:
    return bool(a and b) and a.split()[:2] == b.split()[:2]


def step(session, board, message: Optional[str]) -> Optional[dict]:
    """The position written in *message* against the board of the turn: {"fen", "shown", "actions", "block"} — or
    None when the message writes none or the board shows that position already."""
    fen = fen_in(message)
    if not fen or board is None:
        return None
    if _same(getattr(board, "fen", None), fen):
        return None
    from src.question_position import show_on_board

    # A board that holds a game against the coach — in progress or finished — is never set to a position: it is that
    # game's. The written position is then looked at on the hidden board and told in words.
    if getattr(board, "kind", None) != "game" and show_on_board(message or "", board):
        actions = [{"type": "set_fen", "fen": fen}]
        # The student's own position, as the page's paste sets it (not the coach's mark of apply_board_actions: a
        # topic's example must not replace it on the next turn).
        session.set_board_state(fen, board_id=board.id)
        return {"fen": fen, "shown": True, "actions": actions, "block": (
            "## The position the student wrote is on the board (the system put it there)\n"
            f"The student's message carries a position: {fen}. It is on their board now, and this turn is about THAT "
            "position — every fact below is of it. Do not call board_control to set it again, and say nothing about "
            "the position that was on the board before.")}
    if getattr(board, "kind", None) == "game":
        playing = (getattr(board, "game_state", None) or {}).get("status") == "playing"
        return {"fen": fen, "shown": False, "actions": [], "block": (
            "## The position the student wrote (the board keeps the game)\n"
            f"The student's message carries a position: {fen}. The board holds the game against you"
            + (" in progress" if playing else "") + ", and a position is never put over a game: this turn is about "
            "the WRITTEN position — the facts of the hidden board below are of it. Answer about it in words. Do not "
            "offer to put it on the board now and do not call board_control for it: "
            + ("it can go on the board after the game." if playing else
               "if they want it on the board, they close the game («Закрыть») and send the position again."))}
    return {"fen": fen, "shown": False, "actions": [], "block": (
        "## The position the student wrote (their own board is kept)\n"
        f"The student's message carries a position: {fen}. Their own position stays on their board; this turn is "
        "about the WRITTEN one — the facts of the hidden board below are of it. Answer about it in words and offer "
        "to put it on the board («поставь на доску»); do not call board_control for it yourself.")}
