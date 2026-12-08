"""Whose game the finished game on the student's board is — theirs and which side, or not known (08.12).

A game the student puts on the study board — a pasted PGN, a .pgn file, a link — or pastes into the message was
told as theirs from whichever side the model picked: «твоя пешка» of a pasted game of two other players (check
24.11), «ты позволил» of the Opera Game (prod 02.12), «ход ладьёй позволил тебе зацепиться» of Sokolov – Ivanov
(stand 08.12). The saved game asked for by its id already has its owner decided (src/game_owner.py, 18.11); the
game on the board had no such decision — only the prompt's general care.

What the server knows exactly, strongest first:

1. **The student's linked accounts** — one of the record's players is their Lichess / Chess.com name: theirs, from
   that side; a game of those sites with neither player theirs: someone else's (src/game_owner.owner).
2. **The student says their side** in this message — «я играл белыми», «я за чёрных», «я сыграл Qb6» — the turn's
   one decision (src/student_side.decide: ``said`` and ``own_move``; «они сыграли f5» is no side of a game that may
   be two other players').
3. **They said it earlier in this chat about this same game** (kept on the session by the game's moves), or they
   answer the coach's «за кого ты играл?» with a bare colour — «белыми», «за чёрных», "black".
4. Otherwise it is **not known** whether they played the game at all: the sides are named by colour and by the
   players' names, never «ты», «твой», «соперник»; the coach asks which side they played once per game.

The decision goes to the model (``block``), to the rewrite of a wrong sentence (src/server._student_side_note) and to
the answer check (src/side_claims.py: a sentence that gives the student a side of such a game is not shown).
"""

from __future__ import annotations

import io
import re
from typing import Optional

import chess
import chess.pgn

from src.game_owner import Owner, owner as row_owner

WHY_UNKNOWN = ("a game put on the board or pasted into the chat; nothing tells whether the student played it, or "
               "which side")
_SITES = (("lichess", "lichess"), ("chess.com", "chesscom"), ("chesscom", "chesscom"))


def _read(pgn: Optional[str]):
    try:
        return chess.pgn.read_game(io.StringIO(pgn or ""))
    except Exception:  # noqa: BLE001
        return None


def game_key(pgn: Optional[str]) -> str:
    """The game by its moves alone («e2e4 e7e5 …»): the same game pasted again, or with other headers, is the same
    game; "" when *pgn* has no moves."""
    game = _read(pgn)
    if game is None:
        return ""
    board, out = game.board(), []
    for move in game.mainline_moves():
        if move not in board.legal_moves:
            break
        out.append(move.uci())
        board.push(move)
    return " ".join(out)


MIN_PLIES = 10  # src/intent.REVIEW_MIN_PLIES: shorter is a line, an opening's first moves, a trap shown


def is_game(pgn: Optional[str], asked_review: bool = False) -> bool:
    """*pgn* is a game somebody played, not a line on the board: from the start position (a record from a set-up
    position is a study, a puzzle's solution, an endgame shown — «Qg7 — это мат?» is the student's own idea there),
    MIN_PLIES long, and ended (src/board_record.finished) or asked to be reviewed as a game."""
    game = _read(pgn)
    if game is None or game.headers.get("SetUp") == "1" or game.headers.get("FEN"):
        return False
    if game.board().fen() != chess.STARTING_FEN:
        return False
    if len(game_key(pgn).split()) < MIN_PLIES:
        return False
    if asked_review:
        return True
    from src.board_record import finished

    return finished(pgn)


def coach_put(pgn: Optional[str]) -> Owner:
    """A game the COACH put on the board (a famous game, one found for the student): someone else's when the record
    names both players; a line with no players is an example — not decided, as before."""
    white, black = players(pgn)
    if white and black:
        return Owner("foreign", why="a game of other players that the coach put on the board")
    return Owner("unknown")


def _player(value) -> str:
    text = " ".join(str(value or "").split())
    return "" if text in ("", "?", "??", "-", "N.N.", "NN", "Unknown", "unknown") else text


def players(pgn: Optional[str]) -> tuple[str, str]:
    """(White, Black) as the record names them; "" for a side it does not name."""
    game = _read(pgn)
    if game is None:
        return "", ""
    return _player(game.headers.get("White")), _player(game.headers.get("Black"))


def row(pgn: Optional[str]) -> dict:
    """The record as src/game_owner.owner reads a saved game: the players and where the game was played."""
    game = _read(pgn)
    if game is None:
        return {}
    heads = game.headers
    site = " ".join(str(heads.get(k) or "") for k in ("Site", "Link", "Source", "Event")).casefold()
    source = next((name for word, name in _SITES if word in site), "manual")
    white, black = players(pgn)
    return {"white": white, "black": black, "source": source}


# ── a bare colour, answering the coach's «за кого ты играл?» ──────────────────────────────────────────────────────

_WHITE = r"бел(?:ые|ых|ыми|ым)|white|ақ(?:пен|тар(?:мен)?)?"
_BLACK = r"ч[её]рн(?:ые|ых|ыми|ым)|black|қара(?:мен|лар(?:мен)?)?"
_BARE = re.compile(
    r"^\W*(?:да[,.!\s]+|yes[,.!\s]+|иә[,.!\s]+)?(?:я\s+|i\s+(?:was\s+|played\s+|am\s+)?|мен\s+)?(?:играл[аи]?\s+|был[аи]?\s+)?"
    r"(?:за\s+|as\s+|with\s+)?(?:the\s+)?(?P<c>" + _WHITE + "|" + _BLACK + r")(?:\s+(?:pieces|фигурами|играл[аи]?|ойнадым))?\W*$",
    re.IGNORECASE)


def answered_colour(message: Optional[str]) -> Optional[bool]:
    """chess.WHITE / chess.BLACK when *message* is nothing but a colour («белыми», «за чёрных», "I was Black")."""
    m = _BARE.match(" ".join((message or "").split()))
    if not m:
        return None
    return bool(re.fullmatch(_WHITE, m.group("c"), re.IGNORECASE))


# ── what the chat already settled about the game ─────────────────────────────────────────────────────────────────

def _notes(session) -> dict:
    """The session's notes of its board games (src/sessions.Session._board_game_sides); a session that keeps none
    (a test's stand-in) gets a fresh dict: decided by this message alone."""
    notes = getattr(session, "_board_game_sides", None)
    if not isinstance(notes, dict):
        notes = {}
        try:
            session._board_game_sides = notes
        except Exception:  # noqa: BLE001
            pass
    return notes


_NAMES_KEY = "\x00linked names"


def kept_names(session) -> Optional[set]:
    """The student's linked usernames as this session read them, or None when it has not."""
    names = _notes(session).get(_NAMES_KEY)
    return set(names) if isinstance(names, (set, frozenset, list, tuple)) else None


def keep_names(session, names: set) -> None:
    _notes(session)[_NAMES_KEY] = frozenset(names or ())


def remember(session, key: str, color: bool) -> None:
    if key:
        _notes(session)[key] = {**_notes(session).get(key, {}), "color": bool(color)}


def note_asked(session, key: str) -> None:
    """The coach was invited to ask which side the student played: the next bare colour answers it, and it is not
    asked again of this game."""
    if key:
        _notes(session)[key] = {**_notes(session).get(key, {}), "asked": True}


def _kept(session, key: str) -> dict:
    return _notes(session).get(key, {}) if key else {}


def decide(session, pgn: Optional[str], names: Optional[set], side, message: Optional[str]) -> Owner:
    """Whose game *pgn* (a finished game on the study board, or pasted) is: ``own`` with the side, ``foreign``, or
    ``saved`` — not known. *names*: the student's linked usernames (None: not read); *side*: the turn's
    src/student_side decision (or None)."""
    key = game_key(pgn)
    by_names = row_owner(row(pgn), names) if names else Owner("unknown")
    if by_names.verdict in ("own", "foreign"):
        return by_names
    source, color = getattr(side, "source", ""), getattr(side, "color", None)
    if color is not None and source in ("said", "own_move"):
        remember(session, key, color)
        return Owner("own", color, side.why())
    kept = _kept(session, key)
    if kept.get("asked") and kept.get("color") is None:
        told = answered_colour(message)
        if told is not None:
            remember(session, key, told)
            return Owner("own", told, f"the student answered which side they played: «{' '.join((message or '').split())[:40]}»")
    if kept.get("color") is not None:
        return Owner("own", bool(kept["color"]), "the student said so earlier in this chat")
    return Owner("saved", why=WHY_UNKNOWN)


def may_ask(session, pgn: Optional[str]) -> bool:
    """The coach has not yet been invited to ask which side the student played in this game."""
    return not _kept(session, game_key(pgn)).get("asked")


def sides(pgn: Optional[str]) -> str:
    white, black = players(pgn)
    if white and black:
        return f"{white} (White) – {black} (Black)"
    if white or black:
        return f"White {white or 'not named'}, Black {black or 'not named'}"
    return "the players are not named"


def block(pgn: Optional[str], who: Owner, ask: bool = False) -> str:
    """The turn's block: whose the game on the board is. "" when nothing is decided."""
    if who.verdict == "unknown":
        return ""
    white, _ = players(pgn)
    by_name = f", «{white}»" if white else ""
    if who.foreign:
        return (
            "## Whose game this is (decided by the server)\n"
            f"The game on the board is NOT the student's own: {sides(pgn)} — {who.why}. Whatever their message calls "
            "it («мою партию»), tell it as a game to learn from: name the sides by colour or by the players' names "
            f"(«белые», «чёрные»{by_name}) — never «ты», «твой», «у тебя», «тебе», «соперник», «сен», «сенің», \"you\", "
            "\"your\", \"your opponent\" for a side of it, and no «где ты ошибся». Do not mention this note."
        )
    if who.verdict == "saved":
        asking = (" Ask which side they played, once, in one short question at the very end of the answer — the "
                  "question is said to the student as you always talk to them («ты», not «вы»): «Кстати, ты сам играл "
                  "в этой партии? За кого?», \"By the way, did you play this game yourself — which side?\"."
                  if ask else " Do not ask again which side they played.")
        return (
            "## Whose game this is (decided by the server)\n"
            f"It is NOT known whether the student played the game on the board, or which side: {sides(pgn)} — "
            f"{who.why}. Whatever their message calls it («мою партию», «где я ошибся»), name the sides by colour or "
            f"by the players' names («белые», «чёрные»{by_name}) — never «ты», «твой», «у тебя», «тебе», «соперник», "
            "«сен», «сенің», \"you\", \"your\", \"your opponent\" for a side of it — until the student says which "
            f"side they played.{asking} Do not mention this note."
        )
    if who.color is None:
        return ""
    side, other = ("White", "Black") if who.color == chess.WHITE else ("Black", "White")
    return (
        "## Whose game this is (decided by the server)\n"
        f"The student played {side} in the game on the board ({who.why}): «ты», «твой», \"you\" mean {side}; {other} "
        "is the opponent."
    )
