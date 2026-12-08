"""Tester's report of 08.12 (the app chesster-2026-12-08, prod Hermes 07.12-2).

1. A game from «king and pawn against king»: 1.a8=Q+ Kf7, the student resigned to see the summary — «Ты сдался,
   победа за мной, но на доске ты ничего не потерял. Решающей ошибки не было: сдаваться было рано, ты мог продолжать
   игру» with a queen against a bare king. The server told the model «still a game» of every resignation that was
   not a lost position.
2. «Реванш» after that game began an ordinary game: the start request could not name a position.
"""
import chess
import pytest
from fastapi.testclient import TestClient

from src import game_mode as gm
from src.boards import Board
from src.server import app

KPK = "4k3/P7/8/8/8/8/8/4K3 w - - 0 1"


def _state(evaluation, moves=("a8=Q+", "Kf7"), start=KPK, color="white", verdict="ok", winner="engine"):
    state = gm.new_game_state(color, 1200, "quiet", start_fen=start)
    state["moves"] = list(moves)
    state["annotations"] = ([{"ply": 1, "san": moves[0], "verdict": verdict, "cp_loss": 0, "eval_after": evaluation,
                              "best": None}] if moves else [])
    state.update(status="finished", termination="resign", winner=winner, result="0-1" if color == "white" else "1-0")
    return state


@pytest.mark.unit
def test_a_game_resigned_with_a_queen_more_was_won_not_still_a_game():
    state = _state(9982)  # a forced mate, as the engine scores it
    assert gm.resigned_ahead(state) == "won"
    told = gm.decisive_moment(state)
    assert "WINNING for them" in told and "a forced mate" in told and "a queen more" in told
    assert "resigned a WON position" in told and "still a game" not in told and "resigning was early" not in told
    assert "they resigned after 1 move" in told


@pytest.mark.unit
@pytest.mark.parametrize("evaluation, ahead, words", [
    (450, "won", "WINNING for them"), (300, "won", "+3.0"), (120, "better", "BETTER for them"),
    (60, "better", "stood better"), (30, None, "still a game"), (0, None, "resigning was early"),
    (-80, None, "still a game"),
])
def test_how_far_ahead_the_student_was_when_they_resigned(evaluation, ahead, words):
    state = _state(evaluation, moves=("e4", "e5"), start=None)
    assert gm.resigned_ahead(state) == ahead
    assert words in gm.decisive_moment(state)


@pytest.mark.unit
def test_a_lost_position_and_a_game_with_a_mistake_are_told_as_before():
    lost = _state(-320, moves=("e4", "e5"), start=None)
    assert gm.resigned_ahead(lost) is None and "had slipped to -3.2" in gm.decisive_moment(lost)
    blundered = _state(500, moves=("e4", "e5"), start=None, verdict="blunder")
    assert gm.resigned_ahead(blundered) is None and "Decisive moment:" in gm.decisive_moment(blundered)
    # resigned before a move: nothing was measured — still a game, as before
    unplayed = _state(0, moves=(), start=None)
    assert gm.resigned_ahead(unplayed) is None and "before making a move" in gm.decisive_moment(unplayed)
    # the student won: not a resignation of theirs
    won = _state(9990, winner="student")
    won["termination"] = "checkmate"
    assert gm.resigned_ahead(won) is None


@pytest.mark.unit
@pytest.mark.parametrize("locale, words", [
    ("ru", "ты сдался в выигранной позиции"), ("en", "you resigned in a winning position"),
    ("kk", "ұтып тұрған позицияда берілдің"),
])
def test_the_plain_summary_says_it_too(locale, words):
    board = Board(id="b1", session_id="s1", kind="game", game_state=_state(9982))
    text = gm.fallback_comment(board, locale, event="end")
    assert words in text and "рано" not in text and "early" not in text
    better = Board(id="b2", session_id="s1", kind="game", game_state=_state(120, moves=("e4", "e5"), start=None))
    assert {"ru": "стоял лучше", "en": "stood better", "kk": "жақсырақ"}[locale] in gm.fallback_comment(better, locale, event="end")
    level = Board(id="b3", session_id="s1", kind="game", game_state=_state(0, moves=("e4", "e5"), start=None))
    assert {"ru": "сдаваться было рано", "en": "resigning was early", "kk": "ерте еді"}[locale] in gm.fallback_comment(level, locale, event="end")


@pytest.mark.unit
def test_the_result_is_given_by_colour():
    assert "Black won (you, the coach played black)" in gm.result_words(_state(9982))
    assert "«победа за чёрными»" in gm.result_words(_state(9982)) and "not «победа за мной»" in gm.result_words(_state(9982))
    mine = _state(0, moves=("e4", "e5"), start=None, color="black", winner="student")
    assert "Black won (the student played black)" in gm.result_words(mine)
    assert "«победа за белыми»" in gm.result_words(_state(0, moves=("e4", "e5"), start=None, color="black"))
    drawn = _state(0, moves=("e4", "e5"), start=None, winner=None)
    assert gm.result_words(drawn) == ""


@pytest.mark.unit
def test_the_summarys_facts_carry_the_result_by_colour_and_the_won_position():
    board = Board(id="b1", session_id="s1", kind="game", game_state=_state(9982))
    facts = gm.comment_prompt(board, "ru", event="end")[1]["content"]
    assert "Result: 0-1 (resign), winner: engine. Black won" in facts
    assert "WINNING for them" in facts and "a queen more" in facts


# ── 2. the rematch ──────────────────────────────────────────────────────────────────────────────────────────────

H = {"X-User-Id": "tester-1208"}


@pytest.mark.unit
def test_a_game_can_be_started_from_a_position_by_the_button():
    client = TestClient(app)
    sid = client.post("/api/coach/sessions", json={}, headers=H).json()["id"]
    view = client.post(f"/api/coach/sessions/{sid}/game", headers=H,
                       json={"color": "white", "elo": 1200, "comment_mode": "quiet", "start_fen": KPK}).json()
    assert view["start_fen"] == KPK and view["fen"] == KPK and view["student_color"] == "white" and view["moves"] == []
    # no position named: the initial one, as before
    client.post(f"/api/coach/sessions/{sid}/game/{view['board_id']}/resign", headers=H)
    plain = client.post(f"/api/coach/sessions/{sid}/game", headers=H,
                        json={"color": "white", "elo": 1200, "comment_mode": "quiet"}).json()
    assert not plain.get("start_fen") and plain["fen"] == chess.STARTING_FEN
    client.post(f"/api/coach/sessions/{sid}/game/{plain['board_id']}/resign", headers=H)
    blank = client.post(f"/api/coach/sessions/{sid}/game", headers=H,
                        json={"color": "white", "elo": 1200, "start_fen": "  "}).json()
    assert not blank.get("start_fen") and blank["fen"] == chess.STARTING_FEN


@pytest.mark.unit
def test_a_position_no_game_can_start_from_is_refused_in_words():
    client = TestClient(app)
    sid = client.post("/api/coach/sessions", json={}, headers=H).json()["id"]
    r = client.post(f"/api/coach/sessions/{sid}/game", headers=H, json={"color": "white", "start_fen": "not a position"})
    assert r.status_code == 400 and "cannot be read" in r.json()["detail"]
    r = client.post(f"/api/coach/sessions/{sid}/game", headers=H, json={"color": "white", "start_fen": "8/8/8/8/8/8/8/K1k5 w - - 0 1"})
    assert r.status_code == 400
