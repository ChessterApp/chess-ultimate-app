"""07.12 (stand run of the tester's «сыграем с этой позиции»): a position written in the message is the server's to
put on the board, not the model's to notice.

- a FEN in the message goes on the student's board when the board is nobody's or they ask to see it; their own
  position is kept and the written one is the hidden board's; a game's board is never set;
- a game asked for in a message that carries a position starts from that position.
"""
import types

import chess
import pytest

from src import message_position as mp

FEN = "4k3/P7/8/8/8/8/8/4K3 w - - 0 1"
OWN = "r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3"


@pytest.mark.parametrize("text, fen", [
    (FEN, FEN),
    (FEN + " lets play from this position, I am white", FEN),
    ("давай сыграем: 4k3/P7/8/8/8/8/8/4K3 w", FEN),
    ("позиция 4k3/P7/8/8/8/8/8/4K3, что тут?", FEN),                       # a bare placement: White to move
    ("а если так: " + OWN + " — что лучше?", OWN),
    ("4k3/8/8/8/8/8/8/4K2R w KQkq - 0 1", "4k3/8/8/8/8/8/8/4K2R w K - 0 1"),  # the rights the placement allows
])
def test_the_position_written_in_a_message(text, fen):
    assert mp.fen_in(text) == fen


@pytest.mark.parametrize("text", [
    "4/4/8/8/8/8/8/4K3 w - - 0 1lets play",          # no black king: not a position
    "8/8/8/8/8/8/8/8 w - - 0 1",
    "https://lichess.org/abcd1234/black",
    "1. e4 e5 2. Nf3 Nc6",
    "сыграем партию, я за белых",
    "",
])
def test_a_message_with_no_position(text):
    assert mp.fen_in(text) is None


class _Session:
    def __init__(self):
        self.set = []

    def set_board_state(self, fen, board_id=None):
        self.set.append((fen, board_id))


def _board(fen=chess.STARTING_FEN, kind="study", state=None, source=None):
    return types.SimpleNamespace(id="b1", kind=kind, fen=fen, game_state=state, source=source)


def test_on_a_board_that_is_nobodys_it_goes_up():
    session = _Session()
    step = mp.step(session, _board(), FEN)
    assert step["shown"] and step["actions"] == [{"type": "set_fen", "fen": FEN}]
    assert session.set == [(FEN, "b1")]                     # as the student's own position, not the coach's
    assert "is on their board now" in step["block"]


def test_the_students_own_position_is_kept():
    session = _Session()
    step = mp.step(session, _board(OWN), "а что скажешь про " + FEN + "?")
    assert step and not step["shown"] and step["actions"] == [] and session.set == []
    assert step["fen"] == FEN and "Their own position stays" in step["block"]


def test_asked_to_see_it_it_replaces_their_position():
    session = _Session()
    step = mp.step(session, _board(OWN), "поставь на доску " + FEN)
    assert step["shown"] and session.set == [(FEN, "b1")]


def test_what_the_coach_put_up_is_replaced():
    session = _Session()
    step = mp.step(session, _board(OWN, source={"coach": "set_fen"}), FEN)
    assert step["shown"] and session.set == [(FEN, "b1")]


@pytest.mark.parametrize("status, word", [("playing", "after the game"), ("finished", "close the game")])
def test_a_games_board_is_never_set(status, word):
    session = _Session()
    step = mp.step(session, _board(kind="game", state={"status": status, "moves": []}), "поставь на доску " + FEN)
    assert step and not step["shown"] and session.set == []
    assert "never put over a game" in step["block"] and word in step["block"]
    assert "Do not offer to put it on the board" in step["block"]


def test_the_same_position_is_nothing_new():
    assert mp.step(_Session(), _board(FEN), FEN) is None
    assert mp.step(_Session(), _board(), "что такое вилка?") is None


def test_a_game_asked_for_with_a_position_starts_from_it(monkeypatch):
    """The game pre-step: the written position, with or without «с этой позиции», not the board the server held."""
    from src import game_mode, server
    from src.tools import game_play

    started = {}

    def start_game(session, color, elo, mode, start_fen=None, **kw):
        started.update(color=color, start_fen=start_fen)
        return None, {"student_color": color, "engine_elo": elo, "start_fen": start_fen, "engine": None, "moves": []}

    monkeypatch.setattr(game_mode, "start_game", start_game)
    monkeypatch.setattr(game_play, "live_game_board", lambda session: None)
    session = types.SimpleNamespace(board_state=chess.STARTING_FEN, boards=[])
    board = _board()
    for message in ("давай сыграем, я за белых: " + FEN, FEN + " lets play from this position, I am white"):
        started.clear()
        step = server._game_prestep(session, board, message, written_fen=mp.fen_in(message))
        assert started == {"color": "white", "start_fen": FEN}, message
        assert "NOT from the initial position" in step["block"]
    # no position in the message: «с этой позиции» is the board's, a plain request the initial one — as before
    started.clear()
    server._game_prestep(session, _board(OWN), "давай сыграем с этой позиции, я за белых", written_fen=None)
    assert started["start_fen"] == OWN
    started.clear()
    server._game_prestep(session, _board(OWN), "давай сыграем партию, я за белых", written_fen=None)
    assert started["start_fen"] is None
