"""A Chess.com game by its link (catalogue docs/tester-reports/scenarios.json: R10-5, R11-1 — «партии по ссылке с
Chess.com всё так же не загружаются», twice). Chess.com does not give a game by its link to the coach's server; the
coach asks for the name of one of the players and finds the game among that player's games on the public API."""

import pytest

from tests.support.chesscom import LINK, ChessCom

ASKS_NAME = "USERNAME"                      # the turn's block: ask for the Chess.com username of one of the players
ON_BOARD = "ALREADY on the board"


@pytest.fixture
def chesscom(monkeypatch):
    return ChessCom().install(monkeypatch)


def _loaded(answer) -> list:
    return [a for a in answer["actions"] if a.get("type") == "load_pgn"]


@pytest.mark.unit
@pytest.mark.parametrize("echo", [True, False])
def test_the_link_then_the_players_name_and_the_game_is_on_the_board(screen, chesscom, echo):
    s = screen(echo=echo)
    asked = s.ask(LINK)
    assert not _loaded(asked) and ASKS_NAME in s.prompt and "PGN first" in s.prompt   # the name is asked for, not the PGN
    found = s.ask("Hikaru")
    assert len(_loaded(found)) == 1 and "1. d4 d5" in _loaded(found)[0]["pgn"]
    assert ON_BOARD in s.prompt and "Hikaru – Gravity_Chess" in s.prompt
    assert "1. d4 d5" in s.server_board().pgn and s.pgn                      # on the server's board and the screen's
    assert s.name() == "Hikaru – Gravity_Chess"                              # and the session is named by the game


@pytest.mark.unit
def test_the_name_in_a_few_words_is_a_name(screen, chesscom):
    s = screen()
    s.ask(f"разбери эту партию {LINK}")
    assert s.name() == "Партия с Chess.com"                                  # not the sentence with the address in it
    assert len(_loaded(s.ask("мой ник hikaru"))) == 1
    assert s.name() == "Hikaru – Gravity_Chess"


@pytest.mark.unit
def test_a_name_chesscom_does_not_know_and_then_the_right_one(screen, chesscom):
    s = screen()
    s.ask(LINK)
    wrong = s.ask("nobody_here")
    assert not _loaded(wrong) and "has no player «nobody_here»" in s.prompt
    assert len(_loaded(s.ask("Hikaru"))) == 1                                # the link went on waiting


@pytest.mark.unit
def test_a_player_who_was_not_in_the_game_is_said_so(screen, monkeypatch):
    from tests.support.chesscom import GAME_ID, _game, archives

    other = {u.replace("hikaru", "gothamchess"): [_game(GAME_ID + 3 + i * 7) for i in range(100)] for u in archives()}
    ChessCom({"gothamchess": other, "hikaru": archives()}).install(monkeypatch)
    s = screen()
    s.ask(LINK)
    assert not _loaded(s.ask("GothamChess")) and "has no game with this link" in s.prompt
    assert len(_loaded(s.ask("hikaru"))) == 1


@pytest.mark.unit
def test_the_public_service_not_answering_is_said_as_that_and_the_link_waits(screen, monkeypatch):
    """The name is given and Chess.com's public API does not answer (a timeout, a network that does not let it
    through): not «no such player», not «no such game» — and the name written again later finds the game."""
    import httpx

    from src.tools import game_url
    from tests.support.chesscom import _Client

    def down(request):
        raise httpx.ConnectError("no route", request=request)

    monkeypatch.setattr(game_url.httpx, "Client", lambda *a, **k: _Client(transport=httpx.MockTransport(down)))
    s = screen()
    s.ask(LINK)
    assert ASKS_NAME in s.prompt                                             # the link's own page did not answer either
    silent = s.ask("Hikaru")
    assert not _loaded(silent) and "did not answer" in s.prompt and "does not exist" in s.prompt
    ChessCom().install(monkeypatch)                                          # a minute later Chess.com answers
    assert len(_loaded(s.ask("Hikaru"))) == 1


@pytest.mark.unit
def test_a_word_that_looks_like_a_name_is_just_a_word_when_no_link_waits(screen, chesscom):
    s = screen()
    said = s.ask("Hikaru")
    assert not _loaded(said) and ON_BOARD not in s.prompt and not chesscom.asked   # Chess.com was not asked at all


@pytest.mark.unit
def test_the_link_does_not_wait_for_ever(screen, chesscom):
    s = screen()
    s.ask(LINK)
    for words in ("что такое вилка", "а связка", "и рентген", "понятно"):
        s.ask(words)
    assert not _loaded(s.ask("Hikaru"))


@pytest.mark.unit
def test_when_chesscom_gives_the_game_by_its_link_nothing_is_asked(screen, monkeypatch):
    """Where Chess.com does answer the server (another host, the block lifted), the link alone is enough."""
    from src.tools import game_url

    game = {"source": "chesscom", "pgn": "1. e4 e5 2. Nf3 Nc6 1-0", "white": "A", "black": "B", "result": "1-0", "date": None}
    monkeypatch.setattr(game_url, "fetch_game_by_url", lambda url, client=None, username=None: dict(game))
    s = screen()
    here = s.ask(LINK)
    assert len(_loaded(here)) == 1 and ON_BOARD in s.prompt and ASKS_NAME not in s.prompt
