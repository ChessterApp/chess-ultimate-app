"""Every task the session has put on a board — one record, whoever put it there (29.11, docs/adr/0006).

A task reaches the student's board through many doors: the request for a puzzle in words (the turn's own step, or the
model's get_puzzle call), a lesson opened with its first task (get_lesson), the model's own board_control set_puzzle,
a warm-up, the queue of «дай три задачи», the voice tools. Until 29.11 each door kept its own books — the session's
list of puzzle ids (written by get_puzzle only), the warm-up's sets of solved and shown puzzles, its «left» mark — and
a task that came in by one door was a stranger at the next: the lesson «Слон» put its first task up, the student solved
it, pressed «Дальше», and get_puzzle — which had never seen that task — put it up again as «the first task of the set»
(tester 28.11). The books also asked the board where the student was («does it show a position of the puzzle?»), so a
puzzle panel closed on the screen was a puzzle still being solved for the server, and «дальше» skipped it.

One record now, kept on the session and written at the two places every door passes:

* ``went_up`` — a ``set_puzzle`` applied to a board (Session.apply_board_actions; the voice tools' board sync);
* ``saved`` — a board saved (Session.save_board: the page's report after every move, the turn's own position, a tool).

A task is known by its POSITION (pieces and side to move — ``boards.line_key`` of its start), so the door that brings
it need not name it; its id, when a door gives one, is kept with it. It is in one state:

* ``up``      on a puzzle board, not solved yet;
* ``solved``  the board reached the end of its solution — read off the position the page saves, for every task, not
              a warm-up's only;
* ``shown``   the system showed its solution at the student's request (src/solution_guard.reveal);
* ``left``    off its board unsolved — another position or game replaced it, a game against the coach began, the
              student closed the puzzle panel.

What the screen shows the server learns from the screen (``reconcile``): the clients of 29.11 send their mode with
every question, and save the board when the puzzle panel is closed. A client older than that says nothing, and the
record is what the board's saves make of it — as before.
"""

from __future__ import annotations

import logging
import re
from typing import Optional

logger = logging.getLogger(__name__)

UP, SOLVED, SHOWN, LEFT = "up", "solved", "shown", "left"


def key_of(fen: Optional[str]) -> str:
    from src.boards import line_key

    return line_key(fen)


def _record(session) -> dict:
    record = getattr(session, "_tasks", None)
    return record if isinstance(record, dict) else {}


def _end_key(fen: str, solution) -> Optional[str]:
    """The key of the position after the last move of the solution, or None when the solution cannot be played."""
    from src.boards import puzzle_line_keys

    keys = puzzle_line_keys(fen, solution or [])
    return keys[-1] if len(keys) > 1 and len(keys) == len(solution or []) + 1 else None


def find(session, puzzle_id=None, fen: Optional[str] = None) -> Optional[dict]:
    """The session's task with this position, else with this id; None for one that never went up."""
    record = _record(session)
    entry = record.get(key_of(fen)) if fen else None
    if entry is None and puzzle_id not in (None, ""):
        entry = next((e for e in record.values() if e.get("puzzle_id") == str(puzzle_id)), None)
    return entry


def status_of(session, puzzle_id=None, fen: Optional[str] = None) -> Optional[str]:
    entry = find(session, puzzle_id, fen)
    return entry["status"] if entry else None


def named(session, words: Optional[str]) -> Optional[dict]:
    """The session's task whose id the student's words name — «Дай мне задачу 00sHx ещё раз», the puzzle card's
    «Решить» in the app — or None. Only a task that has been on a board of this session: its position and solution
    are the record's, so the very same task goes up again."""
    text = words or ""
    if not text.strip():
        return None
    found = [e for e in _record(session).values()
             if e.get("puzzle_id") and re.search(rf"(?<![\w:-]){re.escape(e['puzzle_id'])}(?![\w:-])", text)]
    return max(found, key=lambda e: len(e["puzzle_id"])) if found else None


def went_up(session, board, action: dict) -> Optional[dict]:
    """A puzzle went on *board* (the ``set_puzzle`` *action*, already applied): it is ``up``; the unsolved task it
    replaced there is ``left``."""
    fen = (action or {}).get("fen")
    if not fen or board is None:
        return None
    record = _record(session)
    key = key_of(fen)
    for other in record.values():
        if other.get("board") == board.id and other["status"] == UP and other["key"] != key:
            other["status"] = LEFT
    solution = list(action.get("solution") or [])
    entry = record.get(key) or {"key": key, "times": 0}
    pid = action.get("puzzle_id")
    entry.update({
        "puzzle_id": str(pid) if pid not in (None, "") else entry.get("puzzle_id"),
        "fen": fen,
        "solution": solution,
        "end": _end_key(fen, solution),
        "status": UP,
        "board": board.id,
        "turn": session.user_turns(),
        "times": int(entry.get("times") or 0) + 1,
    })
    record[key] = entry
    return entry


def _held(board) -> Optional[str]:
    """The key of the task *board* holds as a puzzle, or None (a study board, a game)."""
    pz = getattr(board, "puzzle", None) or {}
    if getattr(board, "kind", None) != "puzzle" or not pz.get("fen"):
        return None
    return key_of(pz["fen"])


def saved(session, board) -> None:
    """*board* was saved. The task it holds is ``solved`` once the board shows the end of its solution (and the
    solution was not shown); a task that was up on it and is not what it holds any more is ``left``."""
    if board is None:
        return
    record = _record(session)
    held = _held(board)
    if held and held not in record:
        # A puzzle on a board the record never saw go up: a session read back from the database after a restart.
        went_up(session, board, getattr(board, "puzzle", None) or {})
    for entry in record.values():
        if entry.get("board") != board.id:
            continue
        if entry["key"] == held:
            if entry["status"] in (UP, LEFT) and entry.get("end") and key_of(board.fen) == entry["end"]:
                entry["status"] = SOLVED
                _credit(session, entry)
        elif entry["status"] == UP:
            entry["status"] = LEFT


def late_save(session, board, fen: Optional[str]) -> bool:
    """*fen* — a position the page saves to *board* — belongs to a task the board no longer holds: a save sent while
    that task was up and arriving after the next one went up, not a position the student has set.

    The page saves the board 700 ms after every change, and a client before 29.11 saves the server's own positions
    back as well. Such a save of the previous puzzle's position, landing after «Дальше» had put the next puzzle up,
    turned the board into a plain position (the new puzzle gone for the server, its panel still on the screen).
    Only while the board holds a puzzle that went up later than the task the position is of."""
    held = _record(session).get(_held(board) or "")
    if held is None or not fen:
        return False
    from src.boards import puzzle_line_keys

    key = key_of(fen)
    if key in puzzle_line_keys(held["fen"], held.get("solution") or []):
        return False
    for entry in _record(session).values():
        if entry is held or entry.get("board") != board.id or int(entry.get("turn") or 0) > int(held.get("turn") or 0):
            continue
        if key in puzzle_line_keys(entry["fen"], entry.get("solution") or []):
            return True
    return False


def _credit(session, entry: dict) -> None:
    """The task was solved on the board: when it is a task of a site's lesson, it is solved in the lesson too
    (src/lesson_credit.py — the row the lesson page writes). Once for a task; never for one whose solution was shown."""
    if entry.get("credited") or not entry.get("puzzle_id"):
        return
    try:
        from src import lesson_credit

        if lesson_credit.solved_in_background(getattr(session, "user_id", None), entry["puzzle_id"]):
            entry["credited"] = True
    except Exception:  # noqa: BLE001 — bookkeeping never breaks a save
        logger.debug("lesson credit failed", exc_info=True)


def revealed(session, board) -> None:
    """The system showed the solution of the puzzle on *board*: not one the student solved."""
    entry = _record(session).get(_held(board) or "")
    if entry and entry["status"] != SOLVED:
        entry["status"] = SHOWN


def left_here(session, board) -> Optional[dict]:
    """The task the student left unsolved whose position *board* still shows — its start or a position along its
    solution — on a board that is no puzzle's any more (the panel closed with ✕: ``reconcile``), or None.

    A task left is a task to come back to («напиши „дальше“, чтобы вернуться к ней»): its solution stays the
    student's to find. Until 04.12 the board became «their own position, no solution to guard», and the chip that
    appears right there — «Оцени позицию» — had the coach write «20...Кb3 создаёт вилку на слона c1 и ладью a1» with
    the arrows of a warm-up's first task (tester 04.12)."""
    if board is None or getattr(board, "kind", None) in ("game", "puzzle") or not getattr(board, "fen", None):
        return None
    from src.boards import puzzle_line_keys

    now = key_of(board.fen)
    for entry in _record(session).values():
        if entry.get("status") != LEFT or not entry.get("solution"):
            continue
        keys = puzzle_line_keys(entry.get("fen"), entry.get("solution"))
        if now in keys[:-1]:  # the last key is the solved position: nothing left to find there
            return entry
    return None


def shown_left(session, entry: Optional[dict]) -> None:
    """The student asked for the solution of the task they had left: it is ``shown`` — told now, not theirs to solve."""
    if entry and entry.get("status") == LEFT:
        entry["status"] = SHOWN


def left_all(session) -> list:
    """Every task still up is left unsolved — a game against the coach begins, the screen is the game's now. The
    tasks that were up."""
    was = [e for e in _record(session).values() if e["status"] == UP]
    for entry in was:
        entry["status"] = LEFT
    return was


def holder(session, entry: Optional[dict]):
    """The puzzle board that holds *entry* now, or None: off every board, or on a board that is not a puzzle's any
    more (the student closed the panel, a position replaced it)."""
    if not entry:
        return None
    return next((b for b in getattr(session, "boards", None) or [] if _held(b) == entry["key"]), None)


def on_board(session, puzzle_id=None, fen: Optional[str] = None) -> bool:
    return holder(session, find(session, puzzle_id, fen)) is not None


def seen_ids(session) -> set:
    return {e["puzzle_id"] for e in _record(session).values() if e.get("puzzle_id")}


def seen_keys(session) -> dict:
    """Position → the id the task there went up with (None when its door gave none)."""
    return {key: entry.get("puzzle_id") for key, entry in _record(session).items()}


def reconcile(session, board, screen: Optional[dict]) -> Optional[str]:
    """What the screen shows, told by the screen with the question (``CoachChatRequest.screen``), against the record:

    * the panel is closed (any mode but ``puzzle``) while *board* is still a puzzle's — the student left it: the
      board is their own position now (``closed``);
    * the panel says solved before the board's save has arrived (the press that beats the 700 ms) — ``solved``;
    * the panel shows a task the board no longer holds (a card's «Решить» puts an old puzzle up on the page alone) —
      the board is that puzzle again (``reopened``).

    Returns what it changed, or None. A client that sends no ``screen`` changes nothing."""
    if not isinstance(screen, dict) or board is None or getattr(board, "kind", None) == "game":
        return None
    mode = screen.get("mode")
    held = _held(board)
    if mode != "puzzle":
        if held is None or mode not in ("explore", "moments", "viewer", "play"):
            return None
        board.set_fen(board.fen)        # the same position, the student's own: no puzzle, no solution to guard
        session.save_board(board)       # → ``saved``: the task is left
        return "closed"
    shown = screen.get("puzzle") if isinstance(screen.get("puzzle"), dict) else {}
    key = key_of(shown.get("fen")) if shown.get("fen") else None
    if not key:
        return None
    entry = _record(session).get(key)
    if entry is None:
        return None
    if held != key:
        board.apply_action({"type": "set_puzzle", "fen": entry["fen"], "solution": entry["solution"],
                            **({"puzzle_id": entry["puzzle_id"]} if entry.get("puzzle_id") else {})})
        went_up(session, board, {"fen": entry["fen"], "solution": entry["solution"], "puzzle_id": entry.get("puzzle_id")})
        session.save_board(board)
        return "reopened"
    if entry["status"] == LEFT:
        entry["status"] = UP
    if shown.get("solved") and entry["status"] == UP:
        entry["status"] = SOLVED
        _credit(session, entry)
        return "solved"
    return None
