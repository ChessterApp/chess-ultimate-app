"""The warm-up is a set of exactly N puzzles: each has its place, and after the last one it ends (18.11).

Tester's report of 17.11: the daily plan's card promised five puzzles — «solved five, then a sixth came, then a
seventh; nowhere is it shown which puzzle of the set this is, and there is no summary at the end». The set of 17.11
was only a queue (src/sessions.Session.puzzle_queue): once it ran dry, the puzzle panel's «Дальше» — it sends the
plain «Дай мне тактическую задачу» — was the programme's next task again, and the place of a puzzle in the set was
left to the model's counting.

The session now keeps the warm-up itself (``Session.warmup``, not serialized — as the queue it frames):

* its puzzles in their order — the place of a puzzle («Задача 2 из 5») is its index, read here and written by the
  server at the head of the answer (``place_line``), whoever put the puzzle up;
* which of them the board showed solved — the final position of the puzzle's solution reached on a board of the
  session (the page reports the board after every move; a move of the puzzle is checked by the page before it
  counts) — and which the system showed the solution of at the student's request (src/solution_guard.reveal). Since
  29.11 that is not the warm-up's own count: it is the session's record of tasks (src/tasks.py — up, solved, shown,
  left), the same one every other door of a task reads, and «where the student is» is asked of it and of the
  puzzle board, not of the position alone (a puzzle panel closed on the screen left the position where it was, so
  the warm-up thought the puzzle still being solved and «дальше» skipped it — tester 28.11);
* its end: the next request for a puzzle after the last one of the set — «дальше», the panel's button — sets no
  puzzle; the answer is the ending (``over_result``), with the count of solved ones when every puzzle of the set is
  accounted for (solved on the board, or its solution shown). A puzzle answered only in words, or skipped, leaves
  the count unknown: the server did not see the answer, so the coach says only that the warm-up of N is over. The
  ending also sets the board's own position again (``_close_actions``): the page leaves its puzzle mode, so the
  ending is seen and the puzzle panel's «Дальше» is not left to bring a sixth puzzle (the Android app, 18.11).

A request that names a theme, «любую», a new warm-up or anything else that lines up other puzzles drops the frame
(``Session.set_puzzle_queue``); so does a warm-up the student has left — its last puzzle no longer on the board and
put up more than ``END_TURNS`` of their messages ago. Outside a warm-up nothing changes.
"""

from __future__ import annotations

import re
import time
from typing import Optional

# The ending is said for a request that comes while the warm-up is still what the student is doing: its last puzzle
# is on the board (anywhere along its solution), or went up at most this many of their messages ago.
END_TURNS = 6
# A set of one puzzle is a puzzle, not a set: no place, no ending.
MIN_SET = 2
# The model's own get_puzzle call for words the system has just answered — the turn's puzzle step, the voice page's
# call (SYSTEM_CALLERS) — is the same request: the same words, within the same message of the student and this many
# seconds. It gets the same answer, not the next puzzle of the set and never a puzzle after the ending. Two calls of
# the system are two requests (the panel's «Дальше» pressed twice), whatever their words.
REPEAT_S = 30.0
SYSTEM_CALLERS = ("turn", "site")

_PLACE = {
    "ru": "Задача {n} из {of}.",
    "en": "Puzzle {n} of {of}.",
    "kk": "{n}-есеп, барлығы {of}.",
}
_OVER_COUNTED = {
    "ru": "Разминка окончена: решено {solved} из {of}.",
    "en": "The warm-up is over: {solved} of {of} solved.",
    "kk": "Жаттығу аяқталды: {of} есептің ішінен {solved} есеп шешілді.",
}
_PAUSED = {
    "ru": "Разминка прервана на задаче {n} из {of}.",
    "en": "The warm-up is paused at puzzle {n} of {of}.",
    "kk": "Жаттығу {of} есептің {n}-есебінде тоқтатылды.",
}
_TAIL = {
    "ru": "Разминка приостановлена на задаче {n} из {of} — напиши «дальше», чтобы вернуться к ней.",
    "en": "The warm-up is paused at puzzle {n} of {of} — say “next” to go back to it.",
    "kk": "Жаттығу {of} есептің {n}-есебінде тоқтатылды — оған оралу үшін «келесі» деп жаз.",
}
# A game against the coach started in the middle of a warm-up: «дальше» belongs to after the game (28.11).
_TAIL_GAME = {
    "ru": "Разминка приостановлена на задаче {n} из {of} — после партии напиши «дальше», чтобы вернуться к ней.",
    "en": "The warm-up is paused at puzzle {n} of {of} — after the game, say “next” to go back to it.",
    "kk": "Жаттығу {of} есептің {n}-есебінде тоқтатылды — партиядан кейін оған оралу үшін «келесі» деп жаз.",
}
_OVER = {
    "ru": "Разминка из {of} задач окончена.",
    "en": "The warm-up of {of} puzzles is over.",
    "kk": "{of} есептен тұратын жаттығу аяқталды.",
}


def _lang(language: Optional[str]) -> str:
    code = (language or "ru").lower()[:2]
    return "kk" if code in ("kk", "kz") else code if code in _PLACE else "ru"


def _key(fen: Optional[str]) -> str:
    """Pieces and side to move: what tells a position of a puzzle's line (clocks and en passant differ by source)."""
    from src.boards import line_key

    return line_key(fen)


def line_keys(fen: str, solution: list) -> list:
    """The positions of a puzzle from its start to the end of its solution (SAN or UCI moves), as keys; the keys up
    to the first move that does not fit."""
    from src.boards import puzzle_line_keys

    return puzzle_line_keys(fen, solution)


def start(session, puzzles: list) -> Optional[dict]:
    """A warm-up of *puzzles* begins: the first is the one going on the board, the rest are lined up. Returns the
    place of the first, or None when the set is too small to be one (the puzzles are lined up all the same)."""
    puzzles = [p for p in (puzzles or []) if isinstance(p, dict) and p.get("fen") and p.get("puzzle_id")]
    session.set_puzzle_queue(puzzles[1:], theme="")
    if len(puzzles) < MIN_SET:
        return None
    ids = [str(p["puzzle_id"]) for p in puzzles]
    session.set_warmup({
        "ids": ids,
        "lines": {str(p["puzzle_id"]): line_keys(p["fen"], p.get("solution") or []) for p in puzzles},
        # the puzzles themselves: one left unsolved for something else goes up again (``resume``, 26.11)
        "puzzles": {str(p["puzzle_id"]): p for p in puzzles},
        "at": 0,
        "up_turn": session.user_turns(),
        "over": False,
        "last": None,
    })
    return {"n": 1, "of": len(ids)}


def place_of(session, puzzle_id) -> Optional[dict]:
    """{"n", "of"} of *puzzle_id* in the session's warm-up, or None (no warm-up, not one of its puzzles)."""
    state = getattr(session, "warmup", None)
    if not state or str(puzzle_id) not in state["ids"]:
        return None
    return {"n": state["ids"].index(str(puzzle_id)) + 1, "of": len(state["ids"])}


def put_up(session, puzzle_id=None, fen: Optional[str] = None) -> None:
    """A puzzle went on the board (by its id, else by its position): when it is one of the warm-up's, the warm-up is
    at it now, and it and the ones before it leave the queue — the server's step, the model's own board_control
    set_puzzle and the voice tools alike."""
    state = getattr(session, "warmup", None)
    if not state:
        return
    pid = str(puzzle_id) if puzzle_id not in (None, "") else None
    if pid not in state["ids"]:
        pid = next((i for i in state["ids"] if fen and (state["lines"].get(i) or [None])[0] == _key(fen)), None)
    if pid is None:
        return
    at = state["ids"].index(pid)
    state["paused_said"] = False  # back at the warm-up: a later break is said again
    state["pause_told_at"] = None
    if at != state["at"]:
        state["at"] = at
        state["up_turn"] = session.user_turns()
    gone = set(state["ids"][:at + 1])
    session.trim_puzzle_queue(gone)


def _status(session, state, pid) -> Optional[str]:
    """The state of the warm-up's puzzle *pid* in the session's record of tasks — up, solved, shown, left — or None
    for one that has not been on a board yet."""
    from src import tasks

    return tasks.status_of(session, pid, (state.get("puzzles") or {}).get(pid, {}).get("fen"))


def resume(session) -> Optional[dict]:
    """The puzzle of the warm-up the student left unsolved — it went off its board while it was up: an example of a
    rule or a pasted game over it, a game against the coach, the puzzle panel closed — or None.

    «Разминка приостановлена на задаче 3 из 5: напиши «дальше», чтобы вернуться к ней» — and «дальше» brought puzzle 4
    of 5, the third left unsolved (tester 26.11): the next request took the next puzzle off the queue whatever had
    become of the one before. A puzzle still up is the student's to skip: «дальше» there goes on, as before. One that
    never reached a board — a locked board, a tool called with nothing applied — is not in the record and does not
    come back on every «дальше»."""
    from src import tasks

    state = getattr(session, "warmup", None)
    if not state or state.get("over"):
        return None
    pid = state["ids"][state["at"]]
    if _status(session, state, pid) != tasks.LEFT:
        return None
    return (state.get("puzzles") or {}).get(pid)


def _on_the_board(session, state) -> bool:
    """The puzzle the warm-up is at is on a puzzle board (solved or not): the student is at the warm-up."""
    from src import tasks

    pid = state["ids"][state["at"]]
    return tasks.on_board(session, pid, (state.get("puzzles") or {}).get(pid, {}).get("fen"))


def _alive(session, state) -> bool:
    return session.user_turns() - state["up_turn"] <= END_TURNS or _on_the_board(session, state)


def ending_due(session) -> bool:
    """The session's warm-up has shown its last puzzle and waits for its ending: the next «дальше» is about it. A
    warm-up the student has left is dropped here."""
    state = getattr(session, "warmup", None)
    if not state or state.get("over") or session.puzzle_queue:
        return False
    if not _alive(session, state):
        session.set_warmup(None)
        return False
    return True


def _request(session, words: Optional[str]) -> tuple:
    return " ".join((words or "").lower().split()), session.user_turns()


def remember(session, words: Optional[str], result: dict, caller: Optional[str] = None) -> dict:
    """*result* is what the warm-up answered the request *words* of *caller* with (a puzzle of the set with its
    place, or the ending): the model's call for the same request gets it again (``same_request``). Returns *result*."""
    state = getattr(session, "warmup", None)
    if state:
        state["last"] = {"request": _request(session, words), "at": time.monotonic(), "result": result,
                         "system": caller in SYSTEM_CALLERS}
    return result


def same_request(session, words: Optional[str], caller: Optional[str] = None) -> Optional[dict]:
    """What the warm-up has already answered this very request with, when *caller* is the model asking again for
    words the system answered — or anyone asking again right after the ending; None otherwise."""
    last = (getattr(session, "warmup", None) or {}).get("last")
    if not last or last["request"] != _request(session, words) or time.monotonic() - last["at"] > REPEAT_S:
        return None
    if last["result"].get("warmup_over") and not (caller in SYSTEM_CALLERS and last["system"]):
        return last["result"]   # the ending moves nothing: said again, it is still the ending
    return last["result"] if last["system"] and caller not in SYSTEM_CALLERS else None


def over_result(session, words: Optional[str], caller: Optional[str] = None) -> Optional[dict]:
    """The ending of the session's warm-up for a plain request for the next puzzle — a get_puzzle-shaped result with
    no puzzle — or None: no warm-up, puzzles of it still lined up, or one the student has left. Once the ending is
    said the next request goes on as any other (``same_request`` answers the same one arriving again)."""
    state = getattr(session, "warmup", None)
    if not state:
        return None
    if state.get("over"):
        session.set_warmup(None)
        return None
    if not ending_due(session):
        return None
    board = session.active_board() if getattr(session, "boards", None) else None
    from src import tasks

    tasks.saved(session, board)   # the last puzzle's final position, if the board's save has not said it yet
    result = _result(session, state, _close_actions(state, board))
    state["over"] = True
    return remember(session, words, result, caller)


def _close_actions(state: dict, board) -> list:
    """The puzzle mode ends with the warm-up (tester, 18.11): the board's own position set again (``set_fen``) —
    the site and the app leave their puzzle panel on it, so the ending is what the student sees, and the panel's
    «Дальше», still on the solved fifth puzzle, is not there to bring a sixth one.

    The Android app hid the ending behind that panel: at its smallest the sheet shows the panel instead of the coach's
    last line, the ending changed nothing on the board, and «Дальше» pressed once more — the warm-up over by then —
    was the programme's next task: «после пятой нажал "Дальше" и пришла шестая», «итога разминки нет».

    Only while the board shows a position of one of the warm-up's puzzles: a board the student has put something
    else on (a game in its tab) is left alone."""
    if board is None or getattr(board, "kind", None) == "game":
        return []
    key = _key(getattr(board, "fen", None))
    if not any(key in keys for keys in state["lines"].values()):
        return []
    return [{"type": "set_fen", "fen": board.fen}]


def _result(session, state: dict, actions: Optional[list] = None) -> dict:
    from src import tasks

    total = len(state["ids"])
    states = [_status(session, state, pid) for pid in state["ids"]]
    shown = states.count(tasks.SHOWN)
    solved = states.count(tasks.SOLVED)
    known = solved + shown == total
    if known:
        facts = (f"{solved} of {total} solved"
                 + (f"; the solution of the other {shown} was shown at the student's request" if shown else "")
                 + " — these exact numbers, counted by the system on the board")
    else:
        facts = (f"the warm-up of {total} puzzles is finished. The system did not see every answer (a puzzle "
                 "answered in words or skipped leaves no trace on the board): do NOT say how many were solved, "
                 "and do not guess")
    return {
        "warmup_over": True,
        "source": "warmup",
        "count": total,
        "solved": solved if known else None,
        "solution_shown": shown if known else None,
        "solved_on_board": solved,
        "puzzles": [],
        # No puzzle: at most the board's own position set again, which closes the puzzle panel (_close_actions).
        "board_actions": list(actions or []),
        "note": (
            f"The WARM-UP is OVER: the student asked for the next puzzle after the last one of the set of {total}. "
            "NO new puzzle was put on the board (the system closed the puzzle mode; the last position stays) — do "
            "not call get_puzzle or board_control now and set none yourself. Tell the student the warm-up is over: "
            f"{facts}. Then offer, in one or two short sentences, what they can do next — only what exists: go on "
            "with the puzzles of their own programme (the words «дай задачу» now give the programme's next task), "
            "another warm-up («ещё разминку»), a game against you, or a review of one of their games. No list, no "
            "new buttons."
        ),
    }


def place_line(place: Optional[dict], language: Optional[str]) -> str:
    """«Задача 2 из 5.» in the student's language — the server's own line at the head of the answer."""
    if not isinstance(place, dict) or not place.get("n") or not place.get("of"):
        return ""
    return _PLACE[_lang(language)].format(n=int(place["n"]), of=int(place["of"]))


def over_line(result: Optional[dict], language: Optional[str]) -> str:
    """«Разминка окончена: решено 4 из 5.» — or, when the count is not known, «Разминка из 5 задач окончена.»"""
    if not isinstance(result, dict) or not result.get("warmup_over"):
        return ""
    of = int(result.get("count") or 0)
    if result.get("solved") is None:
        return _OVER[_lang(language)].format(of=of)
    return _OVER_COUNTED[_lang(language)].format(solved=int(result["solved"]), of=of)


def lead_line(result: Optional[dict], language: Optional[str]) -> str:
    """The line the server writes at the head of the answer for a get_puzzle result of a warm-up: the place of the
    puzzle put up, or the ending. "" for any other result."""
    if not isinstance(result, dict):
        return ""
    return over_line(result, language) or place_line(result.get("place"), language)


class PlaceEcho:
    """The model's own repetition of the place the server has just written at the head of the answer — «Задача 1 из
    5.» and then «1 из 5.», «Разминка: 1 из 5», "Puzzle 1 of 5." — taken off the head of what the model says.

    The turn's block tells the model the line is there and not to write it again; it did all the same (live runs
    28–29.11: «Задача 1 из 5. 1 из 5. Это разминка…», «Задача 1 из 5. Разминка: 1 из 5 Ход белых…»). The server wrote
    the line, so the server takes its double off — the first ``HOLD`` characters of the answer are held until it is
    clear whether they are one."""

    HOLD = 48

    def __init__(self, place: dict):
        n, of = int(place["n"]), int(place["of"])
        label = r"(?:задача|задание|разминка|puzzle|warm-?up|есеп|жаттығу)"
        self._head = re.compile(
            rf"^\s*(?:\*\*)?\s*(?:{label}\s*[:—–-]?\s*)*(?:№\s*)?"
            rf"(?:{n}\s*(?:из|of|/)\s*{of}(?!\d)|{n}\s*-\s*есеп(?:\s*,\s*барлығы\s*{of}(?!\d))?)"
            rf"\s*[.:!—–-]*\s*(?:\*\*)?\s*[.:!—–-]*\s*", re.IGNORECASE)
        self._held = ""
        self._done = False

    def strip(self, text: Optional[str]) -> str:
        """*text* — an answer in one piece — without the place at its head."""
        text = text or ""
        m = self._head.match(text)
        return text[m.end():] if m else text

    def feed(self, text: str) -> str:
        """The next piece of the streamed answer: what of it may go out now."""
        if self._done:
            return text
        self._held += text or ""
        if len(self._held.lstrip()) < self.HOLD:
            return ""
        return self.flush()

    def flush(self) -> str:
        """The answer ended (or enough of it came): what was held, without the place at its head."""
        if self._done:
            return ""
        self._done = True
        held, self._held = self._held, ""
        return self.strip(held)


def place_note(place: dict) -> str:
    """What the model is told about the place (English, for the tool result)."""
    n, of = int(place["n"]), int(place["of"])
    last = (" It is the LAST puzzle of the warm-up: when it is solved or given up, the next «дальше» ends the "
            "warm-up — the system says so and sets no further puzzle; do not promise another one." if n == of else "")
    return f"It is puzzle {n} of {of} of the warm-up — the system counts, never count the puzzles yourself.{last}"


def say_place(place: dict) -> str:
    """For a model that reads the tool result itself (a voice coach, its own get_puzzle call): the place is said
    first, in the student's language, with the server's numbers."""
    return ("Tell the student the place of this puzzle FIRST, in their language, with exactly these numbers: "
            f"«{place_line(place, 'ru')}» / \"{place_line(place, 'en')}\" / «{place_line(place, 'kk')}».")


def paused(session, game_in_message: bool = False) -> Optional[dict]:
    """The student turned to something else in the middle of a warm-up — a game pasted into the message or onto the
    board, another position, a game against the coach: {"n", "of"} of the puzzle it stopped at until the break is said
    (``note_paused_said``; a puzzle of the warm-up put up again clears the mark), else None. It ended without a word before (open since 20.11): the puzzle
    panel was gone, the next «дальше» could bring its next puzzle or, a few messages later, the programme's task.

    Not a break: a turn on the warm-up's own positions (anywhere along a puzzle's solution), a warm-up over."""
    state = getattr(session, "warmup", None)
    if state and state.get("pause_told_at") is not None:
        # The break was the coach's own to say last turn (``left_for``): said — nothing more; not said — the server
        # says it now, as before.
        state["pause_told_at"] = None
        if not _said_last(session):
            state["paused_said"] = False
    if not state or state.get("over") or state.get("paused_said"):
        return None
    if _on_its_own(session, state) and not game_in_message:
        return None
    return {"n": state["at"] + 1, "of": len(state["ids"])}


def _on_its_own(session, state: dict) -> bool:
    """The board in front of the student is a puzzle board holding one of the warm-up's puzzles (anywhere along its
    solution, solved or not). A board that merely shows such a position is not one: the student closed the puzzle
    panel, or the ending set the position as their own (``_close_actions``)."""
    board = session.active_board() if getattr(session, "boards", None) else None
    pz = getattr(board, "puzzle", None) or {}
    if board is None or getattr(board, "kind", None) != "puzzle" or not pz.get("fen"):
        return False
    start = _key(pz["fen"])
    return any(keys and keys[0] == start for keys in state["lines"].values())


_WARMUP_WORD = re.compile(r"разминк|warm[\s-]?up|жаттығу|бой\s+жаз", re.IGNORECASE)


def _said_last(session) -> bool:
    """The coach's last message speaks of the warm-up."""
    last = next((m for m in reversed(getattr(session, "messages", None) or []) if getattr(m, "role", "") == "assistant"), None)
    return bool(last is not None and _WARMUP_WORD.search(getattr(last, "content", "") or ""))


def left_for(session, result) -> None:
    """A tool's *result* is about to replace the warm-up's puzzle on the board with a position of its own — an example
    of a topic, a lesson's diagram (its ``board_actions`` set a position that is not a puzzle of the warm-up). The
    break happens in THIS turn, so it is said in this turn: the result carries the note and the coach ends its answer
    with the place. Until 25.11 the server's line came at the head of the NEXT answer — «Разминка прервана на задаче 4
    из 5» over a question asked three messages after the student had left (tester 25.11). The next turn checks that
    the coach did say it (``paused``)."""
    state = getattr(session, "warmup", None) if session is not None else None
    actions = result.get("board_actions") if isinstance(result, dict) else None
    if not state or state.get("over") or state.get("paused_said") or not isinstance(actions, list):
        return
    setting = [a for a in actions if isinstance(a, dict) and a.get("type") in ("set_fen", "load_pgn", "set_puzzle")]
    if not setting or not _on_its_own(session, state):
        return
    firsts = {keys[0] for keys in state["lines"].values() if keys}
    if any(str(a.get("puzzle_id")) in state["ids"] or (a.get("fen") and _key(a["fen"]) in firsts) for a in setting):
        return  # a puzzle of the warm-up itself
    place = {"n": state["at"] + 1, "of": len(state["ids"])}
    state["paused_said"] = True
    state["pause_told_at"] = session.user_turns()
    set_tail(session, place, unless_said=True)  # the text turn's net: the server says it if the coach does not
    result["warmup_note"] = (
        f"[Warm-up paused] This position replaces puzzle {place['n']} of {place['of']} of the student's warm-up on "
        "the board. End your answer with one short sentence, in the student's language, that the warm-up is paused "
        f"at puzzle {place['n']} of {place['of']} and that «дальше» brings it back — exactly these numbers, never "
        "your own count.")


def set_tail(session, place: Optional[dict], unless_said: bool = False, game: bool = False) -> None:
    """The break is the server's to say at the END of this turn's answer (``tail_line``). *unless_said*: the coach was
    asked to say it itself (a tool's note, which a voice coach follows too) — the server's line is then the net.
    *game*: the break is a game against the coach — «дальше» is for after it."""
    state = getattr(session, "warmup", None)
    if state and isinstance(place, dict):
        state["tail"] = {"n": int(place["n"]), "of": int(place["of"]), "unless_said": bool(unless_said),
                         "turn": session.user_turns(), "game": bool(game)}
        # the promise «дальше brings it back» is made now: the warm-up lives END_TURNS messages from here
        state["up_turn"] = session.user_turns()


def left_in_turn(session) -> None:
    """The turn is ending and the board in front of the student is not the warm-up's puzzle any more, with the break
    not said yet: whatever replaced the puzzle in this turn — the coach's own board_control, a tool with no note of
    its own, anything to come — the server ends this answer with the break (``tail_line``).

    The break of a tool that puts an example up was that tool's own to note (``left_for``, in get_topic and
    get_lesson only): a position the coach set with board_control went unsaid until the next turn, and a «дальше»
    in between found a warm-up that did not know it had been left. One rule at the place every door ends — the end
    of the turn — instead of a note at each door."""
    state = getattr(session, "warmup", None)
    if not state or state.get("over") or state.get("paused_said") or state.get("tail"):
        return
    if _on_its_own(session, state):
        return
    set_tail(session, {"n": state["at"] + 1, "of": len(state["ids"])}, unless_said=True)


def tail_line(session, answer: Optional[str], language: Optional[str]) -> str:
    """The server's closing line of the answer that has just been written, when a break of the warm-up is due in it:
    «Разминка приостановлена на задаче 3 из 5 — напиши «дальше», чтобы вернуться к ней.» "" otherwise.

    Until 26.11 the break was the first line of the answer — «Разминка прервана на задаче 4 из 5» over the review of a
    scoresheet the student had just sent (tester 26.11: «опять появилась в начале ответа на совсем другой вопрос»).
    The answer is about what the student brought; the warm-up is the afterword."""
    state = getattr(session, "warmup", None)
    tail = state.get("tail") if state else None
    if not tail:
        return ""
    state["tail"] = None
    if state.get("over") or tail.get("turn") != session.user_turns():
        return ""
    state["paused_said"] = True
    state["pause_told_at"] = None
    if tail.get("unless_said") and _WARMUP_WORD.search(answer or ""):
        return ""
    return (_TAIL_GAME if tail.get("game") else _TAIL)[_lang(language)].format(n=tail["n"], of=tail["of"])


def left_for_game(session, in_turn: bool = True) -> Optional[dict]:
    """A game against the coach starts in the middle of a warm-up: {"n", "of"} of the puzzle it stops at, said NOW,
    or None (no warm-up on, over, or its break already said).

    Until 28.11 the break was found only by the next chat turn (``paused``) — and the next turn after a game is its
    review: «Разминка приостановлена на задаче 2 из 5 — напиши «дальше»…» closed the review of the game just played
    (tester 28.11: «к разбору это не относится, а ребёнок может решить, что это часть разбора»). A game started from
    a chat turn (*in_turn*: «давай сыграем») gets the server's line at the end of that turn's answer; one started by
    the site's button has no answer to end — the caller returns the place and the screen says it as the game opens."""
    state = getattr(session, "warmup", None) if session is not None else None
    if not state or state.get("over") or state.get("paused_said"):
        return None
    place = {"n": state["at"] + 1, "of": len(state["ids"])}
    state["paused_said"] = True
    state["pause_told_at"] = None
    state["up_turn"] = session.user_turns()
    if in_turn:
        set_tail(session, place, game=True)
    return place


def note_paused_said(session) -> None:
    """The break was said (``paused``): not again until the student is back at the warm-up."""
    state = getattr(session, "warmup", None)
    if state:
        state["paused_said"] = True


def paused_line(place: Optional[dict], language: Optional[str]) -> str:
    """«Разминка прервана на задаче 3 из 5.» — the server's own line at the head of the answer."""
    if not isinstance(place, dict) or not place.get("n") or not place.get("of"):
        return ""
    return _PAUSED[_lang(language)].format(n=int(place["n"]), of=int(place["of"]))


def paused_note(place: dict) -> str:
    """What the model is told about the break (English, for the turn's block)."""
    n, of = int(place["n"]), int(place["of"])
    return (f"[Warm-up paused] The student left the warm-up at puzzle {n} of {of} for what they bring now. Answer "
            "what they bring now and do NOT speak of the warm-up, its puzzles or «дальше» at all: the system adds its "
            "own closing line about the pause after your answer.")
