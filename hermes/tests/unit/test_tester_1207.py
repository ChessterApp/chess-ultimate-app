"""Tester 04.12 (evening), item 1: «давай сыграем с этой позиции, я за белых» on a pasted endgame (white pawn on a7,
kings e1 and e8) started the game from the initial position, and the coach said so only when asked. A game against the
coach now starts from the position on the board: the game's state keeps it (start_fen), the record is read from it,
its moves are numbered as that position numbers them, its PGN carries it as a FEN header for the site and the app."""

import json

import chess
import chess.pgn
import io
import pytest

from src import game_mode
from src.game_intent import game_request
from src.server import _engine_moves, _game_prestep
from src.sessions import session_store
from src.tools.game_play import _handle_game_action, _handle_make_game_move, _handle_start_game, live_game_board

ENDGAME = "4k3/P7/8/8/8/8/8/4K3 w - - 0 1"         # the tester's position: White to move, the pawn on a7
ENDGAME_BLACK = "4k3/P7/8/8/8/8/8/4K3 b - - 0 1"   # the same, Black to move
LATER = "r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3"  # move 3, White to move
USER = "tester-1207"


class _Engine:
    def move(self, fen, elo):
        board = chess.Board(fen)
        for san in ("Kd7", "Kd8", "Ke7", "Kf7", "Nc6", "e5"):
            try:
                return board.parse_san(san).uci()
            except ValueError:
                continue
        return next(iter(board.legal_moves)).uci()

    def evaluate(self, fen, pov):
        return 0, None


@pytest.fixture(autouse=True)
def engine(monkeypatch):
    eng = _Engine()
    monkeypatch.setattr(game_mode, "_engine_move", eng.move)
    monkeypatch.setattr(game_mode, "_evaluate", eng.evaluate)
    session_store._sessions.clear()
    yield eng
    session_store._sessions.clear()


def _session_on(fen):
    session = session_store.create(USER)
    session.set_board_state(fen)
    return session


# ── the request ──────────────────────────────────────────────────────────────────────────────────────────────────
@pytest.mark.parametrize("text", ["давай сыграем с этой позиции, я за белых", "доиграем эту позицию", "сыграем отсюда",
                                  "сыграем с текущей позиции", "let's play from this position", "play this position",
                                  "осы позициядан ойнайық"])
def test_a_game_from_the_position_on_the_board_is_asked_for(text):
    assert game_request(text)["from_here"] is True


@pytest.mark.parametrize("text", ["давай сыграем", "Давай сыграем партию, я белыми.", "сыграем?"])
def test_an_ordinary_game_is_not_from_the_board(text):
    assert game_request(text)["from_here"] is False


@pytest.mark.parametrize("text", ["как играть в этой позиции?", "что делать в этой позиции", "покажи эту позицию"])
def test_a_question_about_the_position_asks_for_no_game(text):
    assert game_request(text) is None


def test_no_colour_named_plays_the_side_to_move():
    assert game_request("доиграем эту позицию")["color"] is None
    assert game_request("давай сыграем с этой позиции, я за белых")["color"] == "white"
    assert game_request("давай доиграем эту позицию со мной, я чёрными")["color"] == "black"


# ── the game itself ─────────────────────────────────────────────────────────────────────────────────────────────
def test_the_testers_game_starts_from_the_pasted_endgame():
    session = _session_on(ENDGAME)
    step = _game_prestep(session, session.active_board(), "давай сыграем с этой позиции, я за белых")
    view = step["view"]
    assert view["start_fen"] == ENDGAME
    assert view["fen"] == ENDGAME and view["student_to_move"] and view["student_color"] == "white"
    assert "NOT from the initial position" in step["block"]
    # the student's move is played from there, and the record replays from there
    board_rec = live_game_board(session)
    out = game_mode.play_move(session, board_rec, "a8=Q+")
    assert out["moves"][0] == "a8=Q+"
    assert game_mode.replay(board_rec.game_state).piece_at(chess.A8) == chess.Piece(chess.QUEEN, chess.WHITE)


def test_the_engine_moves_first_when_the_student_does_not_have_the_move():
    session = _session_on(ENDGAME_BLACK)
    view = _game_prestep(session, session.active_board(), "давай сыграем с этой позиции, я за белых")["view"]
    state = live_game_board(session).game_state
    assert game_mode.engine_moves_first(state)
    assert view["moves"] == ["Kd7"] and view["student_to_move"]
    # «1...Kd7»: Black's first move of a position with Black to move, numbered as that position numbers it
    assert game_mode.told_ply(state, 1).startswith("1...Kd7")
    assert _engine_moves(state) == ["Kd7"]


def test_no_colour_named_the_student_plays_the_side_to_move():
    session = _session_on(ENDGAME_BLACK)
    view = _game_prestep(session, session.active_board(), "доиграем эту позицию")["view"]
    assert view["student_color"] == "black" and view["moves"] == [] and view["student_to_move"]


def test_the_moves_are_numbered_from_the_positions_own_move_number():
    session = _session_on(LATER)
    _game_prestep(session, session.active_board(), "давай сыграем с этой позиции, я за белых")
    board_rec = live_game_board(session)
    view = game_mode.play_move(session, board_rec, "Bb5")
    state = board_rec.game_state
    assert game_mode.ply_base(state) == 4
    assert game_mode.told_ply(state, 1).startswith("3.Bb5")
    assert game_mode._moves_text(state["moves"], base=game_mode.ply_base(state)).startswith("3.Bb5 ")
    assert view["moves"][1] in game_mode.game_context(board_rec)


def test_the_pgn_carries_the_start_position():
    session = _session_on(LATER)
    _game_prestep(session, session.active_board(), "давай сыграем с этой позиции, я за белых")
    board_rec = live_game_board(session)
    game_mode.play_move(session, board_rec, "Bb5")
    game = chess.pgn.read_game(io.StringIO(board_rec.pgn))
    assert game.headers.get("FEN") == LATER and game.headers.get("SetUp") == "1"
    assert [game.board().san(m) for m in list(game.mainline_moves())[:1]] == ["Bb5"]


def test_a_takeback_goes_back_to_the_start_position_not_the_initial_one():
    session = _session_on(LATER)
    _game_prestep(session, session.active_board(), "давай сыграем с этой позиции, я за белых")
    board_rec = live_game_board(session)
    game_mode.play_move(session, board_rec, "Bb5")
    view = game_mode.takeback(session, board_rec)
    assert view["moves"] == [] and view["fen"] == LATER


def test_a_new_game_asked_for_after_it_starts_from_the_same_position():
    session = _session_on(ENDGAME)
    _game_prestep(session, session.active_board(), "давай сыграем с этой позиции, я за белых")
    first = live_game_board(session)
    game_mode.play_move(session, first, "a8=Q+")
    game_mode.resign(session, first)
    out = json.loads(_handle_game_action({"action": "restart"}, session_id=session.id, user_id=USER))
    assert out.get("ok"), out
    again = live_game_board(session)
    assert again.id != first.id and again.game_state["start_fen"] == ENDGAME and again.fen == ENDGAME


def test_while_a_game_is_on_the_words_do_not_restart_it():
    session = _session_on(ENDGAME)
    _game_prestep(session, session.active_board(), "давай сыграем с этой позиции, я за белых")
    board_rec = live_game_board(session)
    game_mode.play_move(session, board_rec, "a8=Q+")
    step = _game_prestep(session, session.active_board(), "давай сыграем с этой позиции")
    # read as «продолжим отсюда» on the game's own latest position: nothing changes, no new game
    assert step["view"] is None and "Nothing changed" in step["block"]
    assert live_game_board(session).id == board_rec.id and live_game_board(session).game_state["moves"]


@pytest.mark.parametrize("fen,why", [
    ("4k3/8/8/8/8/8/8/4K3 w - - 0 1", "too little material"),       # two kings: no game to play
    ("4k3/4Q3/4K3/8/8/8/8/8 b - - 0 1", "checkmate"),                 # mate on the board
    ("k7/2Q5/1K6/8/8/8/8/8 b - - 0 1", "stalemate"),
])
def test_a_position_no_game_can_start_from_is_said_and_nothing_starts(fen, why):
    session = _session_on(fen)
    step = _game_prestep(session, session.active_board(), "давай сыграем с этой позиции")
    assert step["view"] is None and why in step["block"] and "No game was started" in step["block"]
    assert live_game_board(session) is None


def test_the_models_start_game_with_the_students_words_starts_from_the_board():
    session = _session_on(ENDGAME)
    out = json.loads(_handle_start_game({"said": "давай сыграем с этой позиции, я за белых"},
                                        session_id=session.id, user_id=USER))
    assert out.get("ok"), out
    assert live_game_board(session).game_state["start_fen"] == ENDGAME


def test_an_ordinary_game_keeps_the_initial_position():
    session = _session_on(ENDGAME)
    view = _game_prestep(session, session.active_board(), "давай сыграем, я за белых")["view"]
    assert view["start_fen"] is None and view["fen"] == chess.STARTING_FEN
    r = json.loads(_handle_make_game_move({"move": "e4"}, session_id=session.id, user_id=USER))
    assert r.get("ok"), r
