"""A Chess.com game found by one of its players (30.11): the public API reaches a game only through a player, and
the month is found by the game's number (src/tools/game_url.chesscom_game_of_player).

Run on the real public API from another host 30.11: the tester's link of 28.11 (Hikaru – Gravity_Chess, 01.01.2024,
almost three years back) found by either player's name in six or seven requests; a player who was not in the game —
«has no such game» after eight."""

import pytest

from src.tools.game_url import GameUrlError, chesscom_game_of_player, fetch_game_by_url
from tests.support.chesscom import GAME_ID, LINK, ChessCom, _game, archives


@pytest.mark.unit
@pytest.mark.parametrize("month", [0, 6, 20, 39])
def test_the_game_is_found_by_its_number_whatever_month_it_is_in(month):
    site = ChessCom({"hikaru": archives(months=40, target_month=month)})
    pgn = chesscom_game_of_player(LINK, "Hikaru", site.client())
    assert '[White "Hikaru"]' in pgn and "1. d4 d5" in pgn
    assert site.reads <= 8                                       # forty months, a handful of reads


@pytest.mark.unit
@pytest.mark.parametrize("link, name", [
    (LINK, "hikaru"), (LINK, "@Hikaru"), (f"www.chess.com/analysis/game/live/{GAME_ID}?tab=review", "HIKARU"),
])
def test_the_name_and_the_link_as_a_student_writes_them(link, name):
    assert "1. d4 d5" in chesscom_game_of_player(link, name, ChessCom().client())


@pytest.mark.unit
def test_a_player_chesscom_does_not_know():
    with pytest.raises(GameUrlError) as refusal:
        chesscom_game_of_player(LINK, "nobody_here", ChessCom().client())
    assert refusal.value.code == "player_not_found:Chess.com"
    for not_a_name in ("ab", "имя", "two words", "x" * 26, ""):
        with pytest.raises(GameUrlError) as refusal:
            chesscom_game_of_player(LINK, not_a_name, ChessCom().client())
        assert refusal.value.code == "player_not_found:Chess.com"


@pytest.mark.unit
def test_a_player_who_was_not_in_the_game():
    other = {u: [_game(GAME_ID + 3 + i * 7) for i in range(100)] for u in archives()}   # the same months, other games
    site = ChessCom({"gothamchess": {u.replace("hikaru", "gothamchess"): g for u, g in other.items()}})
    with pytest.raises(GameUrlError) as refusal:
        chesscom_game_of_player(LINK, "GothamChess", site.client())
    assert refusal.value.code == "not_players_game:Chess.com" and site.reads <= 12


@pytest.mark.unit
def test_a_daily_game_is_looked_for_among_daily_games():
    """Daily games are numbered on their own count — a live game's number is never compared with them — and are
    looked for from the latest month back."""
    months = archives()
    recent = list(months)[-3]                                    # among the live games of a recent month
    months[recent].append(_game(777, kind="daily", pgn='[White "Hikaru"]\n[Black "x"]\n[Result "*"]\n\n1. e4 *\n'))
    pgn = chesscom_game_of_player("https://www.chess.com/game/daily/777", "hikaru", ChessCom({"hikaru": months}).client())
    assert "1. e4" in pgn


@pytest.mark.unit
def test_the_link_alone_is_refused_and_with_a_name_it_is_the_game():
    site = ChessCom()
    with pytest.raises(GameUrlError) as refusal:
        fetch_game_by_url(LINK, client=site.client())
    assert refusal.value.code == "unreachable:Chess.com"
    out = fetch_game_by_url(LINK, client=site.client(), username="Hikaru")
    assert out["source"] == "chesscom" and out["white"] == "Hikaru" and out["black"] == "Gravity_Chess"
    assert not [u for u in site.asked[1:] if "www.chess.com" in u]   # with a name the refused page is not asked again


@pytest.mark.unit
def test_the_pages_import_takes_the_name(monkeypatch):
    from fastapi.testclient import TestClient

    from src.server import app

    ChessCom().install(monkeypatch)
    client = TestClient(app)
    alone = client.post("/api/coach/import-url", headers={"X-User-Id": "u"}, json={"url": LINK})
    assert alone.status_code == 502 and alone.json()["detail"] == "unreachable:Chess.com"
    named = client.post("/api/coach/import-url", headers={"X-User-Id": "u"}, json={"url": LINK, "username": "Hikaru"})
    assert named.status_code == 200 and named.json()["white"] == "Hikaru"
    wrong = client.post("/api/coach/import-url", headers={"X-User-Id": "u"}, json={"url": LINK, "username": "nobody_here"})
    assert wrong.status_code == 400 and wrong.json()["detail"] == "player_not_found:Chess.com"
