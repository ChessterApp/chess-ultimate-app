"""Chess.com as the production coach meets it (tests): the game's own page refused (Cloudflare), the public API
answering — a player's monthly archives, each with its games."""

from __future__ import annotations

import httpx

_Client = httpx.Client

GAME_ID = 97872578329
LINK = f"https://www.chess.com/game/live/{GAME_ID}"
PGN = ('[Event "Live Chess"]\n[Site "Chess.com"]\n[Date "2024.01.01"]\n[White "Hikaru"]\n[Black "Gravity_Chess"]\n'
       '[Result "1-0"]\n[WhiteElo "3350"]\n[BlackElo "3041"]\n\n1. d4 d5 2. e3 Nf6 3. c4 dxc4 4. Bxc4 e6 1-0\n')


def _game(number: int, kind: str = "live", pgn: str = "") -> dict:
    return {"url": f"https://www.chess.com/game/{kind}/{number}",
            "pgn": pgn or f'[White "a"]\n[Black "b"]\n[Result "1-0"]\n\n1. e4 e5 1-0\n'}


def archives(months: int = 40, target_month: int = 6) -> dict:
    """{archive url: its games} for a player with *months* of games, a hundred live games in each, their numbers
    growing with time; the game of the link is in month *target_month* (from the oldest, 0-based). Two months hold
    daily games only — on their own count — as real archives do."""
    out = {}
    for m in range(months):
        url = f"https://api.chess.com/pub/player/hikaru/games/{2021 + m // 12}/{m % 12 + 1:02d}"
        if m in (3, 17):
            out[url] = [_game(500 + m, kind="daily")]
            continue
        base = GAME_ID + (m - target_month) * 1_000_000
        games = [_game(base + i * 7 + 1) for i in range(100)]
        if m == target_month:
            games[40] = _game(GAME_ID, pgn=PGN)
        out[url] = games
    return out


class ChessCom:
    """A transport for both of Chess.com's hosts; ``reads`` counts the archives read."""

    def __init__(self, players: dict = None, page: int = 403):
        self.players = players if players is not None else {"hikaru": archives()}
        self.page = page
        self.reads = 0
        self.asked: list = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        self.asked.append(url)
        if request.url.host == "www.chess.com":
            return httpx.Response(self.page, text="Just a moment...", headers={"cf-mitigated": "challenge"})
        for name, months in self.players.items():
            if url == f"https://api.chess.com/pub/player/{name}/games/archives":
                return httpx.Response(200, json={"archives": list(months)})
            if url in months:
                self.reads += 1
                return httpx.Response(200, json={"games": months[url]})
        return httpx.Response(404, json={"code": 0, "message": "not found"})

    def client(self) -> httpx.Client:
        return _Client(transport=httpx.MockTransport(self))

    def install(self, monkeypatch) -> "ChessCom":
        """Every client the coach's server opens for a game link talks to this Chess.com."""
        from src.tools import game_url

        monkeypatch.setattr(game_url.httpx, "Client", lambda *a, **k: self.client())
        return self
