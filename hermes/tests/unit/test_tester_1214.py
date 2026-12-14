"""Tester 14.12: the session of a Chess.com link was «Hikaru – Gravity_Chess»; the button under the coach's answer
wrote «Разбери эту партию», and the list bore the button's words from then on — «в списке сессий потом не понять, где
какая партия». A session that began with a game brought to the board is that game's; what is said after is about it."""

from types import SimpleNamespace as NS

import pytest

from src.session_label import label

LINK = "https://www.chess.com/game/live/97872578329"
BROUGHT = NS(kind="study", pgn='[White "Hikaru"]\n[Black "Gravity_Chess"]\n[Result "1-0"]\n\n1. d4 d5 2. c4 e6 1-0',
             game_state=None, updated_at=3.0, created_at=3.0)
RECORD = '[White "Иванов"]\n[Black "Петров"]\n[Result "0-1"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 0-1'


def _user(text, at):
    return NS(role="user", content=text, timestamp=at)


def _coach(text, at):
    return NS(role="assistant", content=text, timestamp=at)


def _session(messages, boards=()):
    return NS(messages=list(messages), boards=list(boards))


@pytest.mark.unit
def test_the_testers_session_keeps_the_games_name_after_the_button():
    began = [_user(LINK, 1.0), _coach("Чья это партия? Напиши ник одного из игроков.", 1.5), _user("Hikaru", 2.0),
             _coach("Партия на доске: Hikaru – Gravity_Chess.", 3.5)]
    assert label(_session(began, [BROUGHT])) == "Hikaru – Gravity_Chess"
    after = began + [_user("Разбери эту партию", 4.0), _coach("Решающий зевок — 50...Лd2+.", 6.0)]
    assert label(_session(after, [BROUGHT])) == "Hikaru – Gravity_Chess"


@pytest.mark.unit
@pytest.mark.parametrize("asked", ["Разбери эту партию", "Где был перелом?", "Review this game",
                                   "Почему белые не взяли на d5?", "а как ходит конь?"])
def test_whatever_is_said_after_a_game_brought_to_the_board_is_about_it(asked):
    assert label(_session([_user(LINK, 1.0), _user(asked, 4.0)], [BROUGHT])) == "Hikaru – Gravity_Chess"
    assert label(_session([_user(RECORD, 1.0), _user(asked, 4.0)])) == "Иванов – Петров"


@pytest.mark.unit
def test_a_record_without_players_names_the_session_by_its_moves():
    record = "1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 1-0"
    assert label(_session([_user(record, 1.0), _user("Где я ошибся?", 2.0)])) == \
        "1.e4 e5 2.Nf3 Nc6 3.Bb5 a6 4.Ba4 Nf6 … 1-0"


@pytest.mark.unit
def test_a_link_whose_game_is_not_on_a_board_yet_is_named_by_its_site():
    # as when the link and the words come in one message (30.11): the session is the game's from its first line
    assert label(_session([_user(LINK, 1.0), _user("Разбери эту партию", 2.0)])) == "Партия с Chess.com"
    assert label(_session([_user("https://lichess.org/kAdOQKeh", 1.0), _user("Review this game", 2.0)])) == \
        "Game from Lichess"


@pytest.mark.unit
def test_what_was_said_before_the_game_was_brought_still_names_the_session():
    said = [_user("Как отвечать на 1.e4?", 1.0), _coach("…", 1.5), _user(LINK, 2.0), _user("Разбери эту партию", 4.0)]
    assert label(_session(said, [BROUGHT])) == "Как отвечать на 1.e4?"


@pytest.mark.unit
def test_a_position_is_not_a_game_and_the_question_about_it_names_the_session():
    fen = "7k/5Q2/6K1/8/8/8/8/8 b - - 0 1"
    assert label(_session([_user(fen, 1.0), _user("Почему тут ничья?", 2.0)])) == "Почему тут ничья?"
    full = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1"
    assert label(_session([_user(full, 1.0), _user("Как тут играть чёрными?", 2.0)])) == "Как тут играть чёрными?"


@pytest.mark.unit
def test_a_link_to_something_else_is_not_a_game():
    said = [_user("https://www.youtube.com/watch?v=abc", 1.0), _user("Что это за дебют в видео?", 2.0)]
    assert label(_session(said)) == "Что это за дебют в видео?"


@pytest.mark.unit
def test_a_game_played_against_the_coach_after_it_is_named_as_before():
    # the session became a game against the coach by a request: the coach's game names it (09.12), not the record
    game = NS(kind="game", pgn="1. e4 c5 2. Nf3 d6 0-1", game_state={"result": "0-1"}, updated_at=9.0, created_at=5.0)
    said = [_user(RECORD, 1.0), _coach("…", 1.5), _user("давай сыграем", 4.0)]
    assert label(_session(said, [game])) == "1.e4 c5 2.Nf3 d6 0-1"
