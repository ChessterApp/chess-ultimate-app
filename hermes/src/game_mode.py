"""Game mode: the student plays a game against the coach on a session board.

The game lives on a board of kind ``game`` (migration 018 reserved
``game_state`` for it), so it survives reloads and appears in the session
like any other board. Moves are made by the engine at a chosen strength
(``src/game_engine.py``); the model never plays — it only comments.

Per student move the engine also evaluates the position before and after
(depth 12, a fraction of a second), so every move gets a verdict — ok /
inaccuracy / mistake / blunder — and the better move when there was one.
The client decides, from ``comment_wanted`` and the game's comment mode,
whether to ask for a coach comment (a separate, tool-free streamed call:
see ``comment_prompt``). When the student asks the coach something during
the game, ``game_context`` puts the game into that turn's prompt so hints
stay hints and the coach never moves for the student.
"""

from __future__ import annotations

import io
import logging
import random
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from typing import Optional

import chess
import chess.pgn

from src.boards import Board
from src.game_engine import clamp_elo, get_engine

logger = logging.getLogger(__name__)

# One game is changed by one call at a time (2026-10-23, Alexander's phone: the voice model and the site
# both played the student's «E4» — in parallel, both read the start position, both appended «e4», and
# every call after that failed on the second e4: «IllegalMoveError: illegal san: 'e4'»).
_BOARD_LOCKS: dict = {}
_BOARD_LOCKS_GUARD = threading.Lock()
# A second start of the same game within this time (the site's and the model's calls for one request) is
# the same game, not a restart.
SAME_START_WINDOW_S = 20.0
# Said with every game start: the coach suggested the first move unasked — «жду е2-е4» (the best move of the
# position, voice) and «начни с e5» after 1.Nf3, which hangs a pawn (text) — prod runs 28.10.
NO_MOVE_TIP = "Do not suggest which move to play — the student chooses their moves (no move names)."


def board_lock(board_rec) -> threading.Lock:
    key = getattr(board_rec, "id", None) or id(board_rec)
    with _BOARD_LOCKS_GUARD:
        lock = _BOARD_LOCKS.get(key)
        if lock is None:
            lock = _BOARD_LOCKS[key] = threading.Lock()
        return lock

COMMENT_MODES = ("quiet", "mistakes", "every")
DEFAULT_COMMENT_MODE = "mistakes"

# cp lost by the student's move (from their point of view) → verdict
BLUNDER_CP = 300
MISTAKE_CP = 100
INACCURACY_CP = 50
BETTER_CP = 60  # from here a side «stands better» in a comment's facts — the answer check's own line (0.6 pawns)

MAX_GAME_PLIES = 400


class GameError(ValueError):
    """A request the rules do not allow (not your turn, illegal move, game over)."""


# ── state ──────────────────────────────────────────────────────────────────


def new_game_state(student_color: str, elo: int, comment_mode: str, start_fen: Optional[str] = None) -> dict:
    return {
        "student_color": student_color,
        # The position the game began in when it is not the initial one: «давай сыграем с этой позиции» on a pasted
        # endgame started the game from the initial position (tester 04.12). None — the initial position.
        "start_fen": start_fen or None,
        "engine_elo": clamp_elo(elo),
        "comment_mode": comment_mode if comment_mode in COMMENT_MODES else DEFAULT_COMMENT_MODE,
        "status": "playing",          # playing | finished
        "result": None,               # 1-0 | 0-1 | 1/2-1/2
        "termination": None,          # checkmate | stalemate | insufficient | repetition | fifty_moves | resign | move_limit
        "winner": None,               # student | engine | None
        "moves": [],                  # SAN, from the start position — the main line
        "variations": [],             # lines taken back and left in the notation: {at_ply, moves, at} (Alexander, 26.10)
        "annotations": [],            # one per student move: {ply, san, verdict, cp_loss, best, eval_after}
        "started_at": time.time(),
        "finished_at": None,
    }


def start_board(state: Optional[dict]) -> chess.Board:
    """The position *state*'s game began in: the initial position, or the one it was started from (start_fen)."""
    fen = (state or {}).get("start_fen")
    if fen:
        try:
            return chess.Board(fen)
        except ValueError:
            logger.warning("game start position unreadable (%r): read from the initial position", fen)
    return chess.Board()


def _replay(moves: list[str], start: Optional[str] = None) -> chess.Board:
    """The position after *moves* played from *start* (a FEN; None — the initial position) — up to the first move
    that cannot be played there: a game record broken by two parallel calls (see board_lock) is read as far as it
    goes, never raised on. A game's own record is read with ``replay(state)``, which knows where the game began."""
    try:
        board = chess.Board(start) if start else chess.Board()
    except ValueError:
        board = chess.Board()
    for san in moves:
        try:
            board.push_san(san)
        except ValueError:
            logger.warning("game record broken at ply %d (%r after %s): read up to there", len(board.move_stack) + 1,
                           san, " ".join(moves[: len(board.move_stack)]) or "the start")
            break
    return board


def replay(state: dict, plies: Optional[int] = None) -> chess.Board:
    """The position of *state*'s game after its first *plies* moves (all of them when None), from where it began."""
    moves = list(state.get("moves") or [])
    if plies is not None:
        moves = moves[: max(0, min(int(plies), len(moves)))]
    return _replay(moves, state.get("start_fen"))


def ply_base(state: Optional[dict]) -> int:
    """Half-moves before the game's first move, counted as a game from the initial position counts them: 0 for such a
    game; a game started from a position numbers its moves as that position does (its FEN's move number and side to
    move), as the PGN with its FEN header shows them on the site and in the app."""
    if not (state or {}).get("start_fen"):
        return 0
    board = start_board(state)
    return (max(1, board.fullmove_number) - 1) * 2 + (0 if board.turn == chess.WHITE else 1)


def engine_moves_first(state: Optional[dict]) -> bool:
    """The engine made the game's first move: the side to move at the start is not the student's."""
    return (start_board(state).turn == chess.WHITE) != ((state or {}).get("student_color") == "white")


def _repair(state: dict, board: chess.Board) -> bool:
    """Cut the game record at the broken move *board* stopped at; True when something was cut."""
    kept = len(board.move_stack)
    if kept >= len(state.get("moves") or []):
        return False
    state["moves"] = state["moves"][:kept]
    state["annotations"] = [a for a in state.get("annotations") or [] if a.get("ply", 0) <= kept]
    return True


def _just_played(state: dict, move_str: str, parse=None) -> Optional[tuple[dict, Optional[dict]]]:
    """(the student's last move's annotation, the engine's reply) when *move_str* is that very move — a
    second call for the move already played (the model's and the site's calls for one «e4»); else None.
    *parse*(board, text) → Move or None reads the words (the tools' own reader); default: SAN or UCI."""
    parse = parse or _parse_student_move
    annotations = state.get("annotations") or []
    if not annotations:
        return None
    last = annotations[-1]
    ply = int(last.get("ply") or 0)
    moves = state.get("moves") or []
    if ply < 1 or ply > len(moves):
        return None
    before = replay(state, ply - 1)
    if len(before.move_stack) != ply - 1:
        return None
    try:
        move = parse(before, move_str)
    except (GameError, ValueError):
        return None
    if move is None or before.san(move) != moves[ply - 1]:
        return None
    reply = moves[ply] if len(moves) > ply else None
    engine = None
    if reply:
        after = before.copy(stack=False)
        after.push(move)
        try:
            engine = {"san": reply, "uci": after.parse_san(reply).uci()}
        except ValueError:
            engine = {"san": reply, "uci": None}
    return {**last, "uci": move.uci()}, engine


def numbered_from(moves: list, start_ply: int) -> str:
    """«3.Nc3 Nf6 4.a3 Bf5» for *moves* played after *start_ply* plies."""
    out = []
    for i, san in enumerate(moves):
        ply = start_ply + i + 1
        if ply % 2 == 1:
            out.append(f"{(ply + 1) // 2}.{san}")
        elif not out:
            out.append(f"{ply // 2}...{san}")
        else:
            out.append(san)
    return " ".join(out)


def _cut(state: dict, ply: int) -> list:
    """The record cut to *ply* plies; the moves cut off are kept as a variation at that ply (the notation keeps
    every line the game went through — Alexander, 26.10: «оригинальные варианты сохраняются, просто в нотации
    добавляется новая линия»). Returns the moves cut off."""
    moves = state.get("moves") or []
    ply = max(0, min(int(ply), len(moves)))
    gone = list(moves[ply:])
    variations = state.setdefault("variations", [])
    # Lines kept further along the part of the main line being cut: re-rooted at the cut, or they would hang off a
    # position that is no longer in the game (audit 26.10: two takebacks in a row left an orphan in the PGN).
    rerooted = []
    for v in list(variations):
        at = int(v.get("at_ply", -1))
        if at > ply:
            variations.remove(v)
            rerooted.append({"at_ply": ply, "moves": list(moves[ply:at]) + list(v.get("moves") or []), "at": v.get("at")})
    for line in [gone] + [r["moves"] for r in rerooted]:
        if not line:
            continue
        same = next((v for v in variations if int(v.get("at_ply", -1)) == ply
                     and list(v.get("moves") or [])[: len(line)] == line), None)
        if same is None:
            # a longer line at the same ply swallows a shorter one it starts with
            variations[:] = [v for v in variations if not (int(v.get("at_ply", -1)) == ply and line[: len(v.get("moves") or [])] == list(v.get("moves") or []))]
            variations.append({"at_ply": ply, "moves": line, "at": time.time()})
    state["moves"] = moves[:ply]
    state["annotations"] = [a for a in state.get("annotations") or [] if a["ply"] <= ply]
    return gone


def variations_text(state: dict) -> str:
    """One line per kept variation, for the model: «after 2...d6: 3.Bc4 g6 4.Qf3 Nf6»."""
    out = []
    for v in state.get("variations") or []:
        at = int(v.get("at_ply", 0))
        head = _moves_text((state.get("moves") or [])[:at], base=ply_base(state)) if at else "the start"
        out.append(f"after {head}: {numbered_from(list(v.get('moves') or []), ply_base(state) + at)}")
    return "\n".join(out)


def _pgn(state: dict, board: chess.Board) -> str:
    game = chess.pgn.Game()
    game.headers["Event"] = "Game with the coach"
    game.headers["Site"] = "chesster.io"
    game.headers["Date"] = time.strftime("%Y.%m.%d", time.gmtime(state.get("started_at") or time.time()))
    student = "Student"
    engine = f"Coach (Stockfish {state['engine_elo']})"
    game.headers["White"] = student if state["student_color"] == "white" else engine
    game.headers["Black"] = engine if state["student_color"] == "white" else student
    game.headers["Result"] = state.get("result") or "*"
    first = start_board(state)
    if state.get("start_fen"):
        game.setup(first)  # [SetUp "1"] [FEN "…"]: the site and the app show the game from where it began
    node = game
    walk = first
    nodes = [game]  # the node after each ply of the main line
    for san in state["moves"]:
        move = walk.parse_san(san)
        node = node.add_variation(move)
        walk.push(move)
        nodes.append(node)
    # The lines taken back, as variations at the ply they left the main line (chess.js on the site keeps the
    # main line; src/hooks/useGameMoveTree.pgnToTree shows the variations).
    for v in state.get("variations") or []:
        at = int(v.get("at_ply", 0))
        if at >= len(state["moves"]):
            # a line cut at the very end of the main line has no main move beside it: in PGN it would BECOME
            # the main line, so it stays out until the student plays on (the view and the model have it anyway)
            continue
        side = nodes[at]
        b = position_at(state, at)
        try:
            for san in v.get("moves") or []:
                move = b.parse_san(san)
                side = side.add_variation(move)
                b.push(move)
        except ValueError:
            continue  # a line that does not replay (a broken record) is left out
    return game.accept(chess.pgn.StringExporter(headers=True, variations=True, comments=False))


def _student_to_move(state: dict, board: chess.Board) -> bool:
    return (board.turn == chess.WHITE) == (state["student_color"] == "white")


def _finish(state: dict, board: chess.Board) -> bool:
    """Record the outcome if the game is over. Returns True when finished."""
    if state["status"] == "finished":
        return True
    outcome = board.outcome(claim_draw=True)
    if outcome is None and len(state["moves"]) >= MAX_GAME_PLIES:
        state.update({"status": "finished", "result": "1/2-1/2", "termination": "move_limit",
                      "winner": None, "finished_at": time.time()})
        return True
    if outcome is None:
        return False
    term = {
        chess.Termination.CHECKMATE: "checkmate",
        chess.Termination.STALEMATE: "stalemate",
        chess.Termination.INSUFFICIENT_MATERIAL: "insufficient",
        chess.Termination.THREEFOLD_REPETITION: "repetition",
        chess.Termination.FIVEFOLD_REPETITION: "repetition",
        chess.Termination.FIFTY_MOVES: "fifty_moves",
        chess.Termination.SEVENTYFIVE_MOVES: "fifty_moves",
    }.get(outcome.termination, "draw")
    winner = None
    if outcome.winner is not None:
        winner = "student" if (outcome.winner == chess.WHITE) == (state["student_color"] == "white") else "engine"
    state.update({"status": "finished", "result": outcome.result(), "termination": term,
                  "winner": winner, "finished_at": time.time()})
    return True


def _sync_board(board_rec: Board, state: dict, board: chess.Board) -> None:
    board_rec.game_state = state
    # A game from a set position has its PGN from the start (its FEN header): a client that loads the game's PGN shows
    # where it began even before the first move (the site restored a game with no moves as the initial position).
    board_rec.pgn = _pgn(state, board) if (state["moves"] or state.get("start_fen")) else ""
    board_rec.fen = board.fen()
    board_rec.ply = len(state["moves"])
    board_rec.annotations = {}
    board_rec.touch()


# ── engine helpers (patched in tests) ──────────────────────────────────────


# The evaluation of a student's move beside the engine's reply (_play_move_locked).
_side_searches = ThreadPoolExecutor(max_workers=4, thread_name_prefix="game-eval")


def _at_callers_priority(fn):
    """*fn* to run on another thread at the calling thread's engine-pool priority (src/engine_pool): a move played
    in an answer stays answer-time work."""
    from src import engine_pool

    level = engine_pool.current_priority()

    def run(*args, **kwargs):
        with engine_pool.priority(level):
            return fn(*args, **kwargs)

    return run


def _engine_move(fen: str, elo: int) -> str:
    return get_engine().choose_move(fen, elo)


def _evaluate(fen: str, pov: chess.Color) -> tuple[int, Optional[str]]:
    return get_engine().evaluate(fen, pov)


def _verdict(cp_loss: int) -> str:
    if cp_loss >= BLUNDER_CP:
        return "blunder"
    if cp_loss >= MISTAKE_CP:
        return "mistake"
    if cp_loss >= INACCURACY_CP:
        return "inaccuracy"
    return "ok"


# ── operations ─────────────────────────────────────────────────────────────


def _close_unfinished(session) -> None:
    """One game in progress in a session. A game still «playing» when another is started was left behind: the
    page lost the start (its restore closed the game it had just begun), or the student began anew elsewhere.
    Left on, it is the session's live game again as soon as the newer one ends — the game tools then played on it
    and the page showed its moves with «Ваш ход» in the review of the game just resigned (tester, 17.11). A game
    the student never moved in is dropped; one with their moves is closed as resigned, as «давай ещё раз» during a
    game closes the one it restarts, and stays among the session's boards."""
    for rec in list(getattr(session, "boards", None) or []):
        state = rec.game_state or {}
        if rec.kind != "game" or state.get("status") != "playing":
            continue
        opened_by_engine = 1 if engine_moves_first(state) else 0
        if len(state.get("moves") or []) <= opened_by_engine:
            session.remove_board(rec.id)
            continue
        try:
            with board_lock(rec):
                _resign_locked(session, rec)
        except GameError:
            logger.warning("game start: the unfinished game %s could not be closed", rec.id)


def playable_start(fen: Optional[str]) -> Optional[str]:
    """*fen* as a game's start position (normalised), or None for the initial position. Raises GameError, in words the
    coach can say, for a position no game can start from: not a legal position, or a game already over in it."""
    if not fen or not str(fen).strip():
        return None
    try:
        board = chess.Board(str(fen).strip())
    except ValueError as exc:
        raise GameError("This position cannot be read as a chess position.") from exc
    if not board.is_valid():
        raise GameError("This position is not a legal chess position, so no game can start from it.")
    if board.is_checkmate():
        raise GameError("It is already checkmate in this position: there is no game left to play.")
    if board.is_stalemate():
        raise GameError("It is already stalemate in this position: there is no game left to play.")
    if board.is_insufficient_material():
        raise GameError("Neither side can checkmate in this position (too little material): there is no game to play.")
    if board.board_fen() == chess.STARTING_BOARD_FEN and board.turn == chess.WHITE:
        return None  # the initial position: an ordinary game
    return board.fen()


def start_game(session, color: Optional[str] = "white", elo: int = 1500,
               comment_mode: str = DEFAULT_COMMENT_MODE, in_turn: bool = True,
               start_fen: Optional[str] = None) -> tuple[Board, dict]:
    """Create the game board (active) and, when it is not the student's move at the start, make the engine's first
    move. Returns (board record, the reply payload).

    *start_fen*: the position the game starts from — «давай сыграем с этой позиции» (tester 04.12: an endgame pasted
    on the board, the game began from the initial position); None — the initial position. A position no game can start
    from raises GameError. *color* None: the student plays the side to move there.

    A warm-up on is paused here (src/warmup.left_for_game): *in_turn* — started from a chat turn, whose answer the
    server ends with the break; else (the site's button) the payload's ``warmup_paused`` is the screen's to say."""
    start = playable_start(start_fen)
    board = chess.Board(start) if start else chess.Board()
    color = (color or ("white" if board.turn == chess.WHITE else "black")).lower()
    if color == "random":
        color = random.choice(("white", "black"))
    if color not in ("white", "black"):
        raise GameError("color must be white, black or random")
    _close_unfinished(session)
    state = new_game_state(color, elo, comment_mode, start_fen=start)
    board_rec = session.add_board(activate=True, kind="game", title="", orientation=color)
    engine_move = None
    if not _student_to_move(state, board):
        engine_move = _push_engine_move(state, board)
    _sync_board(board_rec, state, board)
    session.save_board(board_rec)
    payload = _payload(board_rec, state, board, student=None, engine=engine_move)
    try:
        # The screen is the game's now: a task that was up is left unsolved (src/tasks.py) — «дальше» after the game
        # brings it back.
        from src import tasks, warmup

        tasks.left_all(session)
        paused = warmup.left_for_game(session, in_turn=in_turn)
        session.persist_state()
    except Exception:  # noqa: BLE001 — bookkeeping never stops a game
        logger.debug("warm-up pause at the game's start failed", exc_info=True)
        paused = None
    if paused:
        payload["warmup_paused"] = paused
    return board_rec, payload


def _absorb_variations(state: dict) -> None:
    """The move just played is the first move of a kept line at that ply: the line now goes on from the next ply
    (prod 27.10: the engine replayed e5 and the notation showed «1… e5» next to «( 1… e5 2. Nf3 … )»)."""
    moves = state.get("moves") or []
    ply = len(moves) - 1
    if ply < 0:
        return
    variations = state.get("variations") or []
    for v in list(variations):
        vm = list(v.get("moves") or [])
        if int(v.get("at_ply", -1)) == ply and vm and vm[0] == moves[-1]:
            variations.remove(v)
            rest = vm[1:]
            if rest and not any(int(o.get("at_ply", -1)) == ply + 1 and list(o.get("moves") or [])[: len(rest)] == rest
                                for o in variations):
                variations.append({"at_ply": ply + 1, "moves": rest, "at": v.get("at")})


_PIECE_WORDS = {chess.PAWN: "pawn", chess.KNIGHT: "knight", chess.BISHOP: "bishop", chess.ROOK: "rook",
                chess.QUEEN: "queen", chess.KING: "king"}


def move_words(board: chess.Board, move: chess.Move) -> str:
    """*move* (legal on *board*, before it is played) in plain words: «pawn from c7 to c6», «knight from g8 to f6,
    takes the pawn on e4», «castles kingside». The voice coach said «мой конь на c6» for the engine's c6 (a pawn):
    from the bare SAN it guessed the piece (prod Live run 28.10)."""
    if board.is_castling(move):
        return "castles " + ("kingside" if chess.square_file(move.to_square) > chess.square_file(move.from_square) else "queenside")
    piece = board.piece_at(move.from_square)
    words = f"{_PIECE_WORDS.get(piece.piece_type, 'piece') if piece else 'piece'} from {chess.square_name(move.from_square)} " \
            f"to {chess.square_name(move.to_square)}"
    if board.is_capture(move):
        taken = chess.PAWN if board.is_en_passant(move) else (board.piece_at(move.to_square).piece_type
                                                              if board.piece_at(move.to_square) else None)
        words += f", takes the {_PIECE_WORDS.get(taken, 'piece')}" + (" en passant" if board.is_en_passant(move) else
                                                                     f" on {chess.square_name(move.to_square)}")
    if move.promotion:
        words += f", promotes to a {_PIECE_WORDS.get(move.promotion, 'queen')}"
    if board.gives_check(move):
        words += ", check"
    return words


def _owned_capture_words(state: dict, board: chess.Board, move: chess.Move, words: str) -> str:
    """A capture's words with the owner of both pieces (plan 31.10 F2): «White's (the engine's) pawn from f6 to e7,
    takes Black's (the student's) bishop on e7» — the coach told the engine's 5.fxe7 as «твоя пешка с f6 забрала
    слона» (prod st2 29.10). Other moves, and a game whose student colour is unknown, keep their words."""
    from src import config

    colour = state.get("student_color")
    if colour not in ("white", "black") or not board.is_capture(move) or not getattr(config, "COACH_TURN_FACTS", True):
        return words
    student = chess.WHITE if colour == "white" else chess.BLACK

    def owner(side: bool) -> str:
        return f"{'White' if side else 'Black'}'s ({'the student' if side == student else 'the engine'}'s)"

    return f"{owner(board.turn)} " + words.replace(", takes the ", f", takes {owner(not board.turn)} ", 1)


def ply_words(state: dict, ply: int) -> Optional[str]:
    """The words for the game's move number *ply* (1-based), or None. A capture names whose piece took whose."""
    moves = state.get("moves") or []
    if not 1 <= ply <= len(moves):
        return None
    board = replay(state, ply - 1)
    try:
        move = board.parse_san(moves[ply - 1])
    except ValueError:
        return None
    return _owned_capture_words(state, board, move, move_words(board, move))


def told_ply(state: dict, ply: int) -> Optional[str]:
    """«3.e4 (pawn from e2 to e4)»: the game's move number *ply* with its number and in words, as the coach tells it.
    The text coach got a bare «e4» and numbered it itself — «4.e4» for 3.e4 — and called «dxc6» «берёт твою пешку»
    when it took the knight (prod run 28.10)."""
    moves = state.get("moves") or []
    if not 1 <= ply <= len(moves):
        return None
    words = ply_words(state, ply)
    return numbered_from([moves[ply - 1]], ply_base(state) + ply - 1) + (f" ({words})" if words else "")


def _push_engine_move(state: dict, board: chess.Board) -> dict:
    uci = _engine_move(board.fen(), state["engine_elo"])
    move = chess.Move.from_uci(uci)
    if move not in board.legal_moves:
        raise RuntimeError(f"engine proposed an illegal move {uci}")
    san = board.san(move)
    words = move_words(board, move)
    board.push(move)
    state["moves"].append(san)
    _absorb_variations(state)
    return {"san": san, "uci": uci, "words": words}


def _parse_student_move(board: chess.Board, move_str: str) -> chess.Move:
    text = (move_str or "").strip()
    if not text:
        raise GameError("Empty move.")
    looks_uci = len(text) in (4, 5) and text[0] in "abcdefgh" and text[1].isdigit() and text[2] in "abcdefgh"
    move = None
    if looks_uci:
        try:
            move = chess.Move.from_uci(text)
        except ValueError:
            move = None
    if move is None:
        try:
            move = board.parse_san(text)
        except (chess.IllegalMoveError, chess.AmbiguousMoveError) as exc:
            raise GameError(f"{text} is not a legal move here.") from exc
        except ValueError as exc:
            raise GameError(f"Cannot read the move {text!r}.") from exc
    if move not in board.legal_moves:
        raise GameError(f"{text} is not a legal move here.")
    return move


def repair_game(session, board_rec: Board) -> bool:
    """A game record broken by parallel calls (see board_lock), cut at the broken move and answered by the
    engine where it is the engine's turn; True when something was repaired. Cheap when nothing is wrong."""
    state = board_rec.game_state
    if board_rec.kind != "game" or not state or state.get("status") != "playing":
        return False
    with board_lock(board_rec):
        board = replay(state)
        if not _repair(state, board):
            return False
        if not _student_to_move(state, board) and not _finish(state, board):
            _push_engine_move(state, board)
            _finish(state, board)
        _sync_board(board_rec, state, board)
        session.save_board(board_rec)
        return True


def play_move(session, board_rec: Board, move_str: str) -> dict:
    """The student's move, its verdict, and the engine's reply. One call at a time per game: a second call
    for the move just played gets the same result again (``already_played``), never a second move."""
    with board_lock(board_rec):
        return _play_move_locked(session, board_rec, move_str)


def _play_move_locked(session, board_rec: Board, move_str: str) -> dict:
    state = board_rec.game_state
    if board_rec.kind != "game" or not state:
        raise GameError("This board is not a game.")
    if state["status"] != "playing":
        raise GameError("The game is over.")
    board = replay(state)
    repaired = _repair(state, board)
    if repaired and not _student_to_move(state, board) and not _finish(state, board):
        # The record was cut after the student's move: the engine answers it now, as it should have.
        _push_engine_move(state, board)
        _finish(state, board)
    if repaired:
        _sync_board(board_rec, state, board)
        session.save_board(board_rec)
        if state["status"] != "playing":
            raise GameError("The game is over.")
    student_color = chess.WHITE if state["student_color"] == "white" else chess.BLACK
    already = _just_played(state, move_str) if not _student_to_move(state, board) or repaired else None
    if already is None and _student_to_move(state, board):
        try:
            move = _parse_student_move(board, move_str)
        except GameError:
            already = _just_played(state, move_str)
            if already is None:
                raise
    if already is not None:
        student, engine = already
        payload = _payload(board_rec, state, board, student=student, engine=engine)
        payload["already_played"] = True
        return payload
    if not _student_to_move(state, board):
        raise GameError("It is not your move.")
    cp_before, best = _evaluate(board.fen(), student_color)
    san = board.san(move)
    board.push(move)
    state["moves"].append(san)
    _absorb_variations(state)
    ply = len(state["moves"])
    # The evaluation after the move and the engine's reply to it are searched side by side: both start from the
    # position after the move and neither needs the other (a spoken move waited for one, then the other, before the
    # coach's first word — stand 17.12). The annotation goes into the record before the board is saved, as before.
    after_eval = _side_searches.submit(_at_callers_priority(_evaluate), board.fen(), student_color)

    engine_move = None
    try:
        if not _finish(state, board):
            engine_move = _push_engine_move(state, board)
            _finish(state, board)
    finally:
        cp_after, _ = after_eval.result()
    cp_loss = max(0, cp_before - cp_after)
    verdict = _verdict(cp_loss)
    annotation = {
        "ply": ply,
        "san": san,
        "verdict": verdict,
        "cp_loss": cp_loss,
        "eval_after": cp_after,
        "best": best if (verdict != "ok" and best and best != san) else None,
    }
    state["annotations"].append(annotation)

    _sync_board(board_rec, state, board)
    session.save_board(board_rec)
    return _payload(board_rec, state, board, student={**annotation, "uci": move.uci()}, engine=engine_move)


def set_strength(session, board_rec: Board, elo: int) -> dict:
    """The engine's strength for the rest of the game — the student asked for a harder or easier opponent
    («играй посложнее», «уровень 2000»); the position and the moves stay."""
    with board_lock(board_rec):
        state = board_rec.game_state
        if board_rec.kind != "game" or not state:
            raise GameError("This board is not a game.")
        if state["status"] != "playing":
            raise GameError("The game is over.")
        state["engine_elo"] = clamp_elo(elo)
        board = replay(state)
        _repair(state, board)
        _sync_board(board_rec, state, board)
        session.save_board(board_rec)
        return _payload(board_rec, state, board)


def resign(session, board_rec: Board) -> dict:
    with board_lock(board_rec):
        return _resign_locked(session, board_rec)


def _resign_locked(session, board_rec: Board) -> dict:
    state = board_rec.game_state
    if board_rec.kind != "game" or not state:
        raise GameError("This board is not a game.")
    if state["status"] != "playing":
        raise GameError("The game is over.")
    board = replay(state)
    _repair(state, board)
    state.update({
        "status": "finished",
        "result": "0-1" if state["student_color"] == "white" else "1-0",
        "termination": "resign", "winner": "engine", "finished_at": time.time(),
    })
    _sync_board(board_rec, state, board)
    session.save_board(board_rec)
    return _payload(board_rec, state, board)


# A draw offered in words (2026-10-13): the engine agrees only when it is not better — and never in the
# first moves, where «ничья» is a joke, not an offer.
DRAW_MIN_PLIES = 20
DRAW_ENGINE_WORSE_CP = -150


def draw_decision(board_rec: Board) -> tuple[bool, int]:
    """(accepted, the engine's evaluation in centipawns from its own side) for a draw the student offers."""
    state = board_rec.game_state
    board = replay(state)
    engine_color = chess.BLACK if state["student_color"] == "white" else chess.WHITE
    cp, _ = _evaluate(board.fen(), engine_color)
    accepted = cp <= DRAW_ENGINE_WORSE_CP or (len(state["moves"]) >= DRAW_MIN_PLIES and cp <= 30)
    return accepted, cp


def agree_draw(session, board_rec: Board) -> dict:
    """End the game as a draw by agreement."""
    with board_lock(board_rec):
        state = board_rec.game_state
        if board_rec.kind != "game" or not state:
            raise GameError("This board is not a game.")
        if state["status"] != "playing":
            raise GameError("The game is over.")
        board = replay(state)
        _repair(state, board)
        state.update({"status": "finished", "result": "1/2-1/2", "termination": "draw", "winner": None,
                      "finished_at": time.time()})
        _sync_board(board_rec, state, board)
        session.save_board(board_rec)
        return _payload(board_rec, state, board)


def takeback(session, board_rec: Board) -> dict:
    """Undo the student's last move (and the engine's reply to it)."""
    with board_lock(board_rec):
        return _takeback_locked(session, board_rec)


def _takeback_locked(session, board_rec: Board) -> dict:
    state = board_rec.game_state
    if board_rec.kind != "game" or not state:
        raise GameError("This board is not a game.")
    if state["status"] != "playing":
        raise GameError("The game is over.")
    board = replay(state)
    _repair(state, board)
    student_plies = [a["ply"] for a in state["annotations"]]
    if not student_plies:
        raise GameError("Nothing to take back.")
    last_student_ply = student_plies[-1]
    _cut(state, last_student_ply - 1)
    board = replay(state)
    _sync_board(board_rec, state, board)
    session.save_board(board_rec)
    return _payload(board_rec, state, board)


def truncate(session, board_rec: Board, ply: int) -> dict:
    """The game cut back to the position after *ply* plies — earlier moves of both sides undone (Alexander,
    26.10: «верни партию на 2 хода назад», «продолжим отсюда» from a position the student is looking at).
    A finished game reopens there. If the engine is then to move, it moves, so the student is to move."""
    with board_lock(board_rec):
        return _truncate_locked(session, board_rec, ply)


def _truncate_locked(session, board_rec: Board, ply: int) -> dict:
    state = board_rec.game_state
    if board_rec.kind != "game" or not state:
        raise GameError("This board is not a game.")
    board = replay(state)
    _repair(state, board)
    ply = max(0, min(int(ply), len(state["moves"])))
    if ply == len(state["moves"]) and state["status"] == "playing":
        return _payload(board_rec, state, board)  # nothing to cut
    _cut(state, ply)
    if state["status"] == "finished":
        state.update(status="playing", result=None, termination=None, winner=None, finished_at=None)
    board = replay(state)
    engine = None
    if not _student_to_move(state, board) and not _finish(state, board):
        engine = _push_engine_move(state, board)
        _finish(state, board)
    _sync_board(board_rec, state, board)
    session.save_board(board_rec)
    return _payload(board_rec, state, board, engine=engine)


def continue_from_line(session, board_rec: Board, line: list[str]) -> dict:
    """The game goes on from a side line on the board (Alexander's item 4, 26.10: «продолжить партию из текущей позиции
    на доске»). *line* is the side line's moves from the start, up to the position shown. The main line is cut where the
    side line leaves it (its continuation kept as a variation, as any cut keeps it), the side line's moves become the
    main line, the rest of the side line stays a variation. If the engine is then to move, it moves."""
    with board_lock(board_rec):
        state = board_rec.game_state
        if board_rec.kind != "game" or not state:
            raise GameError("This board is not a game.")
        board = replay(state)
        _repair(state, board)
        line = [str(m) for m in line or []]
        moves = state.get("moves") or []
        at = 0
        while at < min(len(line), len(moves)) and line[at] == moves[at]:
            at += 1
        tail = line[at:]
        if not tail:
            return _truncate_locked(session, board_rec, at)  # the line is the main line itself: a plain cut
        line_board = replay(state, at)
        try:
            for san in tail:
                line_board.push_san(san)
        except ValueError:
            raise GameError("The side line does not replay from the game's position.")
        _cut(state, at)
        # the promoted line leaves the variations (what is left of it beyond the shown move stays one)
        variations = state.setdefault("variations", [])
        for v in list(variations):
            vm = list(v.get("moves") or [])
            if int(v.get("at_ply", -1)) == at and vm[: len(tail)] == tail:
                variations.remove(v)
                if len(vm) > len(tail):
                    variations.append({"at_ply": at + len(tail), "moves": vm[len(tail):], "at": v.get("at")})
        if state["status"] == "finished":
            state.update(status="playing", result=None, termination=None, winner=None, finished_at=None)
        board = replay(state)
        student_color = chess.WHITE if state["student_color"] == "white" else chess.BLACK
        for san in tail:
            mover = board.turn
            board.push_san(san)
            state["moves"].append(san)
            if mover == student_color:
                state["annotations"].append({"ply": len(state["moves"]), "san": san, "verdict": "ok", "cp_loss": 0,
                                             "eval_after": 0, "best": None})
        engine = None
        if not _finish(state, board) and not _student_to_move(state, board):
            engine = _push_engine_move(state, board)
            _finish(state, board)
        _sync_board(board_rec, state, board)
        session.save_board(board_rec)
        return _payload(board_rec, state, board, engine=engine)


def takeback_moves(session, board_rec: Board, count: int) -> dict:
    """The student's last *count* moves undone, each with the engine's reply to it (one: the game's button)."""
    with board_lock(board_rec):
        state = board_rec.game_state
        if board_rec.kind != "game" or not state:
            raise GameError("This board is not a game.")
        student_plies = [a["ply"] for a in state["annotations"]]
        if not student_plies:
            raise GameError("Nothing to take back.")
        count = max(1, min(int(count), len(student_plies)))
        return _truncate_locked(session, board_rec, student_plies[-count] - 1)


def position_at(state: dict, ply: int) -> chess.Board:
    """The position after *ply* plies of the game's record."""
    return replay(state, ply)


def shown_game(session):
    """The session's game in progress when it is what the board shows: None when another board (a master game, a
    puzzle, an example) is active. The study board counts as the game's: the coach page's «coach board» tab sets it
    active while the game is on it (review 28.10)."""
    from src.tools.game_play import live_game_board

    game = live_game_board(session) if session is not None else None
    if game is None:
        return None
    active = session.get_board(session.active_board_id) if getattr(session, "active_board_id", None) else None
    if active is not None and active.id != game.id and active.kind != "study":
        return None
    return game


def game_turn(session, fen: str) -> Optional[str]:
    """'live' when *fen* is the shown game's live position, 'ahead' when it is that position one move on (the
    student's move, the engine's reply still to come); None otherwise. The engine's tools give the coach no line
    of its own for these: the engine plays its moves at the game's strength (Alexander 27.10)."""
    game = shown_game(session)
    if game is None or not isinstance(fen, str) or not fen.strip():
        return None
    placement = fen.split()[0]
    if game.fen.split()[0] == placement:
        return "live"
    try:
        board = chess.Board(game.fen)
    except ValueError:
        return None
    for move in list(board.legal_moves):
        board.push(move)
        hit = board.board_fen() == placement
        board.pop()
        if hit:
            return "ahead"
    return None


GAME_TOOL_NOTE = ("This is the live game against the student: the engine plays your moves at the game's strength, so "
                  "no line of yours is given. Your move is only the one the game plays (make_game_move result or the "
                  "[Game] line) — never announce another.")


def belongs_to_game(state: dict, fen: str) -> bool:
    """Is *fen* one of the game's own positions: any ply of its record, any position of a kept side line, or the
    live position one move on (the student's move on the board, the engine's reply still on its way)?

    The voice coach got the full engine line — with the best move — for such positions, because only the live
    position counted as the game's: Alexander 27.10, a hand move «Bc4» showed for a moment, the note said
    «Best: Nf6», and the coach announced «Мой ответ — конь на f6» while the engine played a6."""
    try:
        placement = fen.split()[0]
    except (AttributeError, IndexError):
        return False
    moves = state.get("moves") or []
    board = start_board(state)
    if board.board_fen() == placement:
        return True
    for san in moves:
        try:
            board.push_san(san)
        except ValueError:
            break
        if board.board_fen() == placement:
            return True
    for move in list(board.legal_moves):  # the live position one move on
        board.push(move)
        hit = board.board_fen() == placement
        board.pop()
        if hit:
            return True
    for v in state.get("variations") or []:
        try:  # a broken kept line is skipped, never raised on (as _replay reads a broken record)
            line = position_at(state, int(v.get("at_ply", 0)))
            for san in v.get("moves") or []:
                line.push_san(san)
                if line.board_fen() == placement:
                    return True
        except (AttributeError, TypeError, ValueError):
            continue
    return False


def _payload(board_rec: Board, state: dict, board: chess.Board, student: Optional[dict] = None,
             engine: Optional[dict] = None) -> dict:
    mode = state.get("comment_mode", DEFAULT_COMMENT_MODE)
    finished = state["status"] == "finished"
    verdict = (student or {}).get("verdict")
    comment_wanted = finished or (
        mode == "every" and student is not None
    ) or (
        mode == "mistakes" and verdict in ("mistake", "blunder")
    )
    return {
        "board_id": board_rec.id,
        "student_color": state["student_color"],
        "engine_elo": state["engine_elo"],
        "comment_mode": mode,
        "status": state["status"],
        "result": state["result"],
        "termination": state["termination"],
        "winner": state["winner"],
        "fen": board.fen(),
        "pgn": board_rec.pgn,
        # Where the game began when not at the initial position (its PGN carries it too, as a FEN header).
        "start_fen": state.get("start_fen") or None,
        "ply": len(state["moves"]),
        "moves": list(state["moves"]),
        "variations": [{"at_ply": int(v.get("at_ply", 0)), "moves": list(v.get("moves") or [])} for v in state.get("variations") or []],
        "student_to_move": (not finished) and _student_to_move(state, board),
        "student": student,
        "engine": engine,
        "comment_wanted": bool(comment_wanted),
        "in_check": board.is_check(),
    }


# ── prompts ────────────────────────────────────────────────────────────────

_LANG = {"ru": "Russian", "kz": "Kazakh", "kk": "Kazakh", "en": "English"}


def _moves_text(moves: list[str], last_n: Optional[int] = None, base: int = 0) -> str:
    """«1.e4 e5 2.Nf3» — *base*: half-moves before the first of *moves* (ply_base of a game from a position)."""
    items = moves if last_n is None else moves[-last_n:]
    start_ply = base + len(moves) - len(items)
    out = []
    for i, san in enumerate(items):
        ply = start_ply + i
        if ply % 2 == 0:
            out.append(f"{ply // 2 + 1}.{san}")
        else:
            out.append(san if out and not out[-1].endswith("...") else f"{ply // 2 + 1}...{san}")
    return " ".join(out)


def move_label(ply: int, san: str) -> str:
    """«2.Nf3» / «2...d6» for the move that made the game *ply* half-moves long. An annotation's ply was written
    «3. Nf3» — the ply read as a move number, so 2.Nf3 became «the third move» (production, 18.11: «Я ошибся в
    прошлом ответе, назвав Кf3 третьим ходом»)."""
    ply = max(1, int(ply or 1))
    number = (ply + 1) // 2
    return f"{number}.{san}" if ply % 2 == 1 else f"{number}...{san}"


def _mistake_text(a: dict, with_cp: bool = False, base: int = 0) -> str:
    return (f"{move_label(base + int(a['ply']), a['san'])} ({a['verdict']}" + (f", -{a['cp_loss']} cp" if with_cp else "")
            + (f", better {a['best']}" if a.get("best") else "") + ")")


def told_better_moves(session, pgn: Optional[str]) -> dict:
    """ply → the better move the record of the student's game with the coach holds (the annotation made when the move
    was played — what the move comment, the game's summary and every later turn tell), for the game whose moves are
    *pgn*'s. Empty when *pgn* is not a game of this session against the coach. A review of the game names the same
    move (src/tools/critical_moments.as_told_in_game). Never raises."""
    try:
        game = chess.pgn.read_game(io.StringIO(pgn or ""))
        if game is None:
            return {}
        board, moves = game.board(), []
        for move in game.mainline_moves():
            moves.append(board.san(move))
            board.push(move)
        if not moves:
            return {}
        for rec in getattr(session, "boards", None) or []:
            state = getattr(rec, "game_state", None) or {}
            if getattr(rec, "kind", None) == "game" and list(state.get("moves") or []) == moves:
                return {int(a["ply"]): a["best"] for a in state.get("annotations") or []
                        if a.get("best") and a.get("ply")}
    except Exception:  # noqa: BLE001
        logger.debug("told better moves failed", exc_info=True)
    return {}


def resigned_early(state: dict) -> bool:
    """The student resigned with no mistake or blunder in the game and the position not bad by the engine's last
    look at it (or no look at all): nothing was lost on the board."""
    annotations = state.get("annotations") or []
    if state.get("termination") != "resign" or any(a.get("verdict") in ("mistake", "blunder") for a in annotations):
        return False
    evaluation = (annotations[-1] if annotations else {}).get("eval_after")
    return not (isinstance(evaluation, (int, float)) and evaluation <= -150)


# The student's last move left them this far ahead by the engine (centipawns, their side): a game resigned there
# was not «still a game» — it was theirs to win.
RESIGN_WON_CP = 300
MATE_SEEN_CP = 9000  # src/game_engine: a forced mate is scored MATE_CP minus its length


def resigned_ahead(state: dict) -> Optional[str]:
    """"won" | "better" when the student resigned a game with no mistake of theirs and the engine's last look at it in
    their favour — by RESIGN_WON_CP and more, or by BETTER_CP; None otherwise.

    Tester 08.12: a game from «king and pawn against king», 1.a8=Q+ Kf7, the student resigned to see the summary —
    «на доске ты ничего не потерял… сдаваться было рано, ты мог продолжать игру» with a queen against a bare king.
    The server told the model «still a game» of every resignation that was not a lost position."""
    if not resigned_early(state):
        return None
    annotations = state.get("annotations") or []
    evaluation = (annotations[-1] if annotations else {}).get("eval_after")
    if not isinstance(evaluation, (int, float)):
        return None
    if evaluation >= RESIGN_WON_CP:
        return "won"
    return "better" if evaluation >= BETTER_CP else None


def _ahead_words(state: dict) -> str:
    """What the student had more on the final board, for the summary of a game resigned ahead: «a queen more»."""
    try:
        from src.game_record import material
        from src.position_facts import _units

        m = material(replay(state))
        mine = "white" if state.get("student_color") == "white" else "black"
        more = m["more"][mine]
        return f" On the board they had {_units(more)} more." if more else ""
    except Exception:  # noqa: BLE001 — the evaluation alone tells it
        logger.debug("ahead words failed", exc_info=True)
        return ""


def resigned_short(state: dict) -> Optional[dict]:
    """What the student was short of in a game they resigned «early» (resigned_early): {"behind": "a pawn" | "",
    "evaluation": centipawns for them | None, "inaccuracy": the costliest one's annotation | None}. None when
    nothing was — the same material on both sides and the engine's last look not against them by BETTER_CP.

    Tester 10.12: 11.e5 (an inaccuracy by the engine's measure), the coach took the pawn 11...dxe5, the student
    resigned — «Решающий момент отсутствовал: на доске ещё ничего не было потеряно, сдаваться было рано», and the
    review of the same game: «Главная неточность — 11.e5: после 11...dxe5 ты потерял пешку». «No mistake or blunder»
    was told to the model as «nothing was lost»: a pawn that left with an inaccuracy is lost all the same."""
    if not resigned_early(state):
        return None
    annotations = state.get("annotations") or []
    evaluation = (annotations[-1] if annotations else {}).get("eval_after")
    evaluation = evaluation if isinstance(evaluation, (int, float)) else None
    behind = ""
    try:
        from src.game_record import material
        from src.position_facts import _units

        m = material(replay(state))
        mine = "white" if state.get("student_color") == "white" else "black"
        theirs = "black" if mine == "white" else "white"
        if m[theirs] > m[mine]:
            behind = _units(m["more"][theirs]) + (f" for {_units(m['more'][mine])}" if m["more"][mine] else "")
    except Exception:  # noqa: BLE001 — the evaluation alone tells it
        logger.debug("resigned short: material failed", exc_info=True)
    if not behind and not (evaluation is not None and evaluation <= -BETTER_CP):
        return None
    slips = [a for a in annotations if a.get("verdict") == "inaccuracy"]
    worst = max(slips, key=lambda a: int(a.get("cp_loss") or 0)) if slips else None
    return {"behind": behind, "evaluation": evaluation, "inaccuracy": worst}


def result_words(state: dict) -> str:
    """The result as the comment gives it — by colour, as every summary does («победа за чёрными»; tester 08.12:
    «победа за мной» once)."""
    winner, student = state.get("winner"), state.get("student_color")
    if winner not in ("student", "engine") or student not in ("white", "black"):
        return ""
    won = student if winner == "student" else ("black" if student == "white" else "white")
    who = "the student" if winner == "student" else "you, the coach"
    return (f" {won.capitalize()} won ({who} played {won}): give the result by the colour — «победа за "
            f"{'белыми' if won == 'white' else 'чёрными'}», \"{won.capitalize()} won\" — not «победа за мной».")


def decisive_moment(state: dict) -> str:
    """The moment that decided a finished game, as the server knows it — told to the model as a fact, so that the
    comment states it and never reasons aloud about what the facts do or do not list (18.11: «Решающий момент — твоя
    сдача: ошибок в приведённых ходах не указано» after 1.e4 c5 2.Nf3 d6 and a resignation)."""
    annotations = state.get("annotations") or []
    bad = [a for a in annotations if a.get("verdict") in ("mistake", "blunder")]
    winner = state.get("winner")
    termination = state.get("termination")
    moves = len(state.get("moves") or [])
    full = (moves + 1) // 2
    if winner == "student":
        return ("The student WON. The decisive moment was not a mistake of theirs: praise what they did; name a move "
                "only from the game's record above, with its number as written there.")
    if bad:
        worst = max(bad, key=lambda a: int(a.get("cp_loss") or 0))
        tail = " Then the student resigned." if termination == "resign" else ""
        return f"Decisive moment: {_mistake_text(worst, base=ply_base(state))} — the student's costliest mistake in this game.{tail}"
    last = annotations[-1] if annotations else None
    evaluation = (last or {}).get("eval_after")
    if termination == "resign":
        where = f"after {full} move{'s' if full != 1 else ''}" if moves else "before making a move"
        if not resigned_early(state):   # the same fact the plain-words fallback tells
            return (f"There was NO single decisive mistake: no move of the student's was a mistake or a blunder by the "
                    f"engine, yet the position had slipped to {evaluation / 100:+.1f} for them through small "
                    f"inaccuracies when they resigned {where}. Say exactly that, plainly.")
        ahead = resigned_ahead(state)
        if ahead:
            rated = "a forced mate" if evaluation >= MATE_SEEN_CP else f"{evaluation / 100:+.1f}"
            standing = ("WINNING for them" if ahead == "won" else "BETTER for them")
            return (f"There was NO mistake of the student's: they resigned {where} in a position that was {standing} — "
                    f"the engine rated it {rated} for the student after their last move.{_ahead_words(state)} Say "
                    + ("plainly that they resigned a WON position: they had only to go on and convert it. "
                       if ahead == "won" else "plainly that they stood better and resigning was early. ")
                    + "Never say that they «ничего не потеряли» as if the game were level, never that they merely "
                    "«could have gone on», and name no decisive mistake.")
        short = resigned_short(state)
        if short:
            behind = (f" On the final board they were behind in material: the opponent had {short['behind']} more."
                      if short["behind"] else "")
            rated = (f" The engine rated the position {short['evaluation'] / 100:+.1f} for them after their last move."
                     if short["evaluation"] is not None else "")
            slip = (f" Their costliest inaccuracy: {_mistake_text(short['inaccuracy'], base=ply_base(state))}."
                    if short["inaccuracy"] else "")
            return (f"There was NO mistake or blunder of the student's by the engine's measure, yet the game was NOT "
                    f"level when they resigned {where}.{behind}{rated}{slip} Say exactly that: what they were short "
                    "of" + (", that move with the better one — by the word for an inaccuracy («неточность», «дәлсіздік»,"
                            " an inaccuracy), never as a mistake («ошибка»)" if short["inaccuracy"] else "")
                    + ", that the position was worse but still a game, and that resigning was early. NEVER say that "
                    "nothing was lost on the board («на доске ничего не потеряно», «ничего не было потеряно»).")
        state_words = (f"the engine rated the position {evaluation / 100:+.1f} for them — still a game"
                       if isinstance(evaluation, (int, float)) else "the position was still a game")
        return (f"There was NO decisive mistake: no move of the student's was a mistake or a blunder by the engine; "
                f"they resigned {where}, and {state_words}. Say plainly that nothing was lost on the board and that "
                "resigning was early — the game could have gone on.")
    if winner == "engine":
        return ("No move of the student's was a mistake or a blunder by the engine's measure: the game was lost "
                "gradually, by small inaccuracies. Say exactly that, without naming a decisive move.")
    return "No move of the student's was a mistake or a blunder by the engine's measure."


def game_context(board_rec: Board) -> str:
    """The live game as text for a chat turn (goes into the turn context)."""
    state = board_rec.game_state or {}
    if board_rec.kind != "game" or not state:
        return ""
    board = replay(state)
    who = "the student" if _student_to_move(state, board) else "you (the engine)"
    lines = [
        "## Live game (the student is playing against you)",
        f"Student plays {state['student_color']}; your moves are made by an engine at about {state['engine_elo']} Elo.",
        *( [f"The game began from a set position, not the initial one: {state['start_fen']}"] if state.get("start_fen") else [] ),
        f"Moves so far: {_moves_text(state.get('moves', []), base=ply_base(state)) or '(none yet)'}",
        *( [f"Lines taken back and kept in the notation (not the game's position now):\n{variations_text(state)}"]
           if state.get("variations") else [] ),
        f"Current FEN: {board.fen()}",
    ]
    if state.get("status") == "finished":
        lines.append(f"The game is over: {state.get('result')} ({state.get('termination')}); "
                     f"winner: {state.get('winner') or 'nobody'}. A full review is welcome now.")
        lines.append(decisive_moment(state))
    else:
        lines.append(f"It is {who} to move." + (" The student is in check." if board.is_check() else ""))
        lines.append("Rules for this turn: if the student asks for a hint, give a HINT (a theme, a piece to look at, "
                     "a question) — not the best move, unless they insist twice. Never make a move for the student "
                     "and never change the board position with board_control while the game is on; arrows and "
                     "highlights are fine. When the student writes the move they play («е4», «конь f3», «беру на "
                     "d5»), call make_game_move with it in SAN FIRST, before a word about the reply, and tell them "
                     "the engine's reply from its result — never guess the reply or answer with a move of your "
                     "own; «а если …?» is a question, not a move to play.")
    annotations = state.get("annotations") or []
    bad = [a for a in annotations if a.get("verdict") in ("mistake", "blunder")]
    if bad:
        lines.append("Student's mistakes so far: " + "; ".join(_mistake_text(a, with_cp=True, base=ply_base(state)) for a in bad[-5:]))
    return "\n".join(lines)


COMMENT_SYSTEM = (
    "You are Chesster, a chess coach playing a training game against your student. "
    "Write in {language} and in no other language (the facts below are in English — do not "
    "copy their language), in the second person, like a coach sitting beside the board. "
    "Reply with at most {max_sentences} short sentences, no markdown, no lists, no move numbers "
    "you are not given. Never invent moves: mention only the moves and the better move listed in "
    "the facts, each with the number it has there. Do not reveal your own plan for the next move. "
    "The facts are your private notes, not something the student sees: never mention them or what they list or "
    "do not list («в приведённых ходах», «не указано», «в данных», \"the facts\", \"listed\"), and never refer to "
    "your own earlier messages or correct them («в прошлом ответе», «я ошибся») — state the chess itself."
)

COMMENT_RULES = {
    "blunder": ("The student just blundered. Say what the move gave up in one sentence, name the better "
                "move from the facts, and end with one question that points at the idea."),
    "mistake": ("The student made a mistake. Point at what the move overlooked and ask one guiding "
                "question; you may name the better move."),
    "inaccuracy": "A small inaccuracy: one sentence, gently, and one question about the plan.",
    "ok": "The move was fine. One short encouraging sentence about the idea behind it, or about the plan ahead.",
    "finished": ("The game is over. Give the result in one sentence, then the moment that decided it exactly as the "
                 "facts state it (the «Decisive moment» line, or that there was none), and offer a full review in "
                 "one sentence. The better move was NOT played: never join it to what happened next («лучше было "
                 "5.d3, после чего ты сдался» reads as if 5.d3 had been played and then the student resigned) — say "
                 "the move played, then the better one, and the resignation in a sentence of its own."),
}


_FALLBACK = {
    "ru": {"blunder": "Ход {san} — грубая ошибка, он отдаёт слишком много.", "mistake": "Ход {san} — ошибка.",
           "inaccuracy": "Ход {san} — неточность.", "ok": "Ход {san} — нормальный ход, продолжаем.",
           "finished": "Партия окончена: {result}.", "better": " Сильнее было {best}.",
           "early": " Решающей ошибки не было: сдаваться было рано, партия продолжалась.",
           "short": " Грубой ошибки не было, но позиция стала хуже; сдаваться всё же было рано, партия продолжалась.",
           "won": " Ошибок у тебя не было: ты сдался в выигранной позиции.",
           "ahead": " Ошибок у тебя не было: ты сдался, хотя стоял лучше."},
    "kk": {"blunder": "{san} жүрісі — өрескел қате, ол тым көп береді.", "mistake": "{san} жүрісі — қате.",
           "inaccuracy": "{san} жүрісі — дәл емес.", "ok": "{san} — қалыпты жүріс, жалғастырамыз.",
           "finished": "Партия аяқталды: {result}.", "better": " {best} күштірек болар еді.",
           "early": " Шешуші қате болған жоқ: берілуге әлі ерте еді, ойын жалғасатын.",
           "short": " Өрескел қате болған жоқ, бірақ позицияң нашарлады; берілуге әлі ерте еді, ойын жалғасатын.",
           "won": " Сенде қате болған жоқ: сен ұтып тұрған позицияда берілдің.",
           "ahead": " Сенде қате болған жоқ: позицияң жақсырақ бола тұра берілдің."},
    "en": {"blunder": "{san} is a blunder — it gives up too much.", "mistake": "{san} is a mistake.",
           "inaccuracy": "{san} is an inaccuracy.", "ok": "{san} is a fine move, let's go on.",
           "finished": "The game is over: {result}.", "better": " {best} was stronger.",
           "early": " There was no decisive mistake: resigning was early, the game was still on.",
           "short": " There was no outright mistake, but your position had become worse; resigning was still early, the game was on.",
           "won": " You made no mistake: you resigned in a winning position.",
           "ahead": " You made no mistake: you resigned although you stood better."},
}


def fallback_comment(board_rec: Board, locale: Optional[str], event: str = "move") -> str:
    """The plain facts of the move when the model's comment was dropped whole by
    the answer check (2026-10-05): the verdict and the better move, nothing else."""
    state = board_rec.game_state or {}
    lang = (locale or "ru").lower()
    words = _FALLBACK.get("kk" if lang in ("kk", "kz") else lang, _FALLBACK["ru"])
    finished = state.get("status") == "finished" or event == "end"
    if finished:
        text = words["finished"].format(result=state.get("result") or "")
        if resigned_early(state):
            ahead = {"won": "won", "better": "ahead"}.get(resigned_ahead(state) or "")
            text += words[ahead or ("short" if resigned_short(state) else "early")]
        return text
    last = (state.get("annotations") or [{}])[-1] if state.get("annotations") else {}
    verdict = last.get("verdict") or "ok"
    text = words.get(verdict, words["ok"]).format(san=last.get("san") or "")
    if last.get("best") and verdict in ("blunder", "mistake", "inaccuracy"):
        text += words["better"].format(best=last["best"])
    return text.strip()


def student_eval_words(cp: int) -> str:
    """Who stands better, in words the model cannot misread («evaluation now -2.0 for the student» was told as
    «ты сохранил преимущество», tester 25.11)."""
    pawns = abs(cp) / 100
    if cp <= -BETTER_CP:
        return (f"The student stands WORSE now, by about {pawns:.1f} pawns: never say they are better, ahead, winning, "
                "or that they have, keep or gain an advantage.")
    if cp >= BETTER_CP:
        return (f"The student stands better now, by about {pawns:.1f} pawns: never say they are worse, behind or "
                "losing.")
    return "The position is about equal now: say of neither side that it is better, ahead or has an advantage."


def material_words(board: chess.Board, student: chess.Color) -> str:
    """The material on *board* counted for the comment, from the student's side: who has what more, and what may
    not be said of it.

    The comment's model had the moves and the evaluation and told the material from the look of the last capture:
    «ходом 6.Nxf3 ты вернул пешку» with two pawns lost and one taken — six pawns against seven on the board (tester
    26.11). The count is the server's."""
    from src.game_record import material
    from src.position_facts import _units

    m = material(board)
    mine, theirs = ("white", "black") if student == chess.WHITE else ("black", "white")
    head = f"Material on the board now, counted by the system: White {m['white']} points, Black {m['black']}."
    more_mine, more_theirs = m["more"][mine], m["more"][theirs]
    if not more_mine and not more_theirs:
        return head + " The same pieces on both sides: the material is level."
    bits = []
    if more_theirs:
        bits.append(f"you (the engine) have {_units(more_theirs)} more")
    if more_mine:
        bits.append(f"the student has {_units(more_mine)} more")
    diff = (m["diff"] if student == chess.WHITE else -m["diff"])
    line = head + " " + "; ".join(bits).capitalize() + "."
    if diff < 0:
        line += (f" The student is DOWN in material (by {-diff} point{'' if diff == -1 else 's'}): never say the "
                 "material is equal or level, that a trade was even, or that the student has won a pawn or a piece "
                 "back or regained it — a capture that takes one of two lost pawns leaves them a pawn down, and the "
                 "comment says so when it speaks of material.")
    elif diff > 0:
        line += f" The student is UP in material (by {diff} point{'' if diff == 1 else 's'}): never say they are down or level."
    else:
        line += " Different pieces, the same count: do not call either side up in material."
    return line


def _did(board: chess.Board, move: chess.Move) -> str:
    """One move's part in the comment's facts: the move in words, what the moved piece attacks from its new square
    and, when it can be lost there, by what — the dangers only, a safe piece is not told as «not attacked»."""
    from src.hypothetical import moved_piece_facts

    after = board.copy(stack=False)
    after.push(move)
    words = move_words(board, move)
    if board.is_castling(move):
        return words  # the king's new square and the rook's are not the news of a castling
    told = [words]
    for fact in moved_piece_facts(board, after, move):
        if fact.endswith(("attacks nothing", "is not attacked")) or " gives check" in fact or fact.startswith("it takes "):
            continue  # the check and the capture are in the words; «attacks nothing» is the rule below, not a line
        told.append(fact)
    if not any(" attacks " in f for f in told[1:]):
        told.append("the moved piece attacks no enemy piece")
    return "; ".join(told)


def _better_words(state: dict, annotation: dict) -> str:
    """« — knight from f6 to d5, takes the knight on d5»: the better move in words, on the board it was for («лучше
    было 8...Nxd5: конь сам берёт пешку на d5» — it took a knight; stand 25.11). "" when it cannot be read."""
    try:
        ply = int(annotation.get("ply") or 0)
        before = replay(state, ply - 1)
        return f" — {move_words(before, before.parse_san(str(annotation['best'])))}"
    except Exception:  # noqa: BLE001
        return ""


def better_line_facts(state: dict, annotation: dict) -> list[str]:
    """What the better move does and does not do about the piece the student lost in the game — read off the board —
    and where it leads, as the engine saw it when it judged the student's move (the line of that very search, from
    the store: no new search).

    The comment had the better move and nothing after it, and gave it a purpose of its own: «Your 7...Kf8 let
    8.Qxc5+ win your bishop with check. You could have played 7...Kg6 instead. How could moving your king have helped
    you protect your bishop?» — after 7...Kg6 White takes the bishop all the same, 8.Qxc5, only without check
    (tester 04.12). [] when there is nothing to tell."""
    try:
        moves = list(state.get("moves") or [])
        ply = int(annotation.get("ply") or 0)
        if not annotation.get("best") or not 1 <= ply <= len(moves):
            return []
        before = replay(state, ply - 1)
        best = before.parse_san(str(annotation["best"]))
        student = before.turn
        after_best = before.copy(stack=False)
        after_best.push(best)
        out: list[str] = []
        # The piece the game's reply took: can it be taken after the better move as well?
        if len(moves) > ply:
            actual = before.copy(stack=False)
            actual.push(before.parse_san(moves[ply - 1]))
            reply = actual.parse_san(moves[ply])
            lost = actual.piece_at(reply.to_square)
            there = after_best.piece_at(reply.to_square)
            if (lost is not None and lost.color == student and actual.is_capture(reply) and there is not None
                    and there.color == student and there.piece_type == lost.piece_type):
                from src.board_math import see

                # …and win it: a capture the better move has made a losing one (the piece is defended now) is the
                # piece saved.
                takes = [m for m in after_best.legal_moves if m.to_square == reply.to_square and see(after_best, m) > 0]
                same = next((m for m in takes if m.from_square == reply.from_square), takes[0] if takes else None)
                if same is not None:
                    piece = f"{chess.piece_name(lost.piece_type)} on {chess.square_name(reply.to_square)}"
                    differs = ""
                    if actual.gives_check(reply) and not after_best.gives_check(same):
                        differs = (" The difference is the check: in the game the capture came with check, after the "
                                   "better move it comes without one, so the student gets a free move in return.")
                    out.append(f"The better move does NOT save the {piece}: after it "
                               f"{move_label(ply_base(state) + ply + 1, after_best.san(same))} ({move_words(after_best, same)}) is still "
                               f"possible. Never say or ask that the better move protects, saves or defends that "
                               f"piece.{differs}")
        try:  # where the engine's own line goes after the better move
            from src.game_engine import EVAL_DEPTH
            from src.tools import stockfish

            hit = stockfish.exact_get(before.fen(), EVAL_DEPTH, 1)
            pv = ((hit or {}).get("lines") or [{}])[0].get("pv") or ""
            ucis = pv.split() if isinstance(pv, str) else [str(u) for u in pv]
            if ucis and ucis[0] == best.uci():
                line, told = after_best.copy(stack=False), []
                for i, uci in enumerate(ucis[1:3], start=1):
                    move = chess.Move.from_uci(uci)
                    if move not in line.legal_moves:
                        break
                    told.append(f"{move_label(ply_base(state) + ply + i, line.san(move))} ({move_words(line, move)})")
                    line.push(move)
                if told:
                    out.append(f"After the better move the engine's own line goes on: {' '.join(told)}.")
        except Exception:  # noqa: BLE001
            logger.debug("better line: the engine's line failed", exc_info=True)
        if out:
            out.append("Speak of the better move by these facts only: do not give it a purpose they do not show.")
        return out
    except Exception:  # noqa: BLE001 — a comment is never lost over its facts
        logger.debug("better line facts failed", exc_info=True)
        return []


def move_facts(state: dict) -> list[str]:
    """What the student's last move and the engine's reply did on the board, as plain facts for the comment.

    The comment's model had the moves and the verdict alone and told the rest from the look of the notation:
    «ходом 5...Nf6 ты развил коня и напал на ферзя» with the queen on d4, which a knight on f6 does not attack — it
    attacks the pawn on e4 (tester 25.11). The server knows what a moved piece attacks, what it took and whether it
    can be taken, so it says it; the answer check judges the comment against the same boards."""
    annotations = state.get("annotations") or []
    moves = list(state.get("moves") or [])
    if not annotations or not moves:
        return []
    ply = int(annotations[-1].get("ply") or 0)
    if not 1 <= ply <= len(moves):
        return []
    out: list[str] = []
    try:
        before = replay(state, ply - 1)
        move = before.parse_san(moves[ply - 1])
        out.append(f"What the student's {move_label(ply_base(state) + ply, moves[ply - 1])} did, on the board right after it (before "
                   f"your reply): {_did(before, move)}.")
        if len(moves) > ply:
            before.push(move)
            reply = before.parse_san(moves[ply])
            out.append(f"What your reply {move_label(ply_base(state) + ply + 1, moves[ply])} did: {_did(before, reply)}.")
        out.append("These two lines keep you exact, they are not the comment: never say a move attacks, threatens, "
                   "takes, defends or is (castling, a check, a capture) anything they do not say, and do not recite "
                   "them — no «ничего не атакует», «не под боем», \"attacks nothing\". Say the idea of the move in a "
                   "child's words.")
    except Exception:  # noqa: BLE001 — a comment is never lost over its facts
        logger.debug("move facts failed", exc_info=True)
        return []
    return out


def comment_prompt(board_rec: Board, locale: Optional[str], event: str = "move", spoken: bool = False) -> list[dict]:
    """Messages for the tool-free comment call after a student's move or at the end.

    *locale* is the language of the comment: the server passes the session's
    conversation language (prompt_builder.conversation_language) — the language
    the student asked for, else the one they write in, else the interface
    language — so the comments follow the chat, not only the UI setting."""
    state = board_rec.game_state or {}
    board = replay(state)
    from src.prompt_builder import kazakh_terms_note

    language = _LANG.get((locale or "ru").lower(), "the student's language")
    terms = kazakh_terms_note(locale)
    finished = state.get("status") == "finished" or event == "end"
    last = (state.get("annotations") or [{}])[-1] if state.get("annotations") else {}
    verdict = "finished" if finished else (last.get("verdict") or "ok")
    max_sentences = 3 if verdict in ("blunder", "mistake", "finished") else 2
    facts = [f"Student plays {state.get('student_color')}; engine strength about {state.get('engine_elo')} Elo."]
    if finished:
        # The whole record with its numbers: a finished game is told whole, and a move the comment names is one of
        # these (the last eight alone left the opening to the model's memory, numbers included).
        facts.append(f"The game's moves (the whole record): {_moves_text(state.get('moves', []), base=ply_base(state)) or '(none)'}")
    else:
        facts.append(f"Last moves: {_moves_text(state.get('moves', []), last_n=8, base=ply_base(state)) or '(none)'}")
    if state.get("start_fen"):
        facts.append(f"The game began from a set position, not the initial one: {state['start_fen']}.")
    if not finished and last:
        facts.append(f"Student's move: {last.get('san')} — verdict {last.get('verdict')}, "
                     f"lost {last.get('cp_loss', 0)} centipawns; evaluation now {last.get('eval_after', 0) / 100:+.1f} "
                     f"for the student.")
        facts.append(student_eval_words(int(last.get("eval_after") or 0)))
        if last.get("best"):
            facts.append(f"Better move was: {last['best']}{_better_words(state, last)}.")
            facts.extend(better_line_facts(state, last))
        if state.get("moves"):
            facts.append(f"Your reply on the board: {state['moves'][-1]}.")
        facts.extend(move_facts(state))
        try:
            facts.append(material_words(board, chess.WHITE if state.get("student_color") == "white" else chess.BLACK))
        except Exception:  # noqa: BLE001 — a comment is never lost over its facts
            logger.debug("material words failed", exc_info=True)
    if finished:
        facts.append(f"Result: {state.get('result')} ({state.get('termination')}), winner: {state.get('winner') or 'nobody'}."
                     + result_words(state))
        bad = [a for a in (state.get("annotations") or []) if a.get("verdict") in ("mistake", "blunder")]
        if bad:
            facts.append("Student's mistakes: " + "; ".join(_mistake_text(a, base=ply_base(state)) for a in bad[-5:]))
        facts.append(decisive_moment(state))
    facts.append(f"FEN: {board.fen()}")
    spoken_rule = ("\nThe student has just HEARD both moves read out by the system («…, отвечаю …»): do not restate them — "
                   "begin with the comment itself, short, for the ear." if spoken else "")
    return [
        {"role": "system", "content": COMMENT_SYSTEM.format(language=language, max_sentences=max_sentences)
                                       + "\n" + COMMENT_RULES[verdict] + (f"\n{terms}" if terms else "") + spoken_rule},
        {"role": "user", "content": "\n".join(facts)},
    ]
