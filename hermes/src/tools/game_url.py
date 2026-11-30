"""Tool: import_game_from_url — a game by its Lichess or Chess.com link.

The student pastes a link ("https://lichess.org/kAdOQKeh/black",
"https://www.chess.com/game/live/184239477800") and the coach loads the game
on the board. Lichess exports a PGN directly. Chess.com has no per-game PGN
endpoint: the game page's JSON callback carries the headers and the move list
in Chess.com's compact "TCN" encoding, which is decoded here and verified move
by move with python-chess; if that fails, the public monthly archive of the
white player is searched for the game's URL as a fallback.

``fetch_game_by_url`` is shared by the tool and the ``/api/coach/import-url``
endpoint (the web page calls the endpoint straight from a pasted link, without
a model round-trip).
"""

from __future__ import annotations

import json
import logging
import re
from typing import Optional
from urllib.parse import urlparse

import chess
import chess.pgn
import httpx

from tools.registry import registry

logger = logging.getLogger(__name__)

TIMEOUT = 20.0
USER_AGENT = "ChessterCoach/1.0 (+https://chesster.io)"

_LICHESS_ID = re.compile(r"^/([A-Za-z0-9]{8})(?:[A-Za-z0-9]{4})?(?:/|$)")
_CHESSCOM_ID = re.compile(r"/game/(?:live|daily|computer)/(\d+)|/(?:analysis/)?game/(?:live|daily)/(\d+)|/live/game/(\d+)|/game/(\d+)")

# Chess.com TCN: two characters per move, each an index into this alphabet
# (0..63 = squares a1..h8 rank by rank; a destination > 63 encodes a promotion).
_TCN = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!?{~}(^)[_]@#$,./&-*++="
_TCN_PROMO = "qnrbkp"


class GameUrlError(ValueError):
    """A link that is not a supported game URL, or a game that could not be fetched.

    ``code`` is what the site and the app read to say it in the student's language (28.11 — the English text itself
    reached the student: «Не удалось загрузить партию по ссылке: Could not reach the site the link points to»):
    ``not_game``, ``not_found:<site>``, ``rate_limited:<site>``, ``unreachable:<site>``, ``no_moves``,
    ``variant:<name>``. The message stays the English words the model reads."""

    def __init__(self, message: str, code: Optional[str] = None):
        super().__init__(message)
        self.code = code or (message if message.startswith("variant:") else "failed")


_SITE = {"lichess": "Lichess", "chesscom": "Chess.com"}


def parse_game_url(url: str) -> tuple[str, str]:
    """('lichess' | 'chesscom', game id) for a supported link; raises GameUrlError."""
    raw = (url or "").strip()
    if not raw:
        raise GameUrlError("Empty link.", "not_game")
    if not re.match(r"^https?://", raw, re.I):
        raw = "https://" + raw
    parsed = urlparse(raw)
    host = (parsed.hostname or "").lower()
    path = parsed.path or "/"
    if host in ("lichess.org", "www.lichess.org", "lichess.com"):
        # /kAdOQKeh, /kAdOQKeh/black, /kAdOQKehXXXX (12-char player-side id), /game/export/kAdOQKeh
        m = re.match(r"^/(?:game/export/|embed/game/|study/[^/]+/)?([A-Za-z0-9]{8})(?:[A-Za-z0-9]{4})?(?:/|$)", path)
        if m:
            return "lichess", m.group(1)
        raise GameUrlError("This Lichess link does not point to a game.", "not_game")
    if host.endswith("chess.com"):
        m = _CHESSCOM_ID.search(path)
        if m:
            return "chesscom", next(g for g in m.groups() if g)
        raise GameUrlError("This Chess.com link does not point to a game.", "not_game")
    raise GameUrlError("Only Lichess and Chess.com game links are supported.", "not_game")


def looks_like_game_url(text: str) -> bool:
    try:
        parse_game_url(text)
        return True
    except GameUrlError:
        return False


# ── Lichess ────────────────────────────────────────────────────────────────


def _lichess_pgn(game_id: str, client: httpx.Client) -> str:
    resp = client.get(
        f"https://lichess.org/game/export/{game_id}",
        params={"clocks": "false", "evals": "false", "literate": "false"},
        headers={"Accept": "application/x-chess-pgn", "User-Agent": USER_AGENT},
    )
    if resp.status_code == 404:
        raise GameUrlError("Lichess does not know this game (private or wrong id).", "not_found:Lichess")
    if resp.status_code == 429:
        raise GameUrlError("Lichess rate limit — try again in a minute.", "rate_limited:Lichess")
    resp.raise_for_status()
    return resp.text.strip()


# ── Chess.com ──────────────────────────────────────────────────────────────


def decode_tcn(tcn: str) -> list[str]:
    """Chess.com move list → UCI moves (without legality check)."""
    moves: list[str] = []
    if len(tcn) % 2:
        raise GameUrlError("Odd-length Chess.com move list.")
    for i in range(0, len(tcn), 2):
        try:
            a = _TCN.index(tcn[i])
            b = _TCN.index(tcn[i + 1])
        except ValueError as exc:
            raise GameUrlError("Unknown character in Chess.com move list.") from exc
        promo = ""
        if b > 63:
            promo = _TCN_PROMO[(b - 64) // 3]
            b = a + (-8 if a < 16 else 8) + ((b - 64) % 3) - 1
        moves.append(_sq(a) + _sq(b) + promo)
    return moves


def _sq(index: int) -> str:
    return "abcdefgh"[index % 8] + str(index // 8 + 1)


def _pgn_from_moves(headers: dict, uci_moves: list[str]) -> str:
    """Build a PGN from headers + UCI moves, verifying every move is legal."""
    start_fen = headers.get("FEN") if headers.get("SetUp") in ("1", 1, True) else None
    board = chess.Board(start_fen) if start_fen else chess.Board()
    game = chess.pgn.Game()
    for tag in ("Event", "Site", "Date", "Round", "White", "Black", "Result", "ECO",
                "WhiteElo", "BlackElo", "TimeControl", "Termination", "Opening"):
        if headers.get(tag) not in (None, ""):
            game.headers[tag] = str(headers[tag])
    if start_fen and start_fen != chess.STARTING_FEN:
        game.headers["SetUp"] = "1"
        game.headers["FEN"] = start_fen
        game.setup(board)
    node = game
    for uci in uci_moves:
        try:
            move = chess.Move.from_uci(uci)
        except ValueError as exc:  # chess.InvalidMoveError is a ValueError
            raise GameUrlError(f"Decoded move {uci} is not a move — move list not understood.") from exc
        if move not in board.legal_moves:
            raise GameUrlError(f"Decoded move {uci} is illegal — move list not understood.")
        node = node.add_variation(move)
        board.push(move)
    game.headers["Result"] = str(headers.get("Result") or "*")
    exporter = chess.pgn.StringExporter(headers=True, variations=False, comments=False)
    return game.accept(exporter)


def _chesscom_archive_pgn(headers: dict, game_id: str, client: httpx.Client) -> Optional[str]:
    """Fallback: the white player's monthly archive on the public API."""
    white = str(headers.get("White") or "").strip()
    date = str(headers.get("Date") or "")
    m = re.match(r"(\d{4})\.(\d{2})", date)
    if not white or not m:
        return None
    resp = client.get(
        f"https://api.chess.com/pub/player/{white.lower()}/games/{m.group(1)}/{m.group(2)}",
        headers={"User-Agent": USER_AGENT},
    )
    if resp.status_code != 200:
        return None
    for g in resp.json().get("games", []):
        if str(g.get("url", "")).rstrip("/").endswith(f"/{game_id}") and g.get("pgn"):
            return g["pgn"]
    return None


# ── Chess.com by a player's name (the public API) ────────────────────────────────────────────────────────────────
# Chess.com's public API has no «game by its number»: a game is reached through a player — the list of their monthly
# archives, and the games of a month. The page's own data (``_chesscom_pgn``) is refused to the production coach's
# address (tester 28.11, twice), so when the link alone does not give the game the student is asked for the name of
# one of its players, and the game is found among that player's games by its number (29–30.11).

CHESSCOM_USER = re.compile(r"^[A-Za-z0-9_-]{3,25}$")
# How many archives one search may read: a binary search over a player's months needs seven for ten years of them.
ARCHIVE_READS = 12
_GAME_KIND = re.compile(r"/game/(live|daily)/(\d+)|/(live|daily)/game/(\d+)")


def _kind_and_id(url: str) -> tuple:
    m = _GAME_KIND.search(url or "")
    if not m:
        return None, None
    kind, number = (m.group(1), m.group(2)) if m.group(1) else (m.group(3), m.group(4))
    return kind, int(number)


def chesscom_game_of_player(url: str, username: str, client: httpx.Client = None) -> str:
    """The PGN of the Chess.com game behind *url*, found among the games of *username* — one of its players.

    The numbers of Chess.com's live games grow with time (and so do the daily ones, on their own count), so the month
    is found by the number: the middle archive of the player's list is read, and the search goes on in the later or
    the earlier half as the game's number lies above or below that month's. A game older than a year is as near as
    last week's, and a player with thousands of games a month costs a handful of reads. (A daily game is looked for
    in the latest months instead: see below.)

    Raises GameUrlError: ``player_not_found:Chess.com`` (no such player), ``not_players_game:Chess.com`` (the player
    has no such game), ``unreachable:Chess.com`` (the public API did not answer)."""
    provider, game_id = parse_game_url(url)
    name = (username or "").strip().lstrip("@")
    if provider != "chesscom" or not CHESSCOM_USER.match(name):
        raise GameUrlError("Not a Chess.com game link and a Chess.com username.", "player_not_found:Chess.com")
    kind, _ = _kind_and_id(url if re.match(r"^https?://", url.strip(), re.I) else "https://" + url.strip())
    kind = kind or "live"
    target = int(game_id)
    own = client is None
    client = client or httpx.Client(timeout=TIMEOUT, follow_redirects=True)
    headers = {"User-Agent": USER_AGENT, "Accept": "application/json"}
    try:
        listing = client.get(f"https://api.chess.com/pub/player/{name.lower()}/games/archives", headers=headers)
        if listing.status_code == 404:
            raise GameUrlError(f"Chess.com has no player «{name}».", "player_not_found:Chess.com")
        if listing.status_code != 200:
            raise GameUrlError(f"Chess.com's public API answered HTTP {listing.status_code}.", "unreachable:Chess.com")
        archives = [a for a in (listing.json().get("archives") or []) if isinstance(a, str)]

        def numbers_of(archive: str) -> tuple:
            """(the game's PGN when this month holds it, the numbers of the month's games of the link's kind)."""
            month = client.get(archive, headers=headers)
            games = (month.json().get("games") or []) if month.status_code == 200 else []
            seen = []
            for g in games:
                g_kind, g_id = _kind_and_id(str(g.get("url") or ""))
                if g_kind != kind or g_id is None:
                    continue
                if g_id == target and g.get("pgn"):
                    return g["pgn"], seen
                seen.append(g_id)
            return None, seen

        if kind == "daily":
            # Daily games are few and far between in most players' months: a month without one says nothing of
            # where the number lies, so they are read from the latest back — a daily game someone brings is a
            # recent one.
            for archive in archives[::-1][:ARCHIVE_READS]:
                pgn, _ = numbers_of(archive)
                if pgn:
                    return pgn
            raise GameUrlError(f"«{name}» has no daily game with this number in their last months on Chess.com.",
                               "not_players_game:Chess.com")
        lo, hi, reads = 0, len(archives) - 1, 0
        while lo <= hi and reads < ARCHIVE_READS:
            mid = (lo + hi) // 2
            pgn, numbers = numbers_of(archives[mid])
            reads += 1
            if pgn:
                return pgn
            if not numbers:
                # a month with no game of this kind says nothing of where the number lies: it is taken out, and
                # the search goes on over the rest
                archives.pop(mid)
                hi -= 1
            elif target < min(numbers):
                hi = mid - 1
            elif target > max(numbers):
                lo = mid + 1
            else:
                break       # within this month's numbers and not among them: not a game of this player's
    except httpx.HTTPError as exc:
        logger.warning("chess.com public API for %s: %s: %s", name, type(exc).__name__, exc)
        raise GameUrlError(f"Could not reach Chess.com's public API: {exc}", "unreachable:Chess.com") from exc
    finally:
        if own:
            client.close()
    raise GameUrlError(f"«{name}» has no game with this number on Chess.com.", "not_players_game:Chess.com")


def _chesscom_pgn(game_id: str, client: httpx.Client) -> str:
    resp = client.get(
        f"https://www.chess.com/callback/live/game/{game_id}",
        headers={"User-Agent": USER_AGENT, "Accept": "application/json"},
    )
    if resp.status_code == 404:
        raise GameUrlError("Chess.com does not know this game.", "not_found:Chess.com")
    if resp.status_code == 429:
        raise GameUrlError("Chess.com rate limit — try again in a minute.", "rate_limited:Chess.com")
    try:
        data = resp.json() if resp.status_code == 200 else None
    except ValueError:
        data = None
    if not isinstance(data, dict):
        # What Chess.com answered, for the log: a Cloudflare refusal of the server's address (403 with «cf-mitigated:
        # challenge», or a 200 that is an HTML page) is told from a site that is down (tester 28.11: every Chess.com
        # link failed on the production coach while Lichess, and the same request from another host, worked).
        logger.warning("chess.com callback for game %s: HTTP %s, content-type %s, cf-mitigated %s",
                       game_id, resp.status_code, resp.headers.get("content-type"), resp.headers.get("cf-mitigated"))
        raise GameUrlError(f"Chess.com did not give the game (HTTP {resp.status_code}).", "unreachable:Chess.com")
    game = data.get("game") or {}
    headers = game.get("pgnHeaders") or {}
    if not headers.get("White") or not headers.get("Black"):
        raise GameUrlError("Chess.com returned no game data for this link.", "not_found:Chess.com")
    # Another chess variant, read before the moves (tester 23.11: a Chess960 game from Chess.com came back «could not
    # load the game» — its TCN moves were rebuilt on the standard board, which drops the «Variant» header, and failed).
    variant = _chesscom_variant(headers, game)
    if variant:
        raise GameUrlError(f"variant:{variant}")
    tcn = game.get("moveList") or ""
    if tcn:
        try:
            return _pgn_from_moves(headers, decode_tcn(tcn))
        except GameUrlError as exc:
            logger.info("chess.com TCN decode failed for %s (%s); trying the archive", game_id, exc)
    pgn = _chesscom_archive_pgn(headers, game_id, client)
    if not pgn:
        raise GameUrlError("Could not read the moves of this Chess.com game.", "no_moves")
    return pgn


_CHESSCOM_TYPES = {"chess960": "Chess960", "crazyhouse": "Crazyhouse", "bughouse": "Bughouse",
                   "kingofthehill": "King of the Hill", "threecheck": "Three-check", "oddschess": "Odds chess"}


def _chesscom_variant(headers: dict, game: dict) -> Optional[str]:
    """The variant of a Chess.com game other than chess (its «Variant» header, else its game type), or None."""
    variant = str(headers.get("Variant") or "").strip()
    if variant and variant.lower() not in STANDARD_VARIANTS:
        return variant
    for key in ("typeName", "type", "gameType", "rules"):
        kind = re.sub(r"[^a-z0-9]", "", str(game.get(key) or "").lower())
        if kind in _CHESSCOM_TYPES:
            return _CHESSCOM_TYPES[kind]
    return None


# ── Shared ─────────────────────────────────────────────────────────────────


def _header(pgn: str, tag: str) -> str:
    m = re.search(rf'^\[{tag} "([^"]*)"\]', pgn, re.M)
    return m.group(1) if m else ""


def _int(value: str) -> Optional[int]:
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


STANDARD_VARIANTS = frozenset({"standard", "from position", "chess"})


def fetch_game_by_url(url: str, client: httpx.Client = None, username: Optional[str] = None) -> dict:
    """PGN and headers of the game behind a Lichess / Chess.com link. *username*: a Chess.com player of the game —
    then it is found among that player's games on the public API (``chesscom_game_of_player``), and the link's own
    page is not asked.

    Raises GameUrlError with a student-readable message on anything expected
    (bad link, unknown game, rate limit); network errors propagate as httpx
    exceptions for the caller to report.
    """
    provider, game_id = parse_game_url(url)
    own = client is None
    client = client or httpx.Client(timeout=TIMEOUT, follow_redirects=True)
    try:
        if provider == "chesscom" and username:
            pgn = chesscom_game_of_player(url, username, client)
        else:
            pgn = _lichess_pgn(game_id, client) if provider == "lichess" else _chesscom_pgn(game_id, client)
    except httpx.HTTPError as exc:
        # the site did not answer (a timeout, a refused connection, an error status): said as such, logged with why
        logger.warning("%s game %s: %s: %s", _SITE[provider], game_id, type(exc).__name__, exc)
        raise GameUrlError(f"Could not reach {_SITE[provider]}: {exc}", f"unreachable:{_SITE[provider]}") from exc
    finally:
        if own:
            client.close()
    if not pgn or "1." not in pgn and "1-0" not in pgn:
        raise GameUrlError("The game has no moves.", "no_moves")
    # Another game than chess (Lichess / Chess.com «Variant»: Chess960, Crazyhouse, Atomic…): the board of the site and
    # the app holds none of them, and the review reads its moves by the usual rules (tester 20.11: a Chess960 game left
    # the earlier game on the board while the coach reviewed this one). The page tells it by this code.
    variant = _header(pgn, "Variant")
    if variant and variant.strip().lower() not in STANDARD_VARIANTS:
        raise GameUrlError(f"variant:{variant.strip()}")
    plies = len(re.sub(r"\{[^}]*\}", "", pgn.split("\n\n", 1)[-1]).replace("\n", " ").split()) if "\n\n" in pgn else 0
    return {
        "source": provider,
        "game_id": game_id,
        "url": url.strip(),
        "pgn": pgn,
        "white": _header(pgn, "White") or "?",
        "black": _header(pgn, "Black") or "?",
        "white_elo": _int(_header(pgn, "WhiteElo")),
        "black_elo": _int(_header(pgn, "BlackElo")),
        "result": _header(pgn, "Result") or "*",
        "date": _header(pgn, "UTCDate") or _header(pgn, "Date"),
        "event": _header(pgn, "Event"),
        "eco": _header(pgn, "ECO"),
        "opening": _header(pgn, "Opening"),
        "plies_hint": plies,
    }


IMPORT_URL_SCHEMA = {
    "name": "import_game_from_url",
    "description": (
        "Fetch a game by its Lichess or Chess.com link (e.g. https://lichess.org/kAdOQKeh or "
        "https://www.chess.com/game/live/184239477800). Returns the PGN and headers. "
        "Then call board_control with action_type=load_pgn and the returned pgn to show it, "
        "and use find_critical_moments to review it."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "url": {"type": "string", "description": "The game link the student pasted."},
            "username": {"type": "string", "description": (
                "Chess.com only: the username of one of the game's players, when the student has told it — the game "
                "is then found among that player's games. Use it after a first call answered «unreachable:Chess.com».")},
        },
        "required": ["url"],
    },
}


ASK_PLAYER_HINT = (
    "Chess.com does not give a game by its link alone. Ask the student, in their language, for the Chess.com USERNAME "
    "of one of the two players (their own, if it is their game): the system then finds the game by that name — it does "
    "so itself when they answer with the name, you need not call anything. If they do not know a name: on the game's "
    "page on Chess.com — «Поделиться» (Share) → «PGN» → copy, then paste it here. Do not ask for the PGN first.")


# A Chess.com username on its own in the student's words: «Hikaru», «ник hikaru», «это gravity_chess».
_USERNAME_WORD = re.compile(r"(?<![\w@./-])@?([A-Za-z][A-Za-z0-9_-]{2,24})(?![\w./-])")


def player_named(text: Optional[str]) -> Optional[str]:
    """The Chess.com username the student's words give in answer to «whose game is it?» — one name, in a few words —
    or None for anything else (a question, a sentence, two names)."""
    words = (text or "").strip()
    names = _USERNAME_WORD.findall(words)
    return names[0] if len(names) == 1 and len(words.split()) <= 6 else None


def chesscom_link_in(text: Optional[str]) -> Optional[str]:
    """The Chess.com game link among the student's words, or None."""
    for word in (text or "").split():
        word = word.strip("«»\"'()<>,;")
        try:
            if parse_game_url(word)[0] == "chesscom":
                return word
        except GameUrlError:
            continue
    return None


def remember_link(session, url: str) -> None:
    """Chess.com did not give the game behind *url*: the session keeps the link, and the student's next words that
    name a player are answered with the game (src/server._link_prestep)."""
    if session is not None:
        session._pending_link = {"url": url.strip(), "turn": session.user_turns()}


def _handle_import_game_from_url(args: dict, **kwargs) -> str:
    url = str(args.get("url") or "").strip()
    username = str(args.get("username") or "").strip() or None
    try:
        result = fetch_game_by_url(url, username=username)
        result["hint"] = "Call board_control(action_type='load_pgn', pgn=<pgn>) to put the game on the board."
    except GameUrlError as exc:
        result = {"error": str(exc), "code": exc.code, "url": url}
        if exc.code == "unreachable:Chess.com" and not username:
            try:
                from src.sessions import session_for

                remember_link(session_for(kwargs), url)
            except Exception:  # noqa: BLE001 — the hint is still given
                pass
            result["student_hint"] = ASK_PLAYER_HINT
        elif exc.code == "player_not_found:Chess.com":
            result["student_hint"] = ("Tell the student that Chess.com has no player with that username and ask them "
                                      "to check its spelling — or to paste the game's PGN (Share → PGN on its page).")
        elif exc.code == "not_players_game:Chess.com":
            result["student_hint"] = ("Tell the student that this player has no game with that link on Chess.com — "
                                      "ask for the other player's username, or for the game's PGN (Share → PGN).")
    except httpx.HTTPError as exc:
        result = {"error": f"Could not reach the site: {exc}", "url": url}
    return json.dumps(result, ensure_ascii=False)


registry.register(
    name="import_game_from_url",
    toolset="chess",
    schema=IMPORT_URL_SCHEMA,
    handler=_handle_import_game_from_url,
    description="Fetch a game by its Lichess / Chess.com link.",
    emoji="🔗",
)
