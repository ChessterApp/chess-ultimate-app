"""Voice tool bridge — expose the chess tool registry to the Gemini Live coach.

The text coach reaches the ~20 chess tools through the Hermes agent loop. The
voice coach (Gemini Live) does its own function-calling, so it needs:

  * ``GET  /api/coach/tools``        — every chess tool's schema in Gemini
                                        ``functionDeclarations`` format.
  * ``POST /api/coach/tool/{name}``  — dispatch one tool and return its result
                                        (plus any board actions it emitted).

Both endpoints are generic: the registry is the single source of truth, so no
tool schema is ever hand-copied here.
"""

import asyncio
import json
import logging
import threading
import time
from typing import Any, Optional

import chess
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

from src.request_skew import CoachRequest
from starlette.concurrency import run_in_threadpool

from src import config
from src.board_protocol import GAME_ACTION, ActionType, GAME_VIEW_ACTION
from src.cost_monitor import record_voice_event
from src.event_logger import log_event
from src.middleware.rate_limiter import enforce_rate_limit, voice_tool_rate_limiter
from src.session_persistence import SessionLoadError
from src.sessions import session_store
from src.tool_selector import select_tool_subset

try:
    from tools.registry import registry
except ImportError:  # pragma: no cover - registry always present in deployment
    registry = None

logger = logging.getLogger("hermes.tool_bridge")

router = APIRouter()

CHESS_TOOLSET = "chess"

# External MCP-server tools are registered under toolsets named ``mcp-<name>``
# by the framework's discover_mcp_tools(). They're only surfaced to the coach
# when COACH_MCP_ENABLED is on (see build_tool_declarations).
MCP_TOOLSET_PREFIX = "mcp-"

# Keys that are valid JSON Schema but rejected by Gemini's function-calling
# schema (an OpenAPI 3.0 subset). Stripped recursively from every tool schema.
_UNSUPPORTED_SCHEMA_KEYS = frozenset(
    {"$schema", "additionalProperties", "default", "$ref", "definitions", "$defs"}
)

# Argument names that identify a user. The model must never be able to set
# these — they are always overridden server-side with the authenticated user.
_IDENTITY_ARG_KEYS = frozenset({"user_id"})

_BOARD_ACTION_TYPES = frozenset({e.value for e in ActionType} | {GAME_ACTION, GAME_VIEW_ACTION})  # game_view: the voice path kept dropping it (prod, 26.10)


def clean_gemini_schema(node: Any) -> Any:
    """Recursively strip JSON-Schema keys Gemini's function-calling rejects."""
    if isinstance(node, dict):
        return {
            key: clean_gemini_schema(value)
            for key, value in node.items()
            if key not in _UNSUPPORTED_SCHEMA_KEYS
        }
    if isinstance(node, list):
        return [clean_gemini_schema(item) for item in node]
    return node


def to_function_declaration(schema: dict, name: Optional[str] = None) -> dict:
    """Convert a registry tool schema to a Gemini functionDeclaration.

    The registry key (*name*) is authoritative — the same rule the agent's
    ``get_definitions`` uses — so a schema with a missing/blank ``name`` still
    produces a valid declaration.
    """
    parameters = clean_gemini_schema(schema.get("parameters", {}))
    return {
        "name": name or schema.get("name", ""),
        "description": schema.get("description", ""),
        "parameters": parameters,
    }


def _declaration_tool_names() -> list[str]:
    """Tool names to declare: the chess toolset, plus ``mcp-*`` when enabled.

    With ``COACH_MCP_ENABLED`` off this is exactly the chess toolset, so the
    declarations are byte-identical to the pre-Phase-2 behavior. When the flag
    is on, tools from every toolset whose name starts with ``mcp-`` are appended
    so the coach can call the off-process engine MCP tools. The flag is read via
    the config module so it reflects the current environment.
    """
    names = list(registry.get_tool_names_for_toolset(CHESS_TOOLSET))
    if config.COACH_MCP_ENABLED:
        for toolset in registry.get_registered_toolset_names():
            if toolset.startswith(MCP_TOOLSET_PREFIX):
                names.extend(registry.get_tool_names_for_toolset(toolset))
    return names


def build_tool_declarations(
    query: Optional[str] = None,
    topk: Optional[int] = None,
    mode: str = "full",
) -> list[dict]:
    """Return Gemini functionDeclarations for the coach's tools.

    Default (and whenever ``COACH_TOOL_SUBSET`` is off or no *query* is given)
    is the full toolset, byte-identical to the historical behavior. When the
    flag is on and a *query* is supplied, a query-relevant subset is selected
    (core tools always kept) to cut per-turn token payload.

    When ``COACH_MCP_ENABLED`` is on, tools from ``mcp-*`` toolsets are included
    alongside the chess tools; tool-subsetting (when enabled) then applies to
    the combined set. With the MCP flag off, only chess tools are declared.
    """
    if registry is None:
        return []
    declarations = []
    for name in _declaration_tool_names():
        if not name:
            continue
        schema = registry.get_schema(name)
        if not schema:
            continue
        declarations.append(to_function_declaration(schema, name=name))

    if not config.COACH_TOOL_SUBSET or not query:
        return declarations

    k = topk if topk is not None else config.COACH_TOOL_SUBSET_TOPK
    return select_tool_subset(declarations, query, topk=k, mode=mode)


def _is_chess_tool(name: str) -> bool:
    """True when *name* is a tool registered under the chess toolset."""
    if registry is None:
        return False
    return registry.get_toolset_for_tool(name) == CHESS_TOOLSET


def _override_identity_args(name: str, args: dict, user_id: str) -> dict:
    """Force user-identity args to the authenticated user before dispatch.

    Overrides any identity key the model supplied, and also injects the id when
    the tool's schema declares an identity param the model omitted.
    """
    safe_args = dict(args)
    schema = registry.get_schema(name) if registry else None
    declared = set()
    if isinstance(schema, dict):
        props = schema.get("parameters", {}).get("properties", {})
        if isinstance(props, dict):
            declared = set(props.keys())
    for key in _IDENTITY_ARG_KEYS:
        if key in safe_args or key in declared:
            safe_args[key] = user_id
    return safe_args


def _final_fen_from_pgn(pgn: str) -> Optional[str]:
    """Return the FEN of the final position of a PGN, or None if unparseable."""
    import io

    import chess.pgn

    try:
        game = chess.pgn.read_game(io.StringIO(pgn))
        if game is None:
            return None
        board = game.end().board()
        return board.fen()
    except Exception:
        return None


def _extract_board_actions(result: Any) -> list[dict]:
    """Return board-action dicts embedded in a parsed tool result: the result
    itself (board_control), a list of them, or a ``board_actions`` list carried
    next to the data (get_topic's example, get_lesson's exercise)."""
    actions: list[dict] = []
    candidates = result if isinstance(result, list) else [result]
    if isinstance(result, dict) and isinstance(result.get("board_actions"), list):
        candidates = result["board_actions"]
    for candidate in candidates:
        if isinstance(candidate, dict) and candidate.get("type") in _BOARD_ACTION_TYPES:
            actions.append(candidate)
    return actions


def _sync_session_board(session, board_actions: list[dict]) -> None:
    """Update a session's board_state from set_fen / set_puzzle / load_pgn actions."""
    for action in board_actions:
        atype = action.get("type")
        fen = None
        if atype in (ActionType.SET_FEN.value, ActionType.SET_PUZZLE.value):
            fen = action.get("fen")
        elif atype == ActionType.LOAD_PGN.value and action.get("pgn"):
            fen = _final_fen_from_pgn(action["pgn"])
        if not fen:
            continue
        try:
            if atype == ActionType.SET_PUZZLE.value:
                # A puzzle put up in voice — the page's get_puzzle call or the model's own board_control — goes on
                # the board as in the text turn: a puzzle with its solution, in the session's record of tasks, a
                # warm-up at it (Session.apply_board_actions, src/tasks.py). Until 29.11 only its position was kept
                # here, so in voice the board was never a puzzle's: no solution to guard, no task to count.
                session.apply_board_actions([action])
                continue
            session.set_board_state(fen)
            board = session.get_board(session.active_board_id)
            if board is not None:
                board.mark_coach(str(atype))  # a tool's position, not the student's own (2026-10-20)
        except (ValueError, TypeError):
            logger.debug("Skipping board sync for invalid FEN: %s", fen)


def _tool_error_payload(name: str, exc: Exception) -> dict:
    """Structured, model-readable error envelope for a failed tool dispatch.

    Shaped so the LLM can recover (retry or pick another tool) instead of the
    endpoint bubbling a fatal 500. Mirrors the ``{"error": ...}`` contract the
    dispatch endpoint already returns for tool-reported errors.
    """
    return {
        "error": {
            "tool": name,
            "type": type(exc).__name__,
            "message": str(exc) or type(exc).__name__,
            "recoverable": True,
        }
    }


def _classify_tool_result(name: str, args: dict, raw: Any) -> tuple[bool, Optional[str], dict]:
    """Build (ok, error_code, payload) for a voice ``tool_call`` coach event.

    Mirrors the text loop's ``_tool_call_payload`` (server.py): parses the result
    to classify success/failure, truncates args + a result summary, and folds in
    the ``check_moves`` legal/illegal verdict (the hallucination metric).
    """
    parsed = None
    try:
        parsed = json.loads(raw) if isinstance(raw, str) else raw
    except (json.JSONDecodeError, TypeError):
        parsed = None

    ok = True
    error_code: Optional[str] = None
    if isinstance(parsed, dict) and "error" in parsed:
        ok = False
        err = parsed.get("error")
        if isinstance(err, dict):
            error_code = str(err.get("type") or err.get("message") or "error")[:100]
        else:
            error_code = str(err)[:100]

    payload: dict = {
        "args": str(args)[:500],
        "result_summary": str(raw)[:500],
    }
    if name == "check_moves" and isinstance(parsed, dict):
        results = parsed.get("results")
        if isinstance(results, list):
            legal = sum(1 for r in results if isinstance(r, dict) and r.get("legal") is True)
            payload["check_moves_verdict"] = {
                "candidates": len(results),
                "legal": legal,
                "illegal": len(results) - legal,
            }
    return ok, error_code, payload


def dispatch_tool_safely(name: str, args: dict, **kwargs) -> str:
    """Dispatch a tool, converting any raised exception into a structured error.

    ``registry.dispatch`` already catches most handler exceptions and returns a
    JSON error string, but a malformed call (or a bug outside the handler) can
    still raise. This outer guard ensures such a failure yields a recoverable
    error envelope the model can act on rather than an unhandled 500. Successful
    dispatch is returned verbatim — behavior is unchanged on the happy path.
    """
    try:
        return registry.dispatch(name, args, **kwargs)
    except Exception as exc:  # noqa: BLE001 - deliberately broad, never re-raise
        logger.warning("Tool dispatch raised for %s: %s", name, exc, exc_info=True)
        return json.dumps(_tool_error_payload(name, exc))


class ToolDispatchRequest(CoachRequest):
    args: dict[str, Any] = {}
    session_id: Optional[str] = None
    # The student's last words (voice): the board lock is decided from them, as the text coach's
    # turn decides it from the message (src/board_lock.py).
    utterance: Optional[str] = None
    # The site's interface language (the proxy resolves it as the page does): the tools below read
    # args["locale"] for their lesson/topic texts and fell back to Russian (seam audit 28.10).
    locale: Optional[str] = None
    # "site" when the page made the call itself for the student's words (useGeminiLive siteToolCall), not the model:
    # «давай заново» from both is one restart, and only the site's call does it (src/tools/game_play.py, 29.10).
    caller: Optional[str] = None
    # The position the student's board shows (the page's FEN, as the text turn sends it): arrows are judged on it. While
    # a game against the coach is live the page does not sync a browsed position to the server (review 06.11).
    shown_fen: Optional[str] = None
    # What the page shows as the call is made — its mode, the puzzle on the panel (CoachChatRequest.screen, 29.11):
    # in Live voice too a puzzle panel closed on the screen is a puzzle left, not one being solved.
    screen: Optional[dict] = None


# Tools whose handler reads args["locale"] (src/tools: puzzles, knowledge_topics, learning_path,
# training_recommender). Only these get it: the others never see an argument they do not declare.
_LOCALE_TOOLS = frozenset({
    "get_puzzle", "get_topic", "list_topics", "get_lesson", "get_learning_path", "training_recommender",
})
_SITE_LOCALES = frozenset({"ru", "en", "kz"})


def _with_locale(name: str, args: dict, locale: Optional[str]) -> dict:
    """*args* with the interface *locale* for a tool that reads it; the model's own choice stays."""
    if name not in _LOCALE_TOOLS or locale not in _SITE_LOCALES or args.get("locale"):
        return args
    return {**args, "locale": locale}


# The board lock a voice tool call runs under. Calls of one model turn come in parallel: the lock
# stays until the last of them is done (a text turn of the same session keeps its own lock).
_voice_locks: dict[str, int] = {}
_voice_locks_guard = threading.Lock()


def _dispatch_voice(name: str, args: dict, session, utterance: Optional[str], caller: Optional[str] = None) -> str:
    """The tool in the student's coach session, under the board lock their words call for."""
    if session is None:
        return dispatch_tool_safely(name, args)
    from src.board_lock import _board_lock_level, board_lock_with_owner
    from src.tools.game_play import live_game_board

    live = live_game_board(session) is not None
    if config.COACH_HIDDEN_BOARD:
        # The student's own position stays unless their words ask for another (src/question_position).
        fen, strict, reason = board_lock_with_owner(utterance or "", True, live, session)
    else:
        fen, strict, reason = _board_lock_level(utterance or "", True, live, session.board_state)
    owned = False
    with _voice_locks_guard:
        depth = _voice_locks.get(session.id, 0)
        if fen and (depth or session.board_lock is None):
            if not depth:
                session.lock_board(fen, strict=strict, reason=reason)
            _voice_locks[session.id] = depth + 1
            owned = True
    try:
        extra = {"caller": "site"} if caller == "site" else {}
        return dispatch_tool_safely(name, args, session_id=session.id, student_message=utterance or "", **extra)
    finally:
        if owned:
            with _voice_locks_guard:
                left = _voice_locks.get(session.id, 1) - 1
                if left <= 0:
                    _voice_locks.pop(session.id, None)
                    session.lock_board(None)
                else:
                    _voice_locks[session.id] = left


def _get_user_id(request: Request) -> str:
    """Extract the required X-User-Id header."""
    user_id = request.headers.get("x-user-id")
    if not user_id:
        raise HTTPException(status_code=401, detail="X-User-Id header required")
    return user_id


@router.get("/api/coach/tools")
async def coach_tools(
    q: Optional[str] = None,
    topk: Optional[int] = None,
    mode: str = "full",
) -> dict:
    """Return chess tool schemas as Gemini functionDeclarations.

    With no query params (or COACH_TOOL_SUBSET off) this returns the full
    toolset exactly as before. When the flag is on, an optional ``q`` selects a
    relevant subset; ``topk`` and ``mode`` (``full``/``panel``) tune it.
    """
    return {"tools": build_tool_declarations(query=q, topk=topk, mode=mode)}


@router.post("/api/coach/tool/{name}")
async def coach_tool_dispatch(name: str, body: ToolDispatchRequest, request: Request):
    """Dispatch a single chess tool for the voice coach.

    Returns ``{"result": ..., "board_actions": [...]}`` on success, or
    ``{"error": ...}`` (HTTP 200) when the tool fails — the voice model always
    needs a tool response, even on failure. Unknown tool -> 404. Rate limited
    per user/tier (429 when exceeded); each invocation is metered to
    ``token_usage`` with ``surface="voice"``.
    """
    user_id = _get_user_id(request)
    # The voice coach's tools see /learn's locks as the text coach's do (src/learn_access.py, 22.11).
    from src import learn_access

    learn_access.note_floor(user_id, learn_access.floor_from_header(request.headers.get("x-learn-floor")))

    # Same sliding-window mechanism/tiers as text chat, on the voice-tool limiter.
    await enforce_rate_limit(request, limiter=voice_tool_rate_limiter)

    if not _is_chess_tool(name):
        raise HTTPException(status_code=404, detail=f"Unknown tool: {name}")

    # Meter the voice tool invocation (fire-and-forget). One row per call so the
    # per-session tool-call count can be reconstructed for cost estimation.
    record_voice_event(user_id, body.session_id, tool_name=name)

    args = _with_locale(name, _override_identity_args(name, body.args or {}, user_id), body.locale)

    # registry.dispatch is synchronous and can block for seconds (e.g. a
    # Stockfish analysis at depth 18). Run it off the event loop so slow tools
    # don't freeze concurrent requests such as /health. dispatch_tool_safely
    # additionally converts any raised exception into a structured error
    # envelope so a malformed tool call never bubbles a fatal 500.
    # The coach session (when it is the caller's): the tools see it as the text coach's do — the
    # board lock, the game on the board (src/tools/game_play.py). Before 2026-10-12 the voice
    # calls ran without it.
    session = None
    if body.session_id:
        try:
            session = await asyncio.to_thread(session_store.get, body.session_id, user_id)
        except SessionLoadError:
            raise  # the game is unknown, not absent: 503, never the tool in "no game" mode (28.10)
        except Exception:  # noqa: BLE001 — the tool still runs, without the session
            session = None
    if session is not None and body.screen:
        try:  # the screen's own word on what it shows, as in a typed turn (src/tasks.reconcile)
            from src import tasks

            tasks.reconcile(session, session.active_board(), body.screen)
        except Exception:  # noqa: BLE001 — bookkeeping never keeps a tool from running
            logger.debug("screen reconcile failed (voice tool)", exc_info=True)
    started = time.monotonic()
    raw = await run_in_threadpool(_dispatch_voice, name, args, session, body.utterance, body.caller)
    duration_ms = int((time.monotonic() - started) * 1000)

    # Persist the voice tool execution to coach_events (Phase 2, Task 3). This is
    # the authoritative record — the browser's tool beacon only surfaces calls the
    # server never executed (rate-limited / proxy failures). Fail-open.
    ok, error_code, evt_payload = _classify_tool_result(name, args, raw)
    log_event(
        "tool_call",
        severity="info" if ok else "warn",
        surface="voice",
        user_id=user_id,
        session_id=body.session_id,
        tool_name=name,
        duration_ms=duration_ms,
        ok=ok,
        error_code=error_code,
        payload=evt_payload,
    )

    try:
        parsed = json.loads(raw) if isinstance(raw, str) else raw
    except (json.JSONDecodeError, TypeError):
        parsed = raw

    if isinstance(parsed, dict) and "error" in parsed:
        return {"error": parsed["error"]}

    board_actions = _extract_board_actions(parsed)

    if body.session_id and board_actions:
        session = await asyncio.to_thread(session_store.get, body.session_id, user_id)
        if session is not None:
            # Arrows a piece cannot draw are dropped here as in the text turn (board_markup.prune_arrows): the
            # voice model drew «the knight d4 attacks c4» on Alexander's phone (24.10) — the text path had the
            # pruning since 01.10, the voice path returned the arrows as drawn.
            board_actions, dropped = _prune_voice_arrows(board_actions, session, body.shown_fen)
            if dropped and isinstance(parsed, dict):
                parsed = {**parsed, "arrows_dropped": dropped,
                          "arrows_note": "These arrows were NOT drawn — the piece on the square cannot move that way, "
                                         "or the move was made on another position of the game than the board shows. "
                                         "Do not describe them as attacks or threats, nor as drawn."}
            # …and a move of the solution of the puzzle the student is still solving is not drawn either — the text
            # turn's rule again (src/solution_guard.py, 17.11: a hint asked for, the solution's arrow on the board).
            # The puzzle_solution tool, when the student did ask, has marked the solution as shown before this.
            board_actions, withheld = _withhold_solution(board_actions, session)
            if withheld and isinstance(parsed, dict):
                parsed = {**parsed, "solution_withheld": withheld,
                          "solution_note": "These marks were NOT drawn: they show the solution of the puzzle the "
                                           "student is still solving. Hint in words only — the idea, the target or "
                                           "the piece — and do not say they were drawn."}
            _sync_session_board(session, board_actions)

    return {"result": parsed, "board_actions": board_actions}


def _withhold_solution(actions: list, session) -> tuple[list, list]:
    """(the actions without the marks that draw the solution of the unsolved puzzle on the session's board, the
    moves withheld) — src/solution_guard.withhold_solution, judged on the board before these actions change it."""
    try:
        from src.solution_guard import withhold_solution

        return withhold_solution(actions, session.active_board())
    except Exception:  # noqa: BLE001 — bookkeeping never breaks a tool call
        logger.debug("solution guard failed", exc_info=True)
        return list(actions), []


def _prune_voice_arrows(actions: list, session, shown_fen: Optional[str] = None) -> tuple[list, list]:
    """(the actions with the arrows that cannot be drawn removed, the arrows removed as 'd4c4: a knight cannot go
    there' / 'f3e5: it is the game's move 6.Nxe5, made on another position…') — the text turn's rule
    (src/board_markup.prune_board_actions). *session* may also be a FEN (the board with no game).

    The arrows are judged on the position the student sees: *shown_fen* when the page sent it, located in the game on
    the active board. Without it a live game's board is the live position only — the page does not sync a position
    browsed back to (page.tsx: «if (gameLive) return»), so a move of the game is not judged as «made on another
    position» there: the student may be looking at that position (review 06.11)."""
    from src.board_markup import prune_board_actions

    if isinstance(session, str) or session is None:
        fen, pgn, ply = session, None, None
    else:
        fen, pgn, ply = session.board_state, None, None
        shown = _valid_fen(shown_fen)
        try:
            board = session.active_board()
            if board is not None and board.pgn:
                if shown:
                    pgn, ply = board.pgn, (board.ply if board.fen == shown else None)
                elif board.fen == fen and board.kind != "game":
                    pgn, ply = board.pgn, board.ply
        except Exception:  # noqa: BLE001
            pass
        if shown:
            fen = shown
    if not fen:
        return list(actions), []
    return prune_board_actions(actions, fen, pgn, ply)


def _valid_fen(fen: Optional[str]) -> Optional[str]:
    if not isinstance(fen, str) or not fen.strip():
        return None
    try:
        return chess.Board(fen.strip()).fen()
    except (ValueError, TypeError):
        return None
