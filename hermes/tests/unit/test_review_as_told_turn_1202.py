"""02.12 (tester): the review turn of a game played with the coach names the better move the game itself told —
the words the model is given and the card the student gets, both. In the game: «6.Bb5+ — blunder, better Qf3»;
the review's scan of the same position: «better g4»."""
import json

import pytest

from src import game_mode
from src.sessions import session_store

pytestmark = pytest.mark.unit

H = {"X-User-Id": "as-told-1202"}
MOVES = ["e4", "c5", "Nf3", "d6", "d4", "cxd4", "Nxd4", "e6", "Nc3", "a6", "Bb5+", "axb5"]
FEN_6 = "rnbqkbnr/1p3ppp/p2pp3/8/3NP3/2N5/PPP2PPP/R1BQKB1R w KQkq - 0 6"
SCAN = {"total_moves": 12, "engine_depth": 12, "evals_from": "white", "critical_moments": [{
    "move_number": 6, "side": "white", "move": "Bb5+", "eval_before": 0.6, "eval_after": -2.9, "eval_change": -3.5,
    "type": "blunder", "fen_before": FEN_6, "best_move": "g4", "best_line": "g4 b5 a3"}]}


@pytest.fixture(autouse=True)
def _clean():
    session_store._sessions.clear()
    yield
    session_store._sessions.clear()


def test_the_review_of_our_game_tells_the_move_the_game_told(monkeypatch):
    from fastapi.testclient import TestClient

    from src import config, server
    from src.middleware.rate_limiter import rate_limiter
    from src.tools import critical_moments as cm

    rate_limiter.reset()
    monkeypatch.setenv("OPENROUTER_API_KEY", "sk-test-not-a-key")
    monkeypatch.setattr(config, "COACH_TWO_STAGE", False)
    monkeypatch.setattr(config, "COACH_TOOL_SUBSET", False, raising=False)
    monkeypatch.setattr(cm, "find_critical_moments", lambda pgn, *a, **k: SCAN)
    monkeypatch.setattr(server, "_board_review_fits", lambda pgn: (True, {}))
    seen: dict = {}

    def fake_chat(agent, message, session_id, stream_callback=None, student_message="", game_step=False):
        seen["message"] = message
        if stream_callback:
            stream_callback("Слон на b5 остался без защиты.")
        return "Слон на b5 остался без защиты."

    monkeypatch.setattr(server, "_chat_in_session", fake_chat)
    client = TestClient(server.app)
    sid = client.post("/api/coach/sessions", json={}, headers=H).json()["id"]
    session = session_store.get(sid, user_id=H["X-User-Id"])
    study = session.ensure_board()
    game, _ = game_mode.start_game(session, "white", 1200)
    game.game_state["moves"] = list(MOVES)
    game.game_state["annotations"] = [{"ply": 11, "san": "Bb5+", "verdict": "blunder", "cp_loss": 470,
                                       "eval_after": -430, "best": "Qf3"}]
    session.save_board(game)
    game_mode.resign(session, game)
    with client.stream("POST", "/api/coach/chat", headers=H, json={
            "message": "Разбери нашу партию: где я ошибся и что стоило играть.", "session_id": sid, "locale": "ru",
            "board_id": study.id, "fen": "rnbqkbnr/5ppp/3pp3/1p6/3NP3/2N5/PPP2PPP/R1BQK2R w KQkq - 0 7"}) as r:
        frames = [json.loads(line[5:]) for line in r.iter_lines() if line.startswith("data:")]
    rate_limiter.reset()

    assert "Better: Qf3" in seen["message"] and "Better: g4" not in seen["message"]
    assert "better Qf3" in seen["message"]            # the game's own record, as before
    everything = json.dumps(frames, ensure_ascii=False)
    assert "Qf3" in everything and '"best": "g4"' not in everything
    assert SCAN["critical_moments"][0]["best_move"] == "g4"   # the scan's result itself is not changed
