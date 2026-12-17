"""17.12 (Alexander 09.12: the spoken answer must start sooner) — two waits of a spoken turn that were not needed.

1. The first sentence read by this server (src/voice_speak.py): the check lets a sentence out in pieces
   («…открываем дорогу слону » + «c1.»); a head given up on its first piece left the whole sentence to the page — its
   own reading, one trip to the server later (stand 17.12: 2 spoken moves of 8 in a game, 1 question of 2). The
   beginning now waits for the sentence's end, the speech frame still ahead of the text it covers.
2. A live game's note (src/hypothetical.live_game_note): the threat search ran after the main search though it needs
   only the position with the side to move passing — every spoken move waited 0.75 + 0.3 s before the coach's first
   word (stand 17.12); now they run side by side.
"""

import json
import threading
import time
from unittest.mock import MagicMock, patch

import chess
import pytest
from fastapi.testclient import TestClient

from src import config, hypothetical, voice_engine_note, voice_speak
from src.middleware.rate_limiter import rate_limiter
from src.server import app
from src.sessions import session_store
from src.user_profile import UserProfile

START = chess.STARTING_FEN


@pytest.fixture(autouse=True)
def _clean():
    session_store._sessions.clear()
    rate_limiter.reset()
    yield
    session_store._sessions.clear()
    rate_limiter.reset()


def _agent(chunks):
    agent = MagicMock()
    agent.tools = []
    agent.model = "deepseek/deepseek-v4.1-flash"
    agent._api_call_count = 1
    agent.max_iterations = 5
    agent.session_prompt_tokens = 100
    agent.session_completion_tokens = 20
    agent.session_cache_read_tokens = 0

    def _chat(message, stream_callback=None):
        if stream_callback:
            for chunk in chunks:
                stream_callback(chunk)
        return "".join(chunks)

    agent.chat.side_effect = _chat
    return agent


def _turn(chunks, monkeypatch, user, **body):
    monkeypatch.setattr(config, "COACH_ENGINE_NOTE", False)
    monkeypatch.setattr(config, "COACH_ANSWER_CHECK", False)   # the pieces reach the stream as the model gave them
    monkeypatch.setattr(config, "COACH_SERVER_SPEECH", True)
    read: list[str] = []

    async def _fake_stream(text, locale, emit, speech_id=1):
        read.append(text)
        emit("speech_audio", {"id": speech_id, "pcm": "AAAA"})
        emit("speech_done", {"id": speech_id, "ok": True})
        return True

    with patch("src.server._create_agent", return_value=_agent(chunks)), \
            patch("src.server.load_user_profile", return_value=UserProfile(user_id=user)), \
            patch("src.server.log_event"), patch.object(voice_speak, "stream", _fake_stream):
        resp = TestClient(app).post("/api/coach/chat", headers={"X-User-Id": user},
                                    json={"message": "Какой здесь лучший ход?", "fen": START, "locale": "ru", **body})
    assert resp.status_code == 200
    frames = [json.loads(line[6:]) for line in resp.text.splitlines() if line.startswith("data: ")]
    return frames, read


@pytest.mark.unit
class TestTheFirstSentenceInPieces:
    PIECES = ["d4 — самый чистый ход: берём центр и открываем дорогу слону ", "c1.\n\n", "Это дебют ферзевой пешки."]

    def test_its_beginning_waits_for_its_end_and_it_is_read_here(self, monkeypatch):
        frames, read = _turn(self.PIECES, monkeypatch, "fast-1217-head", speech=True, speech_audio=True)
        head = "d4 — самый чистый ход: берём центр и открываем дорогу слону c1."
        kinds = [next(iter(f)) for f in frames if "speech" in f or "delta" in f]
        assert kinds[0] == "speech", kinds            # ahead of the text it covers: the page skips those characters
        assert next(f["speech"] for f in frames if "speech" in f)["text"] == head
        assert read == [head]
        text = "".join(f.get("delta", "") for f in frames)
        assert text == "".join(self.PIECES) and text.startswith(head)
        assert any("speech_audio" in f for f in frames)

    def test_a_text_turn_streams_its_pieces_as_before(self, monkeypatch):
        frames, read = _turn(self.PIECES, monkeypatch, "fast-1217-text")
        deltas = [f["delta"] for f in frames if "delta" in f]
        assert not read and not any("speech" in f for f in frames)
        assert deltas[0] == self.PIECES[0]           # not held: nobody reads it here

    def test_an_answer_with_no_end_goes_out_whole_and_the_page_reads_it(self, monkeypatch):
        pieces = ["Сыграй d4 ", "и займи центр"]
        frames, read = _turn(pieces, monkeypatch, "fast-1217-noend", speech=True, speech_audio=True)
        assert not read and not any("speech" in f for f in frames)
        assert "".join(f.get("delta", "") for f in frames) == "".join(pieces)

    def test_a_first_sentence_too_long_to_read_here_is_not_held_past_the_limit(self, monkeypatch):
        long_piece = "очень " * 50                    # no end within FIRST_MAX_CHARS
        assert len(long_piece) > voice_speak.FIRST_MAX_CHARS
        frames, read = _turn([long_piece, "длинная фраза. Дальше."], monkeypatch, "fast-1217-long",
                             speech=True, speech_audio=True)
        assert not read
        deltas = [f["delta"] for f in frames if "delta" in f]
        assert deltas[0] == long_piece

    def test_sentence_ended(self):
        assert voice_speak.sentence_ended("…дорогу слону c1.")
        assert not voice_speak.sentence_ended("После 1.e4 e5 играй ")


@pytest.mark.unit
class TestTheLiveNotesSearchesSideBySide:
    def test_the_threat_search_does_not_wait_for_the_main_one(self, monkeypatch):
        """Both searches take SEARCH_S; side by side the note is ready in about one of them, not two."""
        search_s = 0.25
        lock = threading.Lock()
        done: dict = {}
        searched: list = []

        def _fake(fen, movetime_ms, multipv=1, min_depth=12, **kw):
            with lock:
                ev = done.get(fen)
                first = ev is None
                if first:
                    ev = done[fen] = (threading.Event(), {})
                    searched.append(fen)
            if first:   # the cache: a second ask of the same position waits for the first
                time.sleep(search_s)
                board = chess.Board(fen)
                move = next(iter(board.legal_moves))
                ev[1]["res"] = {"lines": [{"pv": move.uci(), "score": 0.2, "depth": 14}]}
                ev[0].set()
            ev[0].wait(5)
            return ev[1]["res"]

        monkeypatch.setattr(hypothetical, "analyze_timed", _fake)
        monkeypatch.setattr(voice_engine_note, "analyze_timed", _fake)
        fen = "r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3"
        t0 = time.monotonic()
        note = hypothetical.live_game_note(fen, movetime_ms=200)
        took = time.monotonic() - t0
        assert note is not None and "Evaluation" in note["note"]
        passed = chess.Board(fen)
        passed.push(chess.Move.null())
        assert set(searched) == {fen, passed.fen()}
        assert took < search_s * 1.6, took             # one search's time, not two


@pytest.mark.unit
class TestTheMovesEvaluationBesideTheReply:
    """3. A move in a game (src/game_mode._play_move_locked): the evaluation after the student's move, then the engine's
    reply — both from the same position, neither needing the other; now side by side."""

    def test_the_reply_does_not_wait_for_the_evaluation(self, monkeypatch):
        from src import game_mode

        search_s = 0.2

        def _eval(fen, pov):
            time.sleep(search_s)
            return (-40 if " b " in fen else 10), "e4"

        def _move(fen, elo):
            time.sleep(search_s)
            return next(iter(chess.Board(fen).legal_moves)).uci()

        monkeypatch.setattr(game_mode, "_evaluate", _eval)
        monkeypatch.setattr(game_mode, "_engine_move", _move)
        session = session_store.create(user_id="fast-1217-game")
        board, _ = game_mode.start_game(session, "white", 1500)
        t0 = time.monotonic()
        payload = game_mode.play_move(session, board, "e4")
        took = time.monotonic() - t0
        # before the move (one search), then the evaluation after it beside the reply: two searches' time, not three
        assert took < search_s * 2.6, took
        state = board.game_state
        assert state["moves"][0] == "e4" and len(state["moves"]) == 2
        note = state["annotations"][-1]
        assert note["ply"] == 1 and note["san"] == "e4" and note["eval_after"] == -40 and note["cp_loss"] == 50
        assert payload["engine"]["san"] == state["moves"][1]
