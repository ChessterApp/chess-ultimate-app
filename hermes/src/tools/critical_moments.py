"""Tool: find_critical_moments — Analyze a game for turning points."""

import json
import os
import re
import shutil
import logging
import subprocess
import threading
import time

import chess
import chess.pgn
import collections
import io

from tools.registry import registry

logger = logging.getLogger(__name__)

# STOCKFISH_PATH env overrides the Debian default (macOS/brew installs it elsewhere).
STOCKFISH_PATH = os.environ.get("STOCKFISH_PATH") or shutil.which("stockfish") or "/usr/games/stockfish"
DEFAULT_THRESHOLD = 1.5
# The scan looks for swings of 1.5+ pawns, which depth 12 sees; depth 15 took
# 17-26 s for a 25-move game (the bench's reviews spent ~30 s here), depth 12
# 2-5 s. The coach analyses the moments it explains at full depth.
ANALYSIS_DEPTH = int(os.environ.get("CRITICAL_MOMENTS_DEPTH", "12"))
TIMEOUT_PER_MOVE = 10
MATE_SCORE = 10000.0
# Beyond this many pawns a position is simply won: +12 → +9 is not a mistake.
EVAL_CAP = 10.0

# The biggest swings only: a lost game can hold a dozen "mistakes", and every
# extra moment is more for the model to read and more for the student to wade through.
MAX_MOMENTS = int(os.environ.get("CRITICAL_MOMENTS_MAX", "6"))
# Plies of the engine's line shown for each moment.
BEST_LINE_PLIES = 6
# A moment the scan finds is a claim — «X was a mistake, Y was better» — and depth 12 can be wrong about a sacrifice
# whose point lies past its horizon (tester 20.11: Morphy's 15.Bxd7+ in the Opera Game came out «blunder», «better
# 15.Bxf6»; Stockfish 16 prefers 15.Bxf6 to depth 16 and 19 does at a fresh depth 12 too). Each claim is checked
# by a deeper search of just the two moves, the played one and the alternative: a moment stays only when the
# alternative is still better by the threshold. Two root moves make depth 20 cost well under a second.
VERIFY_DEPTH = int(os.environ.get("CRITICAL_MOMENTS_VERIFY_DEPTH", "20"))
VERIFY_MS = int(os.environ.get("CRITICAL_MOMENTS_VERIFY_MS", "2500"))  # one check's bound
VERIFY_BUDGET_MS = int(os.environ.get("CRITICAL_MOMENTS_VERIFY_BUDGET_MS", "6000"))  # all checks of one scan
# The background review (src/engine_precompute) checks every moment it can: nobody waits on it, and the answer
# then reads the checks from the cache.
VERIFY_BUDGET_BACKGROUND_MS = int(os.environ.get("CRITICAL_MOMENTS_VERIFY_BUDGET_BACKGROUND_MS", "20000"))
# A check is a check only when its search went clearly deeper than the scan: one that the time bound stopped near the
# scan's own depth says nothing new (02.12).
VERIFY_MIN_DEPTH = int(os.environ.get("CRITICAL_MOMENTS_VERIFY_MIN_DEPTH", str(ANALYSIS_DEPTH + 3)))
# A claim nobody checked stands only as a blunder-size swing. Tester 02.12, the Opera Game on production: the card
# held «8.Nc3 — better 8.Qxb7» while the same answer's engine line (depth 16) had the two moves 0.3 apart. The turn's
# share for the checks (the server's REVIEW_VERIFY_MS) covers the biggest claim or two, the rest stayed «as the scan
# found them» — and the smallest swings of a depth-12 scan are where it is wrong. The background checks them all
# (VERIFY_BUDGET_BACKGROUND_MS) and its verdicts are kept (_verdicts), so the next look at the game has them.
UNCHECKED_KEEP = float(os.environ.get("CRITICAL_MOMENTS_UNCHECKED_KEEP", "3.0"))
# The checks' verdicts, (fen, played, alternative) → how much better the alternative is. The analysis cache serves a
# check only at the full VERIFY_DEPTH, and a slow host never gets there within VERIFY_MS: the background's checks
# were made again by every turn, within a budget that fits one of them.
_VERDICTS_MAX = 4096
_verdicts: "collections.OrderedDict" = collections.OrderedDict()
_verdicts_lock = threading.Lock()

CRITICAL_MOMENTS_SCHEMA = {
    "name": "find_critical_moments",
    "description": (
        "Analyze a game move-by-move to find turning points where the evaluation "
        "swung significantly (blunders, mistakes, missed mates). Each moment already "
        "carries the position before the move (fen_before), the engine's best move "
        "there and its line in SAN — explain the moments from these; call "
        "analyze_position only when a deeper look at one of them is really needed."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "pgn": {
                "type": "string",
                "description": "PGN string of the game to analyze.",
            },
            "threshold": {
                "type": "number",
                "description": "Eval swing threshold in pawns (default 1.5).",
            },
        },
        "required": ["pgn"],
    },
}


def _quick_eval(proc, fen: str, depth: int = ANALYSIS_DEPTH) -> dict | None:
    """Evaluate *fen* on an already-running Stockfish process.

    The score is from the side to move's point of view, as UCI reports it; the
    deepest scored line before ``bestmove`` wins (a found mate can end the
    search below the requested depth).
    """
    try:
        proc.stdin.write(f"position fen {fen}\n")
        proc.stdin.write(f"go depth {depth}\n")
        proc.stdin.flush()
    except BrokenPipeError:
        return None

    deadline = time.monotonic() + TIMEOUT_PER_MOVE
    result = {}
    while time.monotonic() < deadline:
        line = proc.stdout.readline()
        if not line:
            break
        line = line.strip()
        if line.startswith("bestmove"):
            break
        if not line.startswith("info") or " score " not in line or "bound" in line:
            continue
        pv = re.search(r" pv (.+)", line)
        m = re.search(r"score cp (-?\d+)", line)
        if m:
            result = {"score": int(m.group(1)) / 100.0}
        else:
            m = re.search(r"score mate (-?\d+)", line)
            if not m:
                continue
            mate_in = int(m.group(1))
            result = {"score": MATE_SCORE * (1 if mate_in > 0 else -1), "mate_in": mate_in}
        if pv:
            result["pv"] = pv.group(1).split()
    return result if result else None


def _white_eval(board: chess.Board, proc) -> tuple[float, list[str]]:
    """Evaluation of *board* from White's side and the engine's line (UCI) there.

    A finished game scores its result and has no line.
    """
    if board.is_checkmate():
        return (-MATE_SCORE if board.turn == chess.WHITE else MATE_SCORE), []
    if board.is_stalemate() or board.is_insufficient_material():
        return 0.0, []
    ev = _quick_eval(proc, board.fen(), ANALYSIS_DEPTH)
    score = ev.get("score", 0.0) if ev else 0.0
    pv = (ev or {}).get("pv") or []
    return (score if board.turn == chess.WHITE else -score), pv


def _san_line(board: chess.Board, uci_moves: list[str], plies: int = BEST_LINE_PLIES) -> list[str]:
    """The first *plies* moves of an engine line in SAN; stops at the first illegal one."""
    board = board.copy(stack=False)
    line = []
    for uci in uci_moves[:plies]:
        try:
            move = chess.Move.from_uci(uci)
        except ValueError:
            break
        if move not in board.legal_moves:
            break
        line.append(board.san(move))
        board.push(move)
    return line


def _for_mover(white_eval: float, mover: chess.Color) -> float:
    """White-side eval as the mover sees it, capped; a forced mate sits beyond the cap."""
    v = white_eval if mover == chess.WHITE else -white_eval
    if v >= MATE_SCORE:
        return EVAL_CAP + 5
    if v <= -MATE_SCORE:
        return -(EVAL_CAP + 5)
    return max(-EVAL_CAP, min(EVAL_CAP, v))


def find_critical_moments(
    pgn: str,
    threshold: float = DEFAULT_THRESHOLD,
    stockfish_path: str = STOCKFISH_PATH,
    _proc=None,
    deadline: float | None = None,
    verify_budget_ms: int | None = None,
) -> dict:
    """Analyze a game move-by-move to find turning points. *deadline* (time.monotonic()): when the caller stops
    waiting — the deeper checks of the moments end by then (a claim left unchecked stands as the scan found it);
    *verify_budget_ms*: their whole time (default VERIFY_BUDGET_MS)."""
    try:
        game = chess.pgn.read_game(io.StringIO(pgn))
    except Exception:
        return {"error": "Could not parse PGN."}

    if game is None:
        return {"error": "Could not parse PGN."}

    # Collect all positions
    board = game.board()
    positions = [board.copy(stack=False)]
    moves_san = []
    for move in game.mainline_moves():
        moves_san.append(board.san(move))
        board.push(move)
        positions.append(board.copy(stack=False))

    if len(positions) < 2:
        return {"error": "Game has no moves."}

    if _proc is None and _pool_on():
        scanned = _scan_pooled(positions)
        if scanned is None:
            return {"error": "Stockfish is not available."}
        return _moments(positions, moves_san, scanned, threshold, verify=_verify_claim, deadline=deadline,
                        budget_ms=verify_budget_ms)

    # Start Stockfish (or use provided proc for testing)
    own_proc = _proc is None
    proc = _proc
    if own_proc:
        try:
            proc = subprocess.Popen(
                [stockfish_path],
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
            )
            proc.stdin.write("uci\n")
            proc.stdin.write("isready\n")
            proc.stdin.write(f"setoption name MultiPV value 1\n")
            proc.stdin.flush()
            # Wait for readyok
            deadline = time.monotonic() + 5
            while time.monotonic() < deadline:
                line = proc.stdout.readline().strip()
                if line == "readyok":
                    break
        except FileNotFoundError:
            return {"error": f"Stockfish not found at {stockfish_path}."}

    try:
        # Every eval from White's side: UCI scores are the side to move's, and
        # comparing them raw across a move flips the sign each ply — a won game
        # came back with nearly every move a "blunder".
        scanned = [_white_eval(b, proc) for b in positions]
    finally:
        if own_proc and proc:
            try:
                proc.stdin.write("quit\n")
                proc.stdin.flush()
                proc.wait(timeout=5)
            except (BrokenPipeError, subprocess.TimeoutExpired):
                proc.kill()
    # A test's stand-in process has no deeper search to check with.
    return _moments(positions, moves_san, scanned, threshold, verify=_verify_claim if own_proc else None,
                    deadline=deadline, budget_ms=verify_budget_ms)


def clear_verdicts() -> None:
    """Forget the checks' verdicts (src/tools/stockfish.clear_analysis_cache clears them with the analyses)."""
    with _verdicts_lock:
        _verdicts.clear()


def _verify_claim(board: chess.Board, played: str, instead: str, max_ms: int) -> float | None:
    """How much better *instead* is than *played* (UCI) for the side to move, in capped pawns, by a search of just the
    two moves to VERIFY_DEPTH within *max_ms*; None when the search says nothing about both."""
    from src.tools import stockfish

    moves = (played, instead)
    fen = board.fen()
    key = (fen, played, instead)
    with _verdicts_lock:
        if key in _verdicts:
            _verdicts.move_to_end(key)
            return _verdicts[key]
    res = stockfish._cache_get(fen, VERIFY_DEPTH, 2, moves)
    if res is None:
        res = stockfish.analyze_position(fen, depth=VERIFY_DEPTH, multipv=2, searchmoves=moves, max_ms=max_ms)
        stockfish._cache_put(fen, res, moves)
    score, deep = {}, True
    for line in res.get("lines") or []:
        first = (line.get("pv") or "").split()[:1]
        if first and first[0] not in score:
            score[first[0]] = _for_mover(float(line.get("score") or 0.0), chess.WHITE)  # already the mover's
            if line.get("mate_in") is None and int(line.get("depth") or res.get("depth") or 0) < VERIFY_MIN_DEPTH:
                deep = False
    if played not in score or instead not in score or not deep:
        return None
    better = score[instead] - score[played]
    with _verdicts_lock:
        _verdicts[key] = better
        while len(_verdicts) > _VERDICTS_MAX:
            _verdicts.popitem(last=False)
    return better


def _check_stopped() -> bool:
    """The job these searches belong to was cancelled (the answer stopped waiting, the board changed)."""
    try:
        from src import engine_pool

        job = engine_pool.current_job()
        return bool(job is not None and job.cancelled)
    except Exception:  # noqa: BLE001
        return False


def _moments(positions: list, moves_san: list, scanned: list, threshold: float, verify=None,
             deadline: float | None = None, budget_ms: int | None = None) -> dict:
    """The critical moments from every position's (White-side eval, engine line). *verify* (board, played UCI,
    alternative UCI, ms) → how much better the alternative is: a claim a deeper look does not confirm is dropped.
    The checks spend at most *budget_ms* (default VERIFY_BUDGET_MS), and end by *deadline* (time.monotonic())."""
    evals = [score for score, _ in scanned]

    # A move is critical when the mover's own evaluation drops by the threshold.
    critical = []
    for i in range(len(moves_san)):
        eval_before = evals[i]
        eval_after = evals[i + 1]
        mover = positions[i].turn
        before = _for_mover(eval_before, mover)
        after = _for_mover(eval_after, mover)
        loss = before - after
        if loss < threshold:
            continue
        # The engine's own choice is never the mistake: a drop after it is the shallow search's horizon, not the move
        # (tester 20.11: Morphy's 15.Bxd7+ in the Opera Game, the best move with mate after 16.Qb8+!, came out as
        # «blunder −6.34» at depth 12 and the coach told a better 15.Bxf6).
        engine_line = _san_line(positions[i], scanned[i][1])
        if engine_line and engine_line[0] == moves_san[i]:
            continue

        if before > EVAL_CAP and after <= EVAL_CAP:
            moment_type = "missed_mate"
        elif after < -EVAL_CAP:
            moment_type = "blunder"  # walked into a forced mate
        else:
            moment_type = "blunder" if loss >= 3.0 else "mistake"

        moment = {
            "move_number": positions[i].fullmove_number,
            "side": "white" if mover == chess.WHITE else "black",
            "move": moves_san[i],
            "eval_before": round(eval_before, 2),
            "eval_after": round(eval_after, 2),
            "eval_change": round(eval_after - eval_before, 2),
            "type": moment_type,
            "fen_before": positions[i].fen(),
        }
        # What the engine wanted instead — the scan already searched this
        # position, so the review needs no analyze_position round per moment.
        best_line = _san_line(positions[i], scanned[i][1])
        if best_line and best_line[0] != moves_san[i]:
            moment["best_move"] = best_line[0]
            moment["best_line"] = " ".join(best_line)
        critical.append((loss, moment, i))

    # The biggest swings first, each checked deeper until enough are confirmed; a claim left unchecked when the
    # budget runs out stays as the scan found it (as before the check).
    by_loss = sorted(critical, key=lambda c: -c[0])
    kept, dropped, unchecked = [], 0, 0
    spent_ms = 0.0
    for loss, moment, i in by_loss:
        if MAX_MOMENTS > 0 and len(kept) >= MAX_MOMENTS:
            break
        instead = (scanned[i][1] or [None])[0]
        left = (VERIFY_BUDGET_MS if budget_ms is None else budget_ms) - spent_ms
        if deadline is not None:
            left = min(left, (deadline - time.monotonic()) * 1000.0)
        checked = False
        if verify is not None and instead and left >= 200 and not _check_stopped():
            board = positions[i]
            played = board.parse_san(moves_san[i]).uci()
            t0 = time.monotonic()
            try:
                better = verify(board, played, instead, int(min(VERIFY_MS, left)))
            except Exception as exc:  # noqa: BLE001 — an unchecked claim
                logger.warning("critical moment check failed: %s", exc)
                better = None
            spent_ms += (time.monotonic() - t0) * 1000.0
            checked = better is not None
            if checked and better < threshold:
                dropped += 1
                continue
        if verify is not None and instead and not checked and loss < UNCHECKED_KEEP:
            unchecked += 1  # not a moment until a deeper look says so (UNCHECKED_KEEP)
            continue
        kept.append((loss, moment, i))
    found = len(critical) - dropped - unchecked
    # Back in game order.
    moments = [m for _, m, _ in sorted(kept, key=lambda c: c[2])]

    result = {
        "total_moves": len(moves_san),
        "evals_from": "white",  # eval_* fields: + good for White; ±10000 = forced mate
        "engine_depth": ANALYSIS_DEPTH,
        "critical_moments": moments,
    }
    if found > len(moments):
        result["moments_found"] = found
    if unchecked:
        result["moments_unchecked"] = unchecked  # possible moments the deeper look has not reached yet
    return result


def as_told_in_game(result: dict, told: dict) -> dict:
    """*result* with the better move of a moment replaced by the one the coach's own game record holds for that
    move (*told*: ply → SAN, src/game_mode.told_better_moves). One position, one better move: the game judged the
    student's move when it was played and told «better 6.Qf3»; the review's scan searched the position again and its
    card said «6.g4» — two near-equal moves, each the first line of its own search (tester 02.12: «ребёнок получает
    два разных совета на один и тот же момент»). The record is what was already said, so the review follows it.
    Returns *result* itself when nothing changes; never raises."""
    try:
        moments = result.get("critical_moments") or []
        changed = []
        for m in moments:
            ply = (int(m.get("move_number") or 0) - 1) * 2 + (1 if m.get("side") == "white" else 2)
            said = told.get(ply)
            if not said or said == m.get("best_move"):
                changed.append(m)
                continue
            board = chess.Board(m.get("fen_before"))
            move = board.parse_san(said)  # raises when the record's move does not fit the position
            if board.san(move) == m.get("move"):
                changed.append(m)
                continue
            changed.append({**m, "best_move": board.san(move), "best_line": board.san(move)})
        if all(a is b for a, b in zip(changed, moments)):
            return result
        return {**result, "critical_moments": changed}
    except Exception:  # noqa: BLE001 — the scan's own moves stand
        logger.debug("review not aligned with the game record", exc_info=True)
        return result


def _pool_on() -> bool:
    from src.tools.stockfish import pool_on

    return pool_on()


def _cached_eval(fen: str):
    """A position's depth-ANALYSIS_DEPTH look already in hand (src/tools/stockfish): the analysis cache (a deeper look
    serves, as it does every caller), else the exact store a game's annotation evals fill. None when neither has it."""
    from src.tools import stockfish

    hit = stockfish._cache_get(fen, ANALYSIS_DEPTH, 1) or stockfish.exact_get(fen, ANALYSIS_DEPTH, 1)
    return hit if hit and hit.get("lines") else None


def _as_scan(board: chess.Board, result: dict) -> tuple[float, list[str]]:
    """(White-side eval, UCI line) from an analysis result, as _white_eval reads Stockfish's own output."""
    top = result["lines"][0]
    mate = top.get("mate_in")
    score = MATE_SCORE * (1 if mate > 0 else -1) if mate is not None else float(top.get("score") or 0.0)
    pv = (top.get("pv") or "").split()
    return (score if board.turn == chess.WHITE else -score), pv


# The positions a scan is searching right now (fen → (priority, event set when its search ends)): a second scan of
# the same game (the turn's review step beside the background scan of the board it loaded, two students' reviews of
# one famous game) reads the result instead of searching it again — but never waits for a scan further back, which
# a waiting answer may stop at any moment.
_inflight_lock = threading.Lock()
_inflight: dict = {}


def _claim(fen: str, prio: int, force: bool = False):
    """Mark *fen* as searched by a scan at *prio*; None when a scan at least as urgent searches it (unless *force*)."""
    with _inflight_lock:
        held = _inflight.get(fen)
        if held is not None and held[0] <= prio and not force:
            return None
        claim = (prio, threading.Event())
        if held is None or held[0] > prio:
            _inflight[fen] = claim
        return claim


def _release(fen: str, claim) -> None:
    if claim is None:
        return
    with _inflight_lock:
        if _inflight.get(fen) is claim:
            del _inflight[fen]
    claim[1].set()


def _wait_inflight(fen: str) -> None:
    with _inflight_lock:
        held = _inflight.get(fen)
    if held is not None:
        held[1].wait(TIMEOUT_PER_MOVE)


# The engine time of one scan search on this host now (ms, without the wait for a process), learned from every scan's
# searches: what a turn's review step expects to spend on each position it still has to search (scan_estimate_ms).
SEARCH_MS_START = 100.0
SEARCH_MS_ALPHA = 0.1
_search_ms = [SEARCH_MS_START]


def _note_search(ms: float) -> None:
    if ms > 0:
        with _inflight_lock:
            _search_ms[0] += SEARCH_MS_ALPHA * (ms - _search_ms[0])


def scan_estimate_ms(pgn: str) -> tuple[int, float]:
    """(positions still to search, the time a review scan of *pgn* would take now) — the searched positions come from
    the cache; the rest are split between the pool's processes, each search costing this host's search time plus the
    wait an answer-time search has for a process now (src/engine_pool.answer_wait_ms: the other students' answers it
    queues with). (0, 0.0) when everything is in hand; (-1, 0.0) when the game cannot be read."""
    from src import config, engine_pool

    try:
        game = chess.pgn.read_game(io.StringIO(pgn or ""))
    except Exception:  # noqa: BLE001
        return -1, 0.0
    if game is None:
        return -1, 0.0
    board, missing = game.board(), 0
    for move in [None, *game.mainline_moves()]:
        if move is not None:
            board.push(move)
        if not (board.is_checkmate() or board.is_stalemate() or board.is_insufficient_material()) \
                and _cached_eval(board.fen()) is None:
            missing += 1
    if not missing:
        return 0, 0.0
    procs = max(1, int(getattr(config, "STOCKFISH_POOL_SIZE", 2) or 1))
    halves = 1 if missing < 8 else min(2, procs)
    return missing, missing / halves * (_search_ms[0] + engine_pool.answer_wait_ms())


def _scan_pooled(positions: list, halves: int | None = None):
    """Every position's eval on the engine pool (plan 31.10 P7a): positions analysed before (the game's evals, the
    precompute, an engine line) come from the cache; the rest are searched to ANALYSIS_DEPTH in game order with the
    hash kept from move to move, as the scan's own process did — split in two halves, one per process, unless the
    scan runs in the background (one process). None when the engine is not available."""
    from src import engine_pool
    from src.tools import stockfish

    out: list = [None] * len(positions)
    missing = []
    for i, b in enumerate(positions):
        if b.is_checkmate():
            out[i] = ((-MATE_SCORE if b.turn == chess.WHITE else MATE_SCORE), [])
        elif b.is_stalemate() or b.is_insufficient_material():
            out[i] = (0.0, [])
        else:
            hit = _cached_eval(b.fen())
            if hit is not None:
                out[i] = _as_scan(b, hit)
            else:
                missing.append(i)
    if not missing:
        return out
    prio = engine_pool.current_priority()
    job = engine_pool.current_job()
    if halves is None:
        halves = 1 if prio >= engine_pool.PRIORITY_BACKGROUND or len(missing) < 8 else 2
    size = -(-len(missing) // halves)
    parts = [missing[k:k + size] for k in range(0, len(missing), size)]
    failed = []

    def _run(part):
        own = job or engine_pool.Job("review scan")
        with engine_pool.priority(prio, own):
            searched = 0
            queue, deferred = list(part), []
            while queue or deferred:
                waited = not queue
                if queue:
                    i = queue.pop(0)
                else:
                    # A position another scan was searching: its result, else searched here after all.
                    i = deferred.pop(0)
                    _wait_inflight(positions[i].fen())
                if own.cancelled:
                    failed.extend([i] + queue + deferred)
                    return
                b = positions[i]
                fen = b.fen()
                # Another scan of the same game may have searched it meanwhile — the turn's review step and the
                # background scan of the board it loads run side by side (10.11: the two did every position twice).
                hit = _cached_eval(fen)
                if hit is not None:
                    out[i] = _as_scan(b, hit)
                    continue
                claim = _claim(fen, prio)
                if claim is None:
                    if not waited:
                        deferred.append(i)  # being searched by a scan at least as urgent: read it later
                        continue
                    claim = _claim(fen, prio, force=True)
                try:
                    t0 = time.monotonic()
                    res = engine_pool.search(fen, go=f"depth {ANALYSIS_DEPTH}", multipv=1,
                                             clear_hash=(searched == 0), timeout=TIMEOUT_PER_MOVE)
                    searched += 1
                    if own.cancelled and "error" not in res:
                        # The answer that asked for this scan stopped waiting (src/server._await_review): the search
                        # was stopped part-way — its line is not a depth-12 look, and nothing reads the rest.
                        res = {"error": "cancelled"}
                    if "error" in res or res.get("stopped"):
                        failed.append(i)
                        if res.get("stopped") or own.cancelled:
                            failed.extend(queue + deferred)  # the rest of this half is not searched either
                            return
                        continue
                    result = stockfish._build_result(res["output"], ANALYSIS_DEPTH, None)
                    if not result.get("lines"):
                        out[i] = (0.0, [])  # as _white_eval scores a search that said nothing
                        continue
                    _note_search((time.monotonic() - t0) * 1000.0 - float(res.get("wait_ms") or 0.0))
                    stockfish._cache_put(fen, result)
                    out[i] = _as_scan(b, result)
                finally:
                    _release(fen, claim)

    if len(parts) == 1:
        _run(parts[0])
    else:
        import threading

        threads = [threading.Thread(target=_run, args=(p,), daemon=True) for p in parts]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
    if failed:
        if prio >= engine_pool.PRIORITY_BACKGROUND:
            return None  # a stopped or dropped background scan says nothing
        for i in failed:
            out[i] = (0.0, [])  # as _white_eval scores a failed search
        if len(failed) == len(missing):
            return None
    return out


def _handle_find_critical_moments(args: dict, **kwargs) -> str:
    from src import engine_pool

    with engine_pool.priority(engine_pool.PRIORITY_TOOL):
        result = find_critical_moments(
            pgn=args.get("pgn", ""),
            threshold=args.get("threshold", DEFAULT_THRESHOLD),
        )
    if isinstance(result, dict) and "error" not in result:
        # The card the student gets with this result (src/tool_summaries.build_summary): the model is told its
        # moments and their count with the moments themselves — «три ключевых момента» over a card of six (18.11).
        from src.review_moments import NOT_LISTED_RULE, build_review_moments, card_note

        note = card_note(build_review_moments(result, pgn=args.get("pgn")), found=result.get("moments_found"))
        if note:
            result = {**result, "card_note": note}
        # The whole game was scanned: what is not in ``critical_moments`` is not a mistake of either side.
        result = {**result, "not_listed": "This list is the engine's scan of every move of both sides. " + NOT_LISTED_RULE}
    return json.dumps(result, indent=2, ensure_ascii=False)


registry.register(
    name="find_critical_moments",
    toolset="chess",
    schema=CRITICAL_MOMENTS_SCHEMA,
    handler=_handle_find_critical_moments,
    description="Find critical turning points in a chess game.",
    emoji="⚡",
)
