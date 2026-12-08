"""Session management for chess coaching.

Sessions track conversation messages and current board state, scoped by user ID
(Clerk user_id from request header). An in-memory dict is the hot cache; when a
:class:`SessionPersistence` backend is configured, writes are mirrored to
Supabase and cache misses lazy-load from it so conversations survive a Hermes
restart. With no backend configured everything runs pure in-memory as before.
"""

import json
import logging
import time
import uuid
from typing import Optional

import chess
from pydantic import BaseModel, Field, PrivateAttr

from src.boards import Board, board_from_row, new_board
from src.session_persistence import SessionLoadError, SessionPersistence

logger = logging.getLogger(__name__)


# How far a client's own time stamp may be from the server's and still be used (a wrong device clock, 28.10).
CLIENT_TS_SKEW_S = 600.0

# Told after every board save — a game move, a takeback, a loaded game, a position or puzzle put up (plan 31.10
# P7b: src/engine_precompute.py analyses the new position while the student thinks). listener(session, board); it
# must return at once and never raise into the save. Sessions themselves know nothing of the engine.
_board_listeners: list = []


def on_board_change(listener) -> None:
    """Register *listener(session, board)* for every board save (once per listener)."""
    if listener not in _board_listeners:
        _board_listeners.append(listener)


def _board_changed(session, board) -> None:
    for listener in list(_board_listeners):
        try:
            listener(session, board)
        except Exception:  # noqa: BLE001 — a listener never breaks a save
            logger.debug("board listener failed", exc_info=True)


def _activity(session) -> float:
    """When the session was last used: its last message, else its creation (the list's order)."""
    last = session.messages[-1].timestamp if session.messages else None
    return float(last if last is not None else (session.created_at or 0))


def _stored_time(*values) -> Optional[float]:
    """The first of *values* that reads as a time (epoch seconds or an ISO string from Supabase), else None.
    A session reloaded after a restart got the load time on every message (seam audit 28.10): the session
    list then showed one time for all and lost its «latest activity» order."""
    from datetime import datetime, timezone

    for value in values:
        if isinstance(value, (int, float)) and not isinstance(value, bool) and value > 0:
            return float(value)
        if isinstance(value, str) and value.strip():
            try:
                stamp = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
            except ValueError:
                continue
            if stamp.tzinfo is None:
                stamp = stamp.replace(tzinfo=timezone.utc)
            return stamp.timestamp()
    return None


class SessionMessage(BaseModel):
    role: str
    content: str
    timestamp: float = Field(default_factory=time.time)
    source: str = "text"


class Session(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    user_id: str
    title: str = ""
    created_at: float = Field(default_factory=time.time)
    messages: list[SessionMessage] = Field(default_factory=list)
    # FEN of the active board — kept for every caller that reads it; boards
    # below are the source of truth and this mirrors the active one.
    board_state: str = chess.STARTING_FEN
    boards: list[Board] = Field(default_factory=list)
    active_board_id: Optional[str] = None

    # Optional write-through backend. Not part of the serialized model.
    _persistence: Optional[SessionPersistence] = PrivateAttr(default=None)
    # The student's position this turn when it must stay on the board (they ask
    # about it, or a game is on): tools then explain without replacing it — on
    # production (2026-10-06) get_topic/get_lesson put an example over the
    # student's puzzle and the coach solved the example. Not serialized.
    _board_lock: Optional[str] = PrivateAttr(default=None)
    # A strict lock (the question points at this board: «здесь», «эту задачу», «первый ход», a move,
    # a live game) keeps every position off the board; a plain one (the words only touch on a move
    # or a puzzle) keeps off the examples of get_topic/get_lesson, while a puzzle or a position the
    # coach puts up on purpose goes on — «Есть задачка на мат в два?» asks for one (2026-10-09).
    _board_lock_strict: bool = PrivateAttr(default=False)
    _board_lock_reason: Optional[str] = PrivateAttr(default=None)
    # The puzzles this session has already put up (get_puzzle), so «ещё задачу» never repeats one: on
    # production (Asan, 20.10) every «Ещё задачу» brought task 1 of the same set again — the exclusion
    # relied on the model passing exclude_ids, which it did not. Not serialized (an old session after a
    # restart may repeat once; the puzzle on a board is always excluded).
    _puzzles_shown: list = PrivateAttr(default_factory=list)
    # Positions verified sources of this conversation brought (an opening line, a lesson, a puzzle, a game): the model's
    # own set_fen of an opening-sized position goes up only if it is one of them (src/board_truth.INVENTED_NOTE).
    _verified_positions: set = PrivateAttr(default_factory=set)
    # «Дай три задачи»: the tasks lined up after the one on the board, and the theme the student last
    # asked for — «дальше» / «ещё задачу» continue them on the server, not on the model's goodwill (21.10).
    _puzzle_queue: list = PrivateAttr(default_factory=list)
    _last_puzzle_theme: Optional[str] = PrivateAttr(default=None)
    # The warm-up the queue belongs to, when it is one (src/warmup.py, 18.11): its puzzles in their order, the one
    # put up last, which were solved on the board and which had their solution shown. Not serialized, as the queue.
    _warmup: Optional[dict] = PrivateAttr(default=None)
    # Every task that went on a board of this session, by its position, with its state — up, solved, shown, left
    # (src/tasks.py, 29.11): the one record every door writes to and reads. Not serialized, as the queue.
    _tasks: dict = PrivateAttr(default_factory=dict)
    # A Chess.com game link the site did not give by itself: {"url", "turn"} — the student is being asked for the
    # username of one of its players (src/tools/game_url.remember_link, src/server._link_prestep).
    _pending_link: Optional[dict] = PrivateAttr(default=None)
    # What the chat settled about a finished game on the board, by the game's moves: the side the student said they
    # played, and that the coach was invited to ask it (src/board_game_owner.py, 08.12).
    _board_game_sides: dict = PrivateAttr(default_factory=dict)
    # The state last written to the database (``persist_state``), as JSON: written again only when it changed.
    _state_saved: Optional[str] = PrivateAttr(default=None)
    # The number of the student's messages when a database tool (search_master_games, get_game_pgn,
    # find_games_by_position) last ran: the next turns keep those tools — «загрузи вторую» after a search
    # (src/tool_selector.game_context_tools, review 03.11). Not serialized: after a restart the messages and the
    # board's twic_game_id carry it.
    _game_tools_at: Optional[int] = PrivateAttr(default=None)
    # What the database tools said on the recent turns, as (turn, tool, found / empty / error): «в прошлый раз поиск
    # ничего не нашёл» is judged against it (src/answer_check_db.py, verification 04.11). Not serialized either.
    _db_history: list = PrivateAttr(default_factory=list)
    # The games of the last search that found several (in the tool's order), the turn it ran and the game loaded
    # last: «загрузи третью из списка» / «а следующую?» (src/game_list_ref.py, live run 04.11). Not serialized.
    _db_list: list = PrivateAttr(default_factory=list)
    _db_list_at: Optional[int] = PrivateAttr(default=None)
    _db_loaded_id: Optional[object] = PrivateAttr(default=None)

    def user_turns(self) -> int:
        return sum(1 for m in self.messages if m.role == "user")

    def note_game_tools(self) -> None:
        """A database tool ran in this turn."""
        self._game_tools_at = self.user_turns()

    def note_db_result(self, tool: str, status: str) -> None:
        """A database tool of this turn came back *status*."""
        self._db_history = (self._db_history + [(self.user_turns(), tool, status)])[-20:]

    def note_db_tool(self, tool: str, args, result) -> None:
        """The games a search found, in the order it returned them, and the game get_game_pgn loaded: «загрузи
        третью из списка», «а следующую?» on a later turn (src/game_list_ref.py, live run 04.11)."""
        import json as _json

        try:
            data = _json.loads(result) if isinstance(result, str) else result
        except (TypeError, ValueError):
            return
        if tool == "search_master_games":
            games = data.get("games") if isinstance(data, dict) else data
            games = [g for g in (games or []) if isinstance(g, dict) and g.get("id") is not None]
            if len(games) >= 2:
                keep = ("id", "white_name", "black_name", "date", "event", "result")
                self._db_list = [{k: g.get(k) for k in keep} for g in games[:50]]
                self._db_list_at = self.user_turns()
                self._db_loaded_id = None
        elif tool == "get_game_pgn" and isinstance(data, dict) and data.get("pgn"):
            gid = data.get("id") if data.get("id") is not None else (args or {}).get("game_id")
            try:
                self._db_loaded_id = int(gid)
            except (TypeError, ValueError):
                self._db_loaded_id = gid

    def recent_db_list(self, turns: int = 6) -> tuple:
        """(the games of the last search that listed several, the id loaded last) when the search ran within the last
        *turns* of the student's messages; ([], None) otherwise."""
        if not self._db_list or self._db_list_at is None or self.user_turns() - self._db_list_at > turns:
            return [], None
        return list(self._db_list), self._db_loaded_id

    def earlier_db_results(self, turns: int = 6) -> list:
        """(tool, status) of the database tools of the last *turns* turns before this one."""
        now = self.user_turns()
        return [(tool, status) for at, tool, status in self._db_history if now - turns <= at < now]

    def game_tools_turns_ago(self) -> Optional[int]:
        """How many of the student's messages ago a database tool last ran (1: in the previous turn)."""
        if self._game_tools_at is None:
            return None
        return self.user_turns() - self._game_tools_at

    @property
    def puzzle_queue(self) -> list:
        return list(self._puzzle_queue)

    def set_puzzle_queue(self, puzzles: list, theme: Optional[str] = None) -> None:
        """Other puzzles are lined up: a warm-up that framed the old queue is over without a word (src/warmup.start
        lines its own set up through here and then sets the frame)."""
        self._puzzle_queue = [p for p in (puzzles or []) if isinstance(p, dict) and p.get("fen")]
        self._warmup = None
        if theme is not None:
            self._last_puzzle_theme = theme or None

    def pop_puzzle(self) -> Optional[dict]:
        return self._puzzle_queue.pop(0) if self._puzzle_queue else None

    def trim_puzzle_queue(self, puzzle_ids) -> None:
        """The puzzles *puzzle_ids* are on the board or behind it: they leave the queue (the frame stays)."""
        gone = {str(x) for x in (puzzle_ids or [])}
        self._puzzle_queue = [p for p in self._puzzle_queue if str(p.get("puzzle_id")) not in gone]

    @property
    def warmup(self) -> Optional[dict]:
        """The state of the warm-up now running (src/warmup.py owns its shape), or None."""
        return self._warmup

    def set_warmup(self, state: Optional[dict]) -> None:
        self._warmup = state

    @property
    def next_puzzle_due(self) -> bool:
        """«Дальше» is about puzzles: more of them are lined up, or a warm-up has shown its last one and waits for
        its ending (src/warmup.ending_due — a sixth puzzle never follows the fifth, tester 17.11)."""
        if self._puzzle_queue:
            return True
        from src import warmup

        return warmup.ending_due(self)

    @property
    def last_puzzle_theme(self) -> Optional[str]:
        return self._last_puzzle_theme

    def note_puzzles_shown(self, puzzle_ids) -> None:
        for pid in puzzle_ids or []:
            if pid and pid not in self._puzzles_shown:
                self._puzzles_shown.append(pid)

    @property
    def puzzles_shown(self) -> set:
        """Every puzzle id put up or lined up in this session, and the ones on its boards now. A task that came with
        no id (a lesson's, the model's own set_puzzle) is known by its position — ``puzzle_keys_shown``."""
        ids = set(self._puzzles_shown)
        try:
            from src import tasks

            ids |= tasks.seen_ids(self)
        except Exception:  # noqa: BLE001
            pass
        for b in self.boards:
            if b.puzzle and b.puzzle.get("puzzle_id"):
                ids.add(str(b.puzzle["puzzle_id"]))
        return ids

    @property
    def puzzle_keys_shown(self) -> dict:
        """The positions (pieces and side to move) of every task that went on a board of this session, whoever put it
        there, each with the id it came with (None when its door named none): the next task asked for is never one
        of them (src/tasks.py, src/tools/puzzles._seen)."""
        from src import tasks

        return tasks.seen_keys(self)

    def lock_board(self, fen: Optional[str], strict: bool = False, reason: str = "asked") -> None:
        self._board_lock = fen
        self._board_lock_strict = bool(fen) and strict
        # "asked" — the student asks about the position in front of them; "owned" — it is their own
        # position and they did not ask for another (src/question_position, 2026-10-20).
        self._board_lock_reason = reason if fen else None

    @property
    def board_lock(self) -> Optional[str]:
        return self._board_lock

    @property
    def board_lock_strict(self) -> bool:
        return self._board_lock_strict

    @property
    def board_lock_reason(self) -> Optional[str]:
        return getattr(self, "_board_lock_reason", None) if self._board_lock else None

    # ── boards ──────────────────────────────────────────────────────
    def ensure_board(self) -> Board:
        """The active board, creating the default study board when the session has none."""
        board = self.active_board()
        if board is None:
            board = new_board(self.id, kind="study", fen=self.board_state)
            self.boards.append(board)
            self.active_board_id = board.id
            if self._persistence is not None:
                self._persistence.persist_board(board.to_public())
                self._persistence.update_session_fields(self.id, active_board_id=board.id)
        return board

    def get_board(self, board_id: Optional[str]) -> Optional[Board]:
        if not board_id:
            return None
        return next((b for b in self.boards if b.id == board_id), None)

    def active_board(self) -> Optional[Board]:
        board = self.get_board(self.active_board_id)
        if board is None and self.boards:
            board = self.boards[0]
            self.active_board_id = board.id
        return board

    def set_active_board(self, board_id: str) -> Board:
        board = self.get_board(board_id)
        if board is None:
            raise KeyError(board_id)
        self.active_board_id = board.id
        self.board_state = board.fen
        if self._persistence is not None:
            self._persistence.update_session_fields(
                self.id, active_board_id=board.id, board_state=board.fen
            )
        return board

    def add_board(self, activate: bool = True, **kwargs) -> Board:
        board = new_board(self.id, **kwargs)
        self.boards.append(board)
        if self._persistence is not None:
            self._persistence.persist_board(board.to_public())
        if activate or self.active_board_id is None:
            self.set_active_board(board.id)
        # A new board is a board with a position too: a game opened in its own tab (POST …/boards, the site's
        # «open the game» from the chat) was never saved again, so its review scan waited for the question (10.11).
        _board_changed(self, board)
        return board

    def save_board(self, board: Board) -> None:
        board.touch()
        if board.id == self.active_board_id:
            self.board_state = board.fen
            if self._persistence is not None:
                self._persistence.update_board_state(self.id, board.fen)
        if self._persistence is not None:
            self._persistence.persist_board(board.to_public())
        try:
            # What the save tells of the task on this board: solved at the end of its solution, left when the board
            # holds something else now (src/tasks.saved — for every task, a warm-up's or not).
            from src import tasks

            tasks.saved(self, board)
        except Exception:  # noqa: BLE001 — bookkeeping never keeps a board from being saved
            pass
        self.persist_state()
        _board_changed(self, board)

    def remove_board(self, board_id: str) -> bool:
        board = self.get_board(board_id)
        if board is None:
            return False
        self.boards = [b for b in self.boards if b.id != board_id]
        if self._persistence is not None:
            self._persistence.delete_board(board_id)
        if self.active_board_id == board_id:
            self.active_board_id = None
            nxt = self.active_board() or self.ensure_board()
            self.set_active_board(nxt.id)
        return True

    def apply_board_actions(self, actions: list, board_id: Optional[str] = None) -> Optional[Board]:
        """Apply the coach's board_control actions to a board (default: active).

        Actions that name a ``board_id`` go to that board. Returns the board
        that changed last, or None when nothing changed.
        """
        changed = None
        for action in actions or []:
            if not isinstance(action, dict):
                continue
            target = self.get_board(action.get("board_id")) or self.get_board(board_id) or self.ensure_board()
            if target.apply_action(action):
                if action.get("type") in COACH_POSITION_ACTIONS:
                    # The coach put this position up: the student may ask for another without losing
                    # anything of their own (src/question_position.student_owns, 2026-10-20).
                    target.mark_coach(str(action.get("type")))
                    # A game from the database (get_game_pgn show=true) or not: «а предыдущую его партию?» goes on
                    # with it (src/tool_selector.game_context_tools, 03.11).
                    source = {k: v for k, v in (target.source or {}).items() if k != "twic_game_id"}
                    if action.get("type") == "load_pgn" and isinstance(action.get("game_id"), int):
                        source["twic_game_id"] = action["game_id"]
                    target.source = source or None
                if action.get("type") == "set_puzzle":
                    self.note_puzzle_up(target, action)
                self.save_board(target)
                changed = target
        return changed

    def state_snapshot(self) -> dict:
        """What the student is doing in this session, as JSON: the record of tasks, the tasks lined up, a warm-up in
        progress. A warm-up's memory of its last answer is left out (it is good for thirty seconds)."""
        warm = None
        if self._warmup is not None:
            warm = {k: v for k, v in self._warmup.items() if k != "last"}
        return {"v": 1, "tasks": self._tasks, "queue": self._puzzle_queue, "theme": self._last_puzzle_theme,
                "warmup": warm}

    def restore_state(self, state) -> None:
        """The state a restart interrupted (``state_snapshot``, read back with the session). Anything unreadable
        leaves the session as a fresh one — it is bookkeeping, never a reason not to load a session."""
        if not isinstance(state, dict) or state.get("v") != 1:
            return
        try:
            tasks = state.get("tasks")
            queue = state.get("queue")
            warm = state.get("warmup")
            if isinstance(tasks, dict) and all(isinstance(v, dict) and v.get("key") and v.get("status") for v in tasks.values()):
                self._tasks = tasks
            if isinstance(queue, list):
                self._puzzle_queue = [p for p in queue if isinstance(p, dict) and p.get("fen")]
            self._last_puzzle_theme = state.get("theme") or None
            if isinstance(warm, dict) and isinstance(warm.get("ids"), list) and isinstance(warm.get("lines"), dict):
                self._warmup = {**warm, "last": None}
            self._state_saved = json.dumps(self.state_snapshot(), sort_keys=True, ensure_ascii=False)
        except Exception:  # noqa: BLE001
            logger.debug("the state of session %s was not restored", self.id, exc_info=True)

    def persist_state(self) -> None:
        """Write the state when it changed since the last write (coach_sessions.coach_state, migration 020)."""
        write = getattr(self._persistence, "persist_state", None)
        if write is None:
            return
        try:
            now = json.dumps(self.state_snapshot(), sort_keys=True, ensure_ascii=False)
            if now == self._state_saved:
                return
            self._state_saved = now
            write(self.id, json.loads(now))
        except Exception:  # noqa: BLE001 — bookkeeping never keeps a board from being saved or a turn from ending
            logger.debug("the state of session %s was not written", self.id, exc_info=True)

    def note_puzzle_up(self, board: Board, action: dict) -> None:
        """A puzzle went on *board* — by the server's step, a lesson, the model's own board_control, the voice
        tools: it is in the session's record of tasks (src/tasks.went_up), and a warm-up it belongs to is at it now
        (src/warmup.put_up). The one place every door passes."""
        try:
            from src import tasks

            tasks.went_up(self, board, action)
            # …and it is not waiting in the queue any more, whoever put it up (the model's own set_puzzle of a
            # lined-up task of the lesson: «дальше» after it is the next one, not that one again)
            # A door that names the task takes that task off the queue; one that names none, the task on that position.
            up, pid = tasks.key_of(action.get("fen")), action.get("puzzle_id")
            self._puzzle_queue = [p for p in self._puzzle_queue
                                  if not (str(p.get("puzzle_id")) == str(pid) if pid not in (None, "")
                                          else tasks.key_of(p.get("fen")) == up)]
        except Exception:  # noqa: BLE001 — bookkeeping never keeps a puzzle off the board
            pass
        if self._warmup is not None:
            from src import warmup

            warmup.put_up(self, action.get("puzzle_id"), action.get("fen"))

    def set_title(self, title: str) -> None:
        self.title = (title or "").strip()[:120]
        if self._persistence is not None:
            self._persistence.update_session_fields(self.id, title=self.title)

    def add_message(
        self,
        role: str,
        content: str,
        source: str = "text",
        extra: Optional[dict] = None,
        evt: Optional[dict] = None,
    ) -> None:
        """Append a message and mirror it to the persistence backend.

        ``extra`` optionally stamps the Phase-1 coach_messages enrichment columns
        (turn_id, model, prompt_version, latency/token counts); ``evt`` is the
        event context used to emit a persistence_failure if the write fails. Both
        are only passed by the instrumented text chat path — other callers are
        unchanged.
        """
        message = SessionMessage(role=role, content=content, source=source)
        # The utterance time the client stamped (voice) — the same time the reloaded row will carry.
        when = _stored_time((extra or {}).get("client_ts"))
        # A device with a wrong clock must not move the session in the list: the client's stamp only within
        # CLIENT_TS_SKEW_S of the server's own time (review 28.10).
        if when is not None and abs(when - message.timestamp) <= CLIENT_TS_SKEW_S:
            message.timestamp = when
        self.messages.append(message)
        if self._persistence is not None:
            self._persistence.persist_message(
                self.id, role, content, source, extra=extra, evt=evt
            )

    def take_page_game(self, pgn: str, board_id: Optional[str] = None) -> bool:
        """The game on the page's study board, sent with the turn (``CoachChatRequest.board_pgn``): loaded onto that
        board when it holds another game or none — compared by positions, so a game the board already has (the coach's
        own load, the page's PATCH) keeps its arrows and its ply. A game board (a game against the coach) or a puzzle
        being solved is never replaced from here. Returns True when the board took it."""
        from src.boards import _fens_from_pgn

        board = self.get_board(board_id) if board_id else None
        board = board or self.ensure_board()
        if board is None or getattr(board, "kind", "study") not in ("study",):
            return False
        try:
            fens = _fens_from_pgn(pgn)
        except Exception:  # noqa: BLE001 — not a game: the turn goes on with the board as it is
            return False
        if len(fens) < 2:
            return False
        if board.pgn:
            try:
                if _fens_from_pgn(board.pgn) == fens:
                    return False
            except Exception:  # noqa: BLE001
                pass
        board.load_pgn(pgn)
        self.save_board(board)
        return True

    def set_board_state(self, fen: str, board_id: Optional[str] = None) -> None:
        """Update the current position (validates FEN).

        Writes the FEN onto the target board (``board_id`` or the active one)
        as a manual position change, and mirrors it into ``board_state``.
        """
        chess.Board(fen)  # raises ValueError if invalid
        if board_id and self.get_board(board_id) and board_id != self.active_board_id:
            self.set_active_board(board_id)
        board = self.ensure_board()
        if board.fen != fen:
            # A position that continues the loaded game is a navigation, not a
            # new study position; anything else replaces the board's history.
            board.set_position(fen)
            self.save_board(board)  # writes board_state too when the board is active
        changed = self.board_state != fen
        self.board_state = fen
        if changed and self._persistence is not None and board.id != self.active_board_id:
            self._persistence.update_board_state(self.id, fen)


class SessionStore:
    """Session store keyed by session ID, scoped by user.

    In-memory dict is the hot cache; an optional persistence backend mirrors
    writes and reconstructs sessions on cache miss.
    """

    def __init__(self, persistence: SessionPersistence = None):
        self._sessions: dict[str, Session] = {}
        self._persistence = (
            persistence if persistence is not None else SessionPersistence()
        )

    def create(self, user_id: str, session_id: str = None) -> Session:
        """Create a new session for a user."""
        session = Session(
            id=session_id or str(uuid.uuid4()),
            user_id=user_id,
        )
        session._persistence = self._persistence
        self._sessions[session.id] = session
        self._persistence.persist_session(session.id, user_id, session.board_state)
        return session

    def get(self, session_id: str, user_id: str = None) -> Optional[Session]:
        """Get a session by ID, optionally scoped to a user.

        On cache miss, lazy-loads the session + its messages from the
        persistence backend (survives restarts). Raises SessionLoadError when a
        read failed: the caller answers 503 instead of running without the game
        (28.10), and the next access tries again.
        """
        session = self._sessions.get(session_id)
        if session is None:
            session = self._load(session_id)
        if session is None:
            return None
        if user_id and session.user_id != user_id:
            return None
        return session

    def _load(self, session_id: str) -> Optional[Session]:
        """Reconstruct a session from the persistence backend, or None when it has none.

        A failed read raises SessionLoadError and caches nothing: a session cached
        without its boards ran every endpoint in "no game" mode until the next
        restart (28.10).
        """
        try:
            return self._load_whole(session_id)
        except SessionLoadError:
            logger.warning("coach session %s not restored (Supabase read failed); retried on next access",
                           session_id)
            raise

    def _load_whole(self, session_id: str) -> Optional[Session]:
        row = self._persistence.load_session(session_id)
        if row is None:
            return None
        session = Session(
            id=row["id"],
            user_id=row["user_id"],
            title=row.get("title") or "",
            board_state=row.get("board_state") or chess.STARTING_FEN,
            active_board_id=row.get("active_board_id"),
        )
        created = _stored_time(row.get("created_at"))
        if created is not None:
            session.created_at = created
        # Boards and messages depend on the session id only: two roundtrips at
        # once instead of one after the other (250–500 ms each from production).
        from concurrent.futures import ThreadPoolExecutor

        with ThreadPoolExecutor(max_workers=2, thread_name_prefix="session-load") as pool:
            boards_future = pool.submit(self._persistence.load_boards, session_id)
            messages_future = pool.submit(self._persistence.load_messages, session_id)
            board_rows = boards_future.result()
            message_rows = messages_future.result()
        for b in board_rows:
            try:
                session.boards.append(board_from_row(b))
            except Exception:  # a malformed row must not lose the session
                continue
        active = session.active_board()
        if active is not None:
            session.board_state = active.fen
        session.restore_state(row.get("coach_state"))
        for m in message_rows:
            # Append directly to avoid re-persisting loaded messages.
            message = SessionMessage(
                role=m["role"],
                content=m["content"],
                source=m.get("source", "text") or "text",
            )
            # Its real time: the client's utterance stamp, else the row's own (28.10).
            stamped = _stored_time(m.get("client_ts"))
            written = _stored_time(m.get("created_at"))
            when = stamped if stamped is not None and (written is None or abs(stamped - written) <= CLIENT_TS_SKEW_S) else written
            if when is not None:
                message.timestamp = when
            session.messages.append(message)
        session._persistence = self._persistence
        self._sessions[session.id] = session
        return session

    def list(self, user_id: str, limit: Optional[int] = None, offset: int = 0) -> list[Session]:
        """List a user's sessions (merges cache with backend); with *limit*, one page of them.

        Sessions not in memory (after a restart) load side by side: a user
        with 13 sessions used to wait for 26 roundtrips one after the other.
        A page loads only its own sessions — the whole list of the test account (1001 sessions) took 7–11 s
        after a restart (tester 17.11). Pages follow the stored activity order (``updated_at``, bumped by every
        message); the first page also carries the user's sessions in memory not stored yet (just created).
        """
        if limit is None:
            ids = [row["id"] for row in self._persistence.load_user_sessions(user_id)]
        else:
            ids = [row["id"] for row in self._page_rows(user_id, limit, offset)]
        missing = [sid for sid in ids if sid not in self._sessions]
        if missing:
            from concurrent.futures import ThreadPoolExecutor

            with ThreadPoolExecutor(max_workers=min(8, len(missing)), thread_name_prefix="session-list") as pool:
                list(pool.map(self._load_for_list, missing))
        mine = [s for s in list(self._sessions.values()) if s.user_id == user_id]
        if limit is None:
            return mine
        if not getattr(self._persistence, "enabled", True):
            return sorted(mine, key=_activity, reverse=True)[offset:offset + limit]
        page = [self._sessions[sid] for sid in ids if sid in self._sessions]
        if offset == 0:
            # Not stored yet (its row is still being written): with a full page only the sessions newer than the
            # page's oldest are added — older ones are on the next pages.
            stored = set(ids)
            full = len(ids) >= limit
            oldest = min((_activity(s) for s in page), default=0.0)
            page += [s for s in mine if s.id not in stored and (not full or _activity(s) >= oldest)]
        return page

    def _page_rows(self, user_id: str, limit: int, offset: int) -> "list[dict]":
        loader = getattr(self._persistence, "load_user_session_page", None)
        if loader is not None:
            return loader(user_id, limit, offset)
        rows = sorted(self._persistence.load_user_sessions(user_id),
                      key=lambda r: str(r.get("updated_at") or ""), reverse=True)
        return rows[offset:offset + limit]

    def _load_for_list(self, session_id: str) -> Optional[Session]:
        # One session that failed to load is left out of this listing (and not cached), not the whole list.
        try:
            return self._load(session_id)
        except SessionLoadError:
            return None

    def delete(self, session_id: str, user_id: str = None) -> bool:
        """Delete a session. Returns True if deleted, False if not found."""
        session = self.get(session_id, user_id)
        if session is None:
            return False
        del self._sessions[session.id]
        self._persistence.delete_session(session.id)
        return True


# Global session store instance
session_store = SessionStore()


# The position actions a tool or a pre-step puts up (the student's own moves come in through
# set_board_state, never through these).
COACH_POSITION_ACTIONS = frozenset({"set_fen", "load_pgn", "set_puzzle"})

# The student's own position stays because they did not ask for another (src/question_position):
# the example is analysed on a hidden board and told in words.
HIDDEN_BOARD_NOTE = (
    "The student's own position stays on the board (they did not ask to change it): the example was NOT put "
    "on the board — it is on a hidden board, analysed there (see `example`: its FEN, its facts, the engine's "
    "look). Explain the concept with that example in words — its pieces and squares from the FEN, its idea "
    "from the facts — without calling it «the board» and without arrows; then offer to put it on the board: "
    "a short «покажи» from the student will do it."
)

BOARD_KEPT_NOTE = (
    "The student's own position stays on the board this turn (they asked about it): nothing was put on the "
    "board. Do not describe the example or lesson position as the board, and do not solve it instead — answer "
    "about the student's position; name the lesson by its link if it helps. If the student was in fact asking "
    "for a new example, lesson or puzzle, offer to put it on the board: a short «да» from them will do it."
)


def _tool_session(kwargs: Optional[dict]):
    session_id = (kwargs or {}).get("session_id")
    if not session_id:
        return None
    try:
        return session_store.get(str(session_id))
    except SessionLoadError:
        raise  # the game is unknown, not absent: never "no session" (28.10)
    except Exception:  # noqa: BLE001
        return None


def board_lock_for(kwargs: Optional[dict]) -> Optional[str]:
    """The locked position of the coach session a tool runs in (kwargs ``session_id``), else None."""
    session = _tool_session(kwargs)
    return getattr(session, "board_lock", None) if session is not None else None


def board_lock_reason_for(kwargs: Optional[dict]) -> Optional[str]:
    """Why the board is locked this turn: "asked" (the student asks about it) or "owned" (their own
    position, nothing asked to replace it) — or None."""
    session = _tool_session(kwargs)
    return getattr(session, "board_lock_reason", None) if session is not None else None


def session_for(kwargs: Optional[dict]):
    """The coach session a tool runs in (kwargs ``session_id``), or None."""
    return _tool_session(kwargs)


def board_lock_strict_for(kwargs: Optional[dict]) -> bool:
    """Whether no position at all may replace the board this turn (see Session._board_lock_strict)."""
    session = _tool_session(kwargs)
    return bool(getattr(session, "board_lock_strict", False)) if session is not None else False
