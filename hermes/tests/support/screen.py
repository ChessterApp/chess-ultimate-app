"""The coach's screen — the site's page and the app's — request for request, against the real server.

The tester's findings since 16.11 are mostly not about what the coach says: they are about what happens BETWEEN the
things a student does — a warm-up, a question, a game, its review, a lesson's task. Each of those was tested on its own,
by the unit tests of its module; the seams were tested by the tester. ``Screen`` is the student's side of every seam:
it holds exactly the state the two clients hold (frontend/src/app/coach/page.tsx with hooks/useCoachBoard.ts;
mobile/src/app/coach.tsx with lib/coach-board.ts — one protocol, mapped 29.11) and makes exactly their requests:

* a question — POST /api/coach/chat {message, fen, session_id, board_id, board_pgn, view_ply…}; the SSE frames come
  back and the board actions in them go through the same reducer (``set_puzzle`` enters the puzzle panel, ``set_fen`` /
  ``load_pgn`` / ``clear_board`` leave it, a live game lets only arrows through);
* the board sync — PATCH …/boards/{study} {position} after every change of the position (700 ms later in the clients:
  ``sync`` here, and ``lag=True`` on a step for the press that beats it);
* the puzzle panel — the move is checked HERE against the solution (the server is not asked), «Дальше» on a solved
  puzzle is the plain request for a puzzle, ✕ is local;
* the game — POST …/game, …/move {"move": uci}, …/resign; «Закрыть» is PATCH …/sessions/{id} {active_board_id};
* the «+» sheet — a PGN or a FEN is put on the board locally and saved with PATCH {pgn} / {fen};
* a reload — GET …/boards, and the screen is rebuilt from what the server kept.

The words the buttons send are read from the site's own messages (frontend/messages/ru.json), so a button renamed there
is renamed here.

``echo=True`` is the client of 29.11 (docs/adr/0006): it tells the server what the student sees with every question
(``screen``), saves the board when the puzzle panel is closed, and does not save back a position the server itself has
just set (the clients before it echoed those too, 700 ms later). ``echo=False`` is every client before it — the APK
on a phone is not updated with the server, so the scenarios hold for both.

The model is a stub that says ``said``; ``tools`` are the calls it makes this turn — dispatched through the registry
like the framework's, so what a tool puts on the board goes the real way.

``live="http://127.0.0.1:8642"`` plays the same screen against a running server with its real model
(scripts/scenario_smoke.py — the run before a release): nothing is stubbed, and ``server()`` is not there to ask.
"""

from __future__ import annotations

import json
import os
from typing import Optional
from unittest.mock import MagicMock, patch

import chess
from fastapi.testclient import TestClient

from src.server import app, session_store
from src.user_profile import UserProfile

_MESSAGES = os.path.join(os.path.dirname(__file__), "..", "..", "..", "frontend", "messages", "ru.json")
with open(_MESSAGES, encoding="utf-8") as _fh:
    SAYS = json.load(_fh)["coach"]

NEXT = SAYS["promptPuzzle"]                    # the puzzle panel's «Дальше» on a solved puzzle; the starter chip
WARMUP = SAYS["promptWarmup"]                  # the daily plan's warm-up card
HINT = SAYS["puzzleHintMessage"]               # the puzzle panel's «Подсказка»
GIVE_UP = SAYS["puzzleShowSolutionMessage"]    # «Показать решение» after two misses
REVIEW = SAYS["reviewMessage"]                 # the result card's «Разобрать»
ANOTHER = SAYS["chipAnotherPuzzle"]            # the chip «Ещё задачу»

_POSITION = ("set_fen", "load_pgn", "set_puzzle", "clear_board")
_DRAWN = ("draw_arrows", "highlight_squares", "flip_board")


def _fens(pgn: str) -> list:
    import io

    import chess.pgn

    game = chess.pgn.read_game(io.StringIO(pgn))
    board = game.board()
    out = [board.fen()]
    for move in game.mainline_moves():
        board.push(move)
        out.append(board.fen())
    return out


class Answer(dict):
    """One turn as the screen got it: ``text``, ``actions``, ``cards`` (the tools' summaries), ``frames``."""

    @property
    def text(self) -> str:
        return self["text"]

    @property
    def puzzles(self) -> list:
        """The puzzles this turn put on the board: their ids, or their FENs when the action carries no id."""
        return [a.get("puzzle_id") or a.get("fen") for a in self["actions"] if a.get("type") == "set_puzzle"]

    @property
    def lines(self) -> list:
        return [line for line in self["text"].split("\n") if line.strip()]


class Screen:
    def __init__(self, user: str, echo: bool = False, said: str = "Хорошо.", live: Optional[str] = None):
        if live:
            import httpx

            self.http = httpx.Client(base_url=live, timeout=180)
        else:
            self.http = TestClient(app)
        self.is_live = bool(live)
        self.user = user
        self.headers = {"X-User-Id": user}
        self.echo = echo
        self.said = said
        self.tools: list = []           # (name, args) the model calls in the next turn
        self.prompt = None              # what the model was given last
        self.results: list = []         # what its tools answered in the last turn: (name, result)
        self.sid: Optional[str] = None
        self.study: Optional[str] = None    # the id of the study board (the first of kind study / puzzle)
        self.fen = chess.STARTING_FEN
        self.pgn = ""                   # the game on the study board (the hook's ``pgn``)
        self.puzzle: Optional[dict] = None  # {"fen", "solution", "at", "solved", "place"} while the panel is up
        self.game: Optional[dict] = None    # the view of the game against the coach (kept after it ends, until «Закрыть»)
        self.review: Optional[dict] = None  # the step-by-step review being walked ({"summary", "at"})
        self.cards: list = []           # the summaries of the last answer
        self.local: list = []           # the lines the screen wrote itself (never sent to the server)
        self.saves: list = []           # every save of the study board this screen made (the PATCH bodies)

    # ── what the student sees ────────────────────────────────────────────────────────────────────────────────────

    @property
    def mode(self) -> str:
        """The clients' mode: play while the game's view is up (also after its end), then the review, the puzzle."""
        if self.game is not None:
            return "play"
        if self.review is not None:
            return "moments"
        return "puzzle" if self.puzzle is not None else "explore"

    @property
    def live(self) -> bool:
        return bool(self.game and self.game.get("status") == "playing")

    @property
    def board_id(self) -> Optional[str]:
        return (self.game or {}).get("board_id") if self.live else self.study

    def name(self) -> str:
        """The session as its row in the list of sessions is named (the header shows the same): the title the student
        gave it, else what the server calls it."""
        rows = self.http.get("/api/coach/sessions", headers=self.headers).json()
        rows = rows.get("sessions", rows) if isinstance(rows, dict) else rows
        row = next(r for r in rows if r["id"] == self.sid)
        return row.get("title") or row.get("preview") or ""

    def server(self):
        """The server's session (for what a scenario asserts about the record, never for driving it)."""
        return session_store.get(self.sid)

    def server_board(self, board_id: Optional[str] = None):
        return self.server().get_board(board_id or self.study)

    # ── a question ───────────────────────────────────────────────────────────────────────────────────────────────

    def _echo(self) -> dict:
        seen: dict = {"mode": self.mode}
        if self.puzzle is not None:
            seen["puzzle"] = {"fen": self.puzzle["fen"], "solved": bool(self.puzzle["solved"]),
                              "step": int(self.puzzle["at"])}
        if self.review is not None:
            seen["moment"] = int(self.review["at"]) + 1
        return seen

    def ask(self, text: str, **extra) -> Answer:
        body = {"message": text, "fen": self.fen, "locale": "ru", **extra}
        if self.sid:
            body["session_id"] = self.sid
        if self.board_id:
            body["board_id"] = self.board_id
        if self.pgn and not self.live and self.puzzle is None:
            body["board_pgn"] = self.pgn
        if self.echo:
            body["screen"] = self._echo()
        calls, self.tools = list(self.tools), []
        self.results = []
        if self.is_live:
            resp = self.http.post("/api/coach/chat", headers=self.headers, json=body)
            return self._answer(resp)
        with patch("src.server._create_agent") as make, patch("src.server.load_user_profile") as profile:
            profile.return_value = UserProfile(user_id=self.user)
            agent = MagicMock()
            agent.tools = [{"function": {"name": name}} for name, _ in calls]

            def _chat(message, stream_callback=None):
                self.prompt = message
                for n, (name, args) in enumerate(calls):
                    from tools.registry import registry

                    session_id = self.sid or next(iter(session_store._sessions), None)
                    agent.tool_start_callback(f"call-{n}", name, args)
                    raw = registry.dispatch(name, dict(args), session_id=session_id, user_id=self.user,
                                            student_message=text)
                    try:
                        self.results.append((name, json.loads(raw)))
                    except (TypeError, ValueError):
                        self.results.append((name, raw))
                    agent.tool_complete_callback(f"call-{n}", name, args, raw)
                if stream_callback:
                    stream_callback(self.said)
                return self.said

            agent.chat.side_effect = _chat
            make.return_value = agent
            resp = self.http.post("/api/coach/chat", headers=self.headers, json=body)
        return self._answer(resp)

    def _answer(self, resp) -> Answer:
        assert resp.status_code == 200, resp.text
        frames = [json.loads(line[6:]) for line in resp.text.splitlines() if line.startswith("data: ")]
        if not self.sid:
            # The session is born on the first question; the screen then lists its boards.
            self.sid = next(f["session_id"] for f in frames if f.get("session_id"))
            self._list_boards()
        actions = [a for f in frames for a in f.get("board_actions", [])]
        self.cards = [f["tool_result"]["summary"] for f in frames
                      if isinstance(f.get("tool_result"), dict) and f["tool_result"].get("summary")]
        self.apply(actions)
        return Answer(text="".join(f.get("delta", "") for f in frames), actions=actions, cards=self.cards,
                      frames=frames)

    def _list_boards(self) -> list:
        boards = self.http.get(f"/api/coach/sessions/{self.sid}/boards", headers=self.headers).json()["boards"]
        if self.study is None:
            self.study = next((b["id"] for b in boards if b["kind"] in ("study", "puzzle")), None)
        return boards

    # ── the board reducer (useCoachBoard.ts / coach-board.ts) ────────────────────────────────────────────────────

    def apply(self, actions: list) -> None:
        """The actions of one answer, then one save of the board: the clients save 700 ms after the LAST change."""
        before = self.fen
        for action in actions or []:
            self._apply(action)
        if self.fen != before and not self.echo:
            self.sync()                 # a client before 29.11: the server's own position, saved back to it

    def _apply(self, action: dict) -> None:
        kind = action.get("type")
        if kind == "game" and action.get("game"):
            self._game_view(action["game"])
        elif self.live and kind not in _DRAWN:
            pass                        # a live game: a position for the study board is dropped by the page
        elif kind == "set_puzzle":
            self.puzzle = {"fen": action["fen"], "solution": list(action.get("solution") or []), "at": 0,
                           "solved": False, "place": action.get("place")}
            self.fen = action["fen"]
        elif kind in ("set_fen", "clear_board"):
            self.puzzle, self.pgn = None, ""
            self._end_review()
            self.fen = action.get("fen") or chess.STARTING_FEN
        elif kind == "load_pgn":
            self.puzzle, self.pgn = None, action["pgn"]
            self._end_review()
            self.fen = _fens(action["pgn"])[-1]

    def _end_review(self) -> None:
        self.review = None

    def _show(self, fen: str, lag: bool = False) -> None:
        changed, self.fen = fen != self.fen, fen
        if changed and not lag:
            self.sync()

    def sync(self) -> None:
        """The board-sync effect: the position the student is looking at, saved 700 ms after it changed."""
        if not (self.sid and self.study) or self.live:
            return
        self.save({"position": self.fen})

    def save(self, body: dict) -> None:
        """One save of the study board (PATCH …/boards/{id}); a scenario may send one out of turn — a late one."""
        self.saves.append(body)
        resp = self.http.patch(f"/api/coach/sessions/{self.sid}/boards/{self.study}", headers=self.headers, json=body)
        assert resp.status_code == 200, resp.text

    # ── the puzzle panel ─────────────────────────────────────────────────────────────────────────────────────────

    def move(self, san: str, lag: bool = False) -> bool:
        """A move on the puzzle's board and «Проверить»: right — it stays and the opponent's reply is played by the
        page; wrong — it is taken back and nothing is sent. Returns whether it was right."""
        assert self.puzzle is not None and not self.puzzle["solved"]
        pz = self.puzzle
        board = chess.Board(self.fen)
        want = board.parse_san(pz["solution"][pz["at"]])
        if board.parse_san(san) != want:
            return False
        board.push(want)
        pz["at"] += 1
        if pz["at"] < len(pz["solution"]):
            self._show(board.fen(), lag=lag)
            board.push_san(pz["solution"][pz["at"]])     # the opponent's reply, 500 ms later
            pz["at"] += 1
        pz["solved"] = pz["at"] >= len(pz["solution"])
        self._show(board.fen(), lag=lag)
        return True

    def solve(self, lag: bool = False) -> None:
        """The whole solution, move by move. *lag*: the last position has not been saved when the next press comes."""
        while not self.puzzle["solved"]:
            assert self.move(self.puzzle["solution"][self.puzzle["at"]], lag=lag)

    def next(self) -> Optional[Answer]:
        """The panel's «Дальше»: on a solved puzzle the plain request for a puzzle; before that nothing is sent."""
        return self.ask(NEXT) if self.puzzle and self.puzzle["solved"] else None

    def close_puzzle(self) -> None:
        """The panel's ✕. Local in every client before 29.11; then the board is saved as the student's own."""
        self.puzzle = None
        if self.echo and self.sid and self.study:
            resp = self.http.patch(f"/api/coach/sessions/{self.sid}/boards/{self.study}", headers=self.headers,
                                   json={"fen": self.fen})
            assert resp.status_code == 200, resp.text

    # ── the game against the coach ───────────────────────────────────────────────────────────────────────────────

    def _game_view(self, view: dict) -> None:
        self.game = view
        self.puzzle = None

    def start_game(self, color: str = "white", elo: int = 1200, comment_mode: str = "quiet") -> dict:
        if not self.sid:
            self.sid = self.http.post("/api/coach/sessions", headers=self.headers, json={}).json()["id"]
            self._list_boards()
        resp = self.http.post(f"/api/coach/sessions/{self.sid}/game", headers=self.headers,
                              json={"color": color, "elo": elo, "comment_mode": comment_mode})
        assert resp.status_code == 200, resp.text
        view = resp.json()
        self.review = None
        self._game_view(view)
        if view.get("warmup_paused"):
            self.local.append(SAYS["warmupPausedForGame"].format(**view["warmup_paused"]))
        return view

    def play(self, uci: str) -> dict:
        resp = self.http.post(f"/api/coach/sessions/{self.sid}/game/{self.game['board_id']}/move",
                              headers=self.headers, json={"move": uci})
        assert resp.status_code == 200, resp.text
        self._game_view(resp.json())
        return self.game

    def resign(self) -> dict:
        resp = self.http.post(f"/api/coach/sessions/{self.sid}/game/{self.game['board_id']}/resign",
                              headers=self.headers)
        assert resp.status_code == 200, resp.text
        self._game_view(resp.json())
        self.pgn = self.game.get("pgn") or self.pgn      # the page keeps the game on its one board
        return self.game

    def close_game(self) -> None:
        """«Закрыть» on the result card: the view goes, the study board is the active one again."""
        self.game = None
        if self.study:
            self.http.patch(f"/api/coach/sessions/{self.sid}", headers=self.headers,
                            json={"active_board_id": self.study})

    def review_game(self) -> Answer:
        """«Разобрать» on the result card."""
        return self.ask(REVIEW)

    def start_review(self) -> bool:
        """«Начать» on the review card: the walk through the moments is the screen's own (the server is not told)."""
        card = next((c for c in reversed(self.cards) if c.get("kind") == "review_moments"), None)
        if card is None:
            return False
        if self.live:
            self.local.append(SAYS["momentsAfterGame"])
            return False
        if self.game is not None:
            self.close_game()
        self.review = {"summary": card, "at": 0}
        return True

    # ── the «+» sheet ────────────────────────────────────────────────────────────────────────────────────────────

    def paste(self, text: str) -> None:
        """A PGN or a FEN from the clipboard: on the board at once, saved to the study board when there is one."""
        try:
            chess.Board(text)
            body, self.pgn, fen = {"fen": text}, "", text
        except ValueError:
            body, self.pgn, fen = {"pgn": text}, text, _fens(text)[-1]
        self.puzzle = None
        self._end_review()
        self.fen = fen
        if self.sid and self.study and not self.live:
            resp = self.http.patch(f"/api/coach/sessions/{self.sid}/boards/{self.study}", headers=self.headers,
                                   json=body)
            assert resp.status_code == 200, resp.text

    # ── the page opened again ────────────────────────────────────────────────────────────────────────────────────

    def reload(self) -> None:
        """The screen rebuilt from the server: the study board (a puzzle with the moves done so far), a game still
        being played. Cards, the review and the screen's own lines are gone, as in the clients."""
        self.puzzle = self.game = self.review = None
        self.cards, self.local, self.pgn = [], [], ""
        boards = self._list_boards()
        study = next((b for b in boards if b["id"] == self.study), None)
        if study:
            self.fen = study["fen"]
            self.pgn = study.get("pgn") or ""
            pz = study.get("puzzle") or {}
            if study["kind"] == "puzzle" and pz.get("fen"):
                board, at = chess.Board(pz["fen"]), 0
                want = chess.Board(study["fen"]).board_fen()
                for san in pz.get("solution") or []:
                    if board.board_fen() == want:
                        break
                    board.push_san(san)
                    at += 1
                self.puzzle = {"fen": pz["fen"], "solution": list(pz.get("solution") or []), "at": at,
                               "solved": at >= len(pz.get("solution") or []), "place": pz.get("place")}
        live = next((b for b in reversed(boards) if b["kind"] == "game"
                     and (b.get("game_state") or {}).get("status") == "playing"), None)
        if live:
            self.game = {"board_id": live["id"], "status": "playing", **(live.get("game_state") or {})}
