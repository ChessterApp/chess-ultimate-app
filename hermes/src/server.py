"""Hermes Chess Coach — FastAPI server.

Exposes an OpenAI-compatible /v1/chat/completions endpoint
backed by Hermes AIAgent with the chess coach persona.
"""

import json
import logging
import os
import re
import shutil
import threading
import time
import uuid
import asyncio

import chess
from concurrent.futures import ThreadPoolExecutor, TimeoutError as FutureTimeout
from contextlib import asynccontextmanager
from typing import Annotated, Any, NamedTuple, Optional

import uvicorn
from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import AfterValidator, BaseModel, Field

from src.request_skew import CoachRequest, current_scope as _request_scope, note_unknown_fields

from src.config import (
    load_env,
    load_profile_config,
    load_soul,
    get_port,
    get_model_config,
    get_api_key,
    fallback_model_for,
    quick_model,
    PROFILE_DIR,
)
# load_env() must run before importing src.sessions: the global session store
# reads SUPABASE_* at import time, and without the .env loaded persistence
# silently degrades to in-memory (sessions would not survive restarts).
load_env()

from src.middleware.response_envelope import (  # noqa: E402
    extract_board_actions,
    tool_board_actions,
    wrap_response,
)
from src.middleware.rate_limiter import (  # noqa: E402
    enforce_rate_limit,
    rate_limiter,
    voice_token_rate_limiter,
    voice_tool_rate_limiter,
    voice_tts_rate_limiter,
    get_user_tier,
    DEFAULT_TIER,
)
from src.middleware.circuit_breaker import stockfish_circuit, supabase_circuit
from src.model_router import route_model, explain_route
from src.prompt_builder import (
    attach_turn_context,
    build_system_prompt,
    build_voice_prompt,
    engine_note_block,
    hypothetical_block,
    conversation_language,
    spoken_so_far,
    language_note,
    review_block,
    get_prompt_version,
)
from src.event_logger import log_event, new_turn_id
from src.answer_check import strip_leaning_start
from src.fen_repair import repair_fen
from src.coach_feedback import upsert_feedback, delete_feedback
from src.tool_summaries import build_summary
from src.identity import current_user_id
from src.board_protocol import GAME_ACTION
from src import config
from src import coach_diagnostics as diag
from src.processors.text_normalize import normalize_text
from src.sessions import session_store
from src.user_profile import load_user_profile, save_user_profile, UserProfile
from src.cost_monitor import (
    cost_monitor,
    record_openrouter_usage,
    record_voice_event,
    record_voice_usage,
)
from src.analytics import analytics_tracker
from src.analytics_db import compute_user_analytics, get_admin_analytics_cached
from src.retention import retention_loop
from src.billing import (
    create_checkout_session,
    get_subscription_status,
    handle_webhook_event,
    verify_whop_signature,
)
from src.voice_metrics import (
    MAX_BODY_BYTES,
    beacon_to_event,
    record_metric,
    sanitize_metric,
)
from src.voice_quota import voice_quota_ledger
from src.text_quota import text_quota_ledger
from src.voice_engine_note import engine_note
from src.transcript_sweep import delete_session_files
from src.board_markup import MarkupFilter, strip_markup, prune_board_actions
from src.lesson_links import LessonLinks, lesson_md, link_lessons

# Set HERMES_HOME so the agent picks up the chess coach profile
os.environ.setdefault("HERMES_HOME", str(PROFILE_DIR))

# Structured logging
logger = logging.getLogger("hermes.server")

# Discover and register chess tools with the Hermes tool registry
from src.tools import discover_and_register
_loaded_tools = discover_and_register()
logger.info("Registered %d chess tool modules", len(_loaded_tools))


def _maybe_discover_mcp_tools() -> list[str]:
    """Flag-gated: register external MCP-server tools into the shared registry.

    When ``COACH_MCP_ENABLED`` is true, invoke the Hermes framework's
    ``discover_mcp_tools()`` (it reads ``mcp_servers`` from
    ``~/.hermes/config.yaml`` and registers each server's tools under an
    ``mcp-<name>`` toolset in the same registry the native tools use).

    Guarded so a failed MCP connect — bad config, unreachable server, missing
    ``mcp`` package — can NEVER crash Hermes startup: on any error we log and
    continue with native tools only. Returns the registered MCP tool names
    (empty when the flag is off or discovery fails). The flag is read via the
    config module so it reflects the current environment.
    """
    if not config.COACH_MCP_ENABLED:
        return []
    try:
        from tools.mcp_tool import discover_mcp_tools

        mcp_tools = discover_mcp_tools()
        logger.info(
            "Registered %d MCP tool(s) from configured servers", len(mcp_tools)
        )
        return mcp_tools
    except Exception as exc:
        logger.exception(
            "MCP tool discovery failed — continuing with native tools only"
        )
        diag.record(
            "mcp_discovery_failed",
            level="warning",
            message="MCP tool discovery failed; running with native tools only",
            exc=exc,
        )
        return []


_loaded_mcp_tools = _maybe_discover_mcp_tools()

# Server start time for uptime tracking
_start_time = time.time()


class Message(BaseModel):
    role: str
    content: str


class ChatCompletionRequest(BaseModel):
    messages: list[Message]
    model: Optional[str] = None
    session_id: Optional[str] = None
    temperature: Optional[float] = None
    max_tokens: Optional[int] = None


class ChatCompletionChoice(BaseModel):
    index: int = 0
    message: Message
    finish_reason: str = "stop"


class Usage(BaseModel):
    prompt_tokens: int = 0
    completion_tokens: int = 0
    total_tokens: int = 0


class ChatCompletionResponse(BaseModel):
    id: str
    object: str = "chat.completion"
    created: int
    model: str
    choices: list[ChatCompletionChoice]
    usage: Usage = Field(default_factory=Usage)
    board_actions: list[Any] = Field(default_factory=list)


# Module-level config (loaded at import time)
_config = load_profile_config()
_model_config = get_model_config(_config)
_soul_content = load_soul()


@asynccontextmanager
def _warm_up() -> None:
    """Load at startup what the first questions after a restart used to load.

    Bench 2026-09-29: the first three turns built their agent in 1.1-2.0 s
    (then 0.03 s) and waited 1.1-2.0 s for the engine line — the framework's
    tools, the Stockfish processes and the ECO book index all load on first use.
    """
    started = time.monotonic()
    steps = {}
    try:
        # The analysis processes (src/engine_pool.py, plan 31.10 P7a): started once here, no process per search.
        from src import engine_pool

        if engine_pool.start():
            steps["engine_pool"] = int((time.monotonic() - started) * 1000)
    except Exception:  # noqa: BLE001 — warming up is best-effort
        logger.warning("warm-up: engine pool failed", exc_info=True)
    try:
        _create_agent(quick_model(), "warm-up", session_id="warm-up", user_query="warm-up")
        steps["agent"] = int((time.monotonic() - started) * 1000)
    except Exception:  # noqa: BLE001 — warming up is best-effort
        logger.warning("warm-up: agent failed", exc_info=True)
    try:
        from src.voice_engine_note import engine_note

        # After 1.e4 e5: the engine, the threat search and the ECO book index.
        engine_note("rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2", movetime_ms=200)
        steps["engine"] = int((time.monotonic() - started) * 1000)
    except Exception:  # noqa: BLE001
        logger.warning("warm-up: engine failed", exc_info=True)
    try:
        from src.knowledge_base import load_topics
        from src.llm_transport import shared_http

        load_topics()
        shared_http()
    except Exception:  # noqa: BLE001
        logger.warning("warm-up: knowledge base failed", exc_info=True)
    # The book's positions for «здесь белые пошли 6.Сс4» (src/answer_check_facts.py): 0.9–1.5 s on first use (30.10).
    from src.answer_check_facts import warm_book_index

    warm_book_index()
    # …and the ECO book's position index for the openings check (src/answer_check_openings.py): engine_note above
    # builds it only when its engine analysis succeeds (review 30.10).
    from src.openings_book import warm_position_index

    warm_position_index()
    _timings_log.info("warm-up done %s", json.dumps({**steps, "total": int((time.monotonic() - started) * 1000)}))


async def lifespan(app: FastAPI):
    """Startup/shutdown lifecycle."""
    app.state.config = _config
    app.state.model_config = _model_config
    app.state.soul_content = _soul_content
    # Every turn holds one executor thread for the whole agent call (5–40 s)
    # and one for the reaction; the default pool (cpu+4, 6–8 on the host)
    # queued the session/profile steps of the next students invisibly.
    asyncio.get_running_loop().set_default_executor(
        ThreadPoolExecutor(max_workers=config.COACH_EXECUTOR_THREADS, thread_name_prefix="coach")
    )
    if config.COACH_WARMUP:
        # In the background: the server takes requests at once.
        asyncio.get_running_loop().run_in_executor(None, _warm_up)

    # Daily retention purge (coach_events/analytics_events + local spool).
    # Fire-and-forget background task; kill-switch is RETENTION_ENABLED.
    retention_task = asyncio.create_task(retention_loop())
    app.state.retention_task = retention_task

    try:
        yield
    finally:
        retention_task.cancel()
        try:
            await retention_task
        except (asyncio.CancelledError, Exception):
            pass


app = FastAPI(title="Hermes Chess Coach", version="1.0.0", lifespan=lifespan)

# Voice tool bridge — exposes the chess tool registry to the Gemini Live coach.
from src.tool_bridge import router as tool_bridge_router
app.include_router(tool_bridge_router)


from src.session_persistence import SessionLoadError  # noqa: E402


@app.exception_handler(SessionLoadError)
async def _session_not_loaded(request: Request, exc: SessionLoadError):
    """A session that could not be restored from Supabase is not a session without a game (28.10):
    the request fails with 503 and the next one retries, instead of answering in "no game" mode."""
    return JSONResponse(status_code=503, content={"detail": "The coach session could not be loaded; try again."})


# ── Request ID middleware ──────────────────────────────────────────────


@app.middleware("http")
async def add_request_id(request: Request, call_next):
    """Attach a unique request ID to every request for tracing."""
    request_id = request.headers.get("x-request-id", uuid.uuid4().hex[:12])
    request.state.request_id = request_id

    # Student identity for tool handlers (see src/identity.py): the text path
    # runs tools inside AIAgent, which never sees the request, so expose the
    # authenticated id via a context var for the duration of the request.
    identity_token = current_user_id.set(
        request.headers.get("x-user-id") or request.headers.get("x-clerk-user-id") or ""
    )
    # The body models log fields they do not know by the route that got them (src/request_skew.py).
    scope_token = _request_scope.set(request.scope)

    logger.info(
        "request_start method=%s path=%s request_id=%s",
        request.method,
        request.url.path,
        request_id,
    )

    start = time.monotonic()
    try:
        response = await call_next(request)
    finally:
        current_user_id.reset(identity_token)
        _request_scope.reset(scope_token)
    elapsed = round((time.monotonic() - start) * 1000, 2)

    response.headers["X-Request-Id"] = request_id
    logger.info(
        "request_end path=%s status=%d duration_ms=%.2f request_id=%s",
        request.url.path,
        response.status_code,
        elapsed,
        request_id,
    )
    if response.status_code >= 400:
        diag.record(
            "http_error",
            request_id=request_id,
            level="warning" if response.status_code < 500 else "error",
            message=f"{request.method} {request.url.path} -> {response.status_code}",
            path=request.url.path,
            method=request.method,
            status=response.status_code,
            duration_ms=elapsed,
        )
    return response


# The voice pipeline's direct path (src/direct_access.py, 23.11): added after the request-id middleware, so it runs
# first — the identity that middleware reads is already the pass's.
from src.direct_access import DirectAccess  # noqa: E402
from src import learn_access  # noqa: E402

app.add_middleware(DirectAccess)


def _bearer_token(request: Request) -> str:
    return request.headers.get("authorization", "").removeprefix("Bearer ").strip()


def _is_admin_request(request: Request) -> bool:
    """True when the caller asks for admin scope AND proves it with a secret.

    Admin scope (analytics across all users) is granted only to a bearer token
    matching HERMES_ADMIN_TOKEN or, failing that, the internal HERMES_API_KEY.
    A bare ``x-admin: true`` header — which any client can send — is never
    enough. With neither secret configured admin scope is unavailable.
    """
    import secrets

    if request.headers.get("x-admin") != "true":
        return False
    token = _bearer_token(request)
    if not token:
        return False
    for expected in (os.environ.get("HERMES_ADMIN_TOKEN", ""), get_api_key()):
        if expected and secrets.compare_digest(token, expected):
            return True
    return False


def _verify_api_key(request: Request) -> None:
    """Check the Authorization header against HERMES_API_KEY."""
    expected = get_api_key()
    if not expected:
        return  # No key configured = open access
    auth = request.headers.get("authorization", "")
    token = auth.removeprefix("Bearer ").strip()
    if token != expected:
        raise HTTPException(status_code=401, detail="Invalid API key")


def _clean_user_text(text: str) -> str:
    """NFKC-normalize inbound free-text when COACH_NORMALIZE_INPUT is enabled.

    Off by default (byte-identical passthrough). Applied only to free-text user
    messages — never to FEN/PGN or tool args. Read via the config module so the
    flag can be toggled at runtime.
    """
    if config.COACH_NORMALIZE_INPUT:
        return normalize_text(text)
    return text


def _resolve_model(requested_model: Optional[str], user_message: str = "") -> str:
    """Resolve the model to use based on request and config tiers."""
    if not requested_model:
        # Auto-route based on query complexity
        tiers = _model_config.get("tiers", {})
        return route_model(user_message, tiers, _model_config["default"])
    tiers = _model_config.get("tiers", {})
    if requested_model in tiers:
        return tiers[requested_model]
    return requested_model


def _model_gets_prompt_cache(model: str) -> bool:
    """True for models the framework applies explicit cache_control to (Claude)."""
    return "claude" in (model or "").lower()


OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1"


def _skip_compression_check(agent_cls) -> None:
    """The framework's construction-time check of the compression model's context
    window downloads the models.dev registry (5 MB, ~1–2 s) once an hour — and,
    when that host is unreachable, on EVERY agent construction with a 15 s
    timeout (a failed fetch sets no TTL). The coach builds a fresh agent per
    turn and hands it one message, so context compression never runs: the
    check is a warning about a path the coach does not take."""
    if getattr(agent_cls, "_coach_compression_check_skipped", False):
        return
    agent_cls._check_compression_model_feasibility = lambda self: None
    agent_cls._coach_compression_check_skipped = True


def _create_agent(
    model: str,
    system_prompt: str,
    session_id: Optional[str] = None,
    user_query: Optional[str] = None,
    mode: str = "full",
    fallback_model: Optional[str] = None,
    carry_tools: Optional[tuple] = None,
    spoken_quick: bool = False,
):
    """Create a Hermes AIAgent configured for chess coaching.

    ``spoken_quick``: a spoken turn answered at once — the lesson lookup tools are left out
    (tool_selector.SPOKEN_LOOKUP_TOOLS, 20.11).

    When ``COACH_TOOL_SUBSET`` is enabled and a ``user_query`` is provided, the
    agent's tool schemas are reduced to a query-relevant subset (mirroring the
    voice path). With the flag off or ``user_query`` None the agent is left
    untouched, so behavior is byte-identical to today.

    ``fallback_model`` (an OpenRouter id) arms the framework's own failover:
    on a 429/402 from the primary it switches immediately, on other errors
    after its retries, and finishes the same turn on the fallback. The agent
    then reports the model that actually answered in ``agent.model``.
    """
    from run_agent import AIAgent

    _skip_compression_check(AIAgent)
    api_key = os.environ.get("OPENROUTER_API_KEY", "")
    agent_kwargs = dict(
        model=model,
        api_key=api_key,
        base_url=OPENROUTER_BASE_URL,
        provider="openrouter",
        ephemeral_system_prompt=system_prompt,
        session_id=session_id,
        max_iterations=5,
        tool_delay=0,
        quiet_mode=True,
        skip_context_files=True,
        skip_memory=True,
        persist_session=False,
        enabled_toolsets=["safe", "chess"],
    )
    if fallback_model and fallback_model != model:
        agent_kwargs["fallback_model"] = {
            "provider": "openrouter",
            "model": fallback_model,
            "api_key": api_key,
            "base_url": OPENROUTER_BASE_URL,
        }
    reasoning = _reasoning_config(model)
    if reasoning is not None:
        agent_kwargs["reasoning_config"] = reasoning
    if config.COACH_PROVIDER_SORT:
        agent_kwargs["provider_sort"] = config.COACH_PROVIDER_SORT
    agent = AIAgent(**agent_kwargs)
    _arm_gemini_reasoning(agent)
    _watch_stream_cuts(agent)
    # One pooled connection to OpenRouter, and a stalled first call raced
    # against the fallback model (src/llm_transport.py).
    from src import llm_transport

    llm_transport.install(agent)

    # Claude via OpenRouter gets cache_control breakpoints from the framework;
    # the tool block is part of the cached prefix, so a per-turn tool subset
    # would bust the cache on every turn and cost more than it saves. Keep the
    # full, stable tool set for those models and subset only the others.
    subset_ok = not _model_gets_prompt_cache(model)
    if config.COACH_TOOL_SUBSET and subset_ok and user_query and getattr(agent, "tools", None):
        from src.opening_knowledge import mentions_opening
        from src.tool_selector import select_openai_tool_subset

        all_tools = agent.tools
        agent.tools = select_openai_tool_subset(
            agent.tools,
            user_query,
            topk=config.COACH_TOOL_SUBSET_TOPK,
            mode=mode,
            carry=tuple(carry_tools or ()),
        )
        # A named opening keeps the book tools: «против жареной печени» matched
        # none of their keywords and the model answered from memory (2026-09-30).
        if mentions_opening(user_query):
            chosen = {t["function"]["name"] for t in agent.tools}
            agent.tools = agent.tools + [
                t for t in all_tools
                if t["function"]["name"] in ("get_opening_stats", "identify_opening")
                and t["function"]["name"] not in chosen
            ]
        # Keep the model-call validator consistent with the reduced tool set.
        agent.valid_tool_names = {t["function"]["name"] for t in agent.tools}
    if spoken_quick and getattr(agent, "tools", None):
        from src.tool_selector import SPOKEN_LOOKUP_TOOLS

        agent.tools = [t for t in agent.tools if t["function"]["name"] not in SPOKEN_LOOKUP_TOOLS]
        agent.valid_tool_names = {t["function"]["name"] for t in agent.tools}

    return agent


def _do_record_usage(
    user_id: str,
    session_id: str,
    model: str,
    prompt_tokens: int,
    completion_tokens: int,
    surface: str,
    turn_id: Optional[str] = None,
    cached_tokens: int = 0,
) -> None:
    """Persist one turn's token usage. Swallows and logs any failure.

    Kept synchronous and self-contained so it can be unit-tested directly and
    run off the request path from :func:`_record_turn_usage`.
    """
    try:
        cost_monitor.record_usage(
            user_id=user_id,
            session_id=session_id,
            model=model,
            prompt_tokens=prompt_tokens,
            completion_tokens=completion_tokens,
            surface=surface,
            turn_id=turn_id,
            cached_tokens=cached_tokens,
        )
    except Exception:
        logger.exception("token usage recording failed")


def _record_turn_usage(
    agent,
    user_id: str,
    session_id: str,
    model: str,
    surface: str = "text",
    turn_id: Optional[str] = None,
):
    """Fire-and-forget: record real token usage for a completed agent turn.

    Reads the per-turn token counters the agent accumulated across its
    iterations (a fresh agent is created per request, so these hold this turn's
    totals). Recording runs on a daemon thread so a slow/failed Supabase write
    can never slow or break the coach reply. Returns the thread (or ``None`` when
    there is nothing to record) so tests can join it; callers ignore it.
    """
    try:
        prompt_tokens = int(getattr(agent, "session_prompt_tokens", 0) or 0)
        completion_tokens = int(getattr(agent, "session_completion_tokens", 0) or 0)
        # Prompt tokens served from the provider cache (Anthropic cache reads);
        # the only evidence that prompt caching actually works.
        cached_tokens = int(getattr(agent, "session_cache_read_tokens", 0) or 0)
    except Exception:
        return None

    if prompt_tokens <= 0 and completion_tokens <= 0:
        return None

    thread = threading.Thread(
        target=_do_record_usage,
        args=(user_id, session_id, model, prompt_tokens, completion_tokens, surface,
              turn_id, cached_tokens),
        daemon=True,
    )
    thread.start()
    return thread


def _reasoning_config(model: str) -> Optional[dict]:
    """The reasoning setting sent with *model*, or None to leave the framework's own.

    The framework only forwards it for reasoning-capable families and drops it
    elsewhere. Claude answers without extended thinking: with nothing sent the
    framework switches thinking ON at medium effort, and the whole point of a
    Claude tier is an answer in ~2 s (bench 2026-09-27: Haiku 4.5 without
    thinking started answering at 3.6 s p50, DeepSeek with low reasoning 12.5 s).
    """
    forced = _gemini_reasoning(model)
    if forced:  # the model refuses a request with thinking off (Gemini 3, COACH_REASONING_MANDATORY)
        return forced
    effort = config.COACH_REASONING_EFFORT
    if (model or "").startswith("anthropic/") or (effort and effort.lower() in ("none", "off")):
        return {"enabled": False}
    return {"effort": effort} if effort else None


def _gemini_reasoning(model: str) -> Optional[dict]:
    """The thinking level for a Gemini 3 model, or None for any other model.

    Gemini 3 rejects ``enabled: false``, so "none"/"off" becomes "minimal".
    """
    from src.llm_transport import reasoning_for

    return reasoning_for(model)


def _arm_gemini_reasoning(agent) -> None:
    """Send Gemini 3 its thinking level on every call of *agent*.

    The framework forwards reasoning only to "google/gemini-2*" models, so a
    Gemini 3 turn — the deep tier, or any tier after a failover — thought at
    the provider's default. The model is read per call: a failover switches
    ``agent.model`` mid-turn.
    """
    build = getattr(agent, "_build_api_kwargs", None)
    if build is None:
        return

    def _build_api_kwargs(api_messages):
        kwargs = build(api_messages)
        reasoning = _gemini_reasoning(getattr(agent, "model", ""))
        if reasoning and isinstance(kwargs, dict) and "messages" in kwargs:
            kwargs["extra_body"] = {**(kwargs.get("extra_body") or {}), "reasoning": reasoning}
        return kwargs

    agent._build_api_kwargs = _build_api_kwargs


OLD_BOARD_NOTE = (
    "## The board changed during this answer\n"
    "What the turn said about the board as it was before (its state, engine line, facts, the student's move "
    "on it) was removed: "
    "the position now on the board is the one in the tool result — read it from there."
)


def _forget_old_board(agent, moved: dict, old_blocks: list) -> None:
    """From the model call after a tool puts a different position up, the turn's blocks about the old
    board are left out of the request (src/board_truth.py tells the model the same in the result).

    On the stand (2026-10-09) the coach put a mate puzzle up over the student's position and then
    explained it with the old position's engine line — «конь f6 бьёт пешку d5» — in 4 of 8 answers.
    Only the request is changed: the session keeps the message as it was.
    """
    build = getattr(agent, "_build_api_kwargs", None)
    if build is None:
        return

    def _build_api_kwargs(api_messages):
        if moved.get("fen") and old_blocks:
            for msg in api_messages:
                if isinstance(msg, dict) and msg.get("role") == "user" and isinstance(msg.get("content"), str):
                    msg["content"] = forget_old_board_text(msg["content"], old_blocks)
        return build(api_messages)

    agent._build_api_kwargs = _build_api_kwargs


# The turn context's blocks about the position on the board: its state and analysis, and the database game it shows
# (its facts and the shown ply, src/game_story.py — 06.11: they stayed after get_game_pgn put another game up).
BOARD_BLOCK_HEADERS = ("## Current Board State", "## The database game on the board", "## The game on the board")


def turn_board_blocks_of(turn_context: Optional[str]) -> list:
    """The blocks of *turn_context* under BOARD_BLOCK_HEADERS — what _forget_old_board leaves out once a tool puts a
    different position up."""
    heads = "|".join(re.escape(h) for h in BOARD_BLOCK_HEADERS)
    return re.findall(rf"(?:{heads})\n.*?(?=\n\n## |\Z)", turn_context or "", re.S)


def forget_old_board_text(text: str, old_blocks: list) -> str:
    """*text* with every block about the old board replaced by OLD_BOARD_NOTE (once)."""
    noted = False
    for block in old_blocks:
        if block and block in text:
            text = text.replace(block, "" if noted else OLD_BOARD_NOTE)
            noted = True
    return text


AFTER_GAME_WINDOW_S = 15 * 60


def _after_the_game(session, active_board, last) -> bool:
    """The student is still «after» the last game: it is on the board, or it ended a moment ago and the board shows no
    other material (stand run 28.10: after «Сдаюсь» the page opened a fresh coach board, so «давай ещё раз, я белыми»
    started nothing and the coach invented a game)."""
    if last is None or active_board is None:
        return False
    if active_board.id == last.id:
        return True
    if getattr(active_board, "kind", None) not in ("study", None) or (last.game_state or {}).get("status") == "playing":
        return False
    ended = float((last.game_state or {}).get("finished_at") or getattr(last, "updated_at", 0) or 0)
    return time.time() - ended < AFTER_GAME_WINDOW_S


def _game_prestep(session, active_board, message: str, spoken: bool = False, view_ply: Optional[int] = None,
                  view_line: Optional[list] = None, written_fen: Optional[str] = None) -> Optional[dict]:
    """A game asked for, or the student's move written on its own in the game on the board
    (src/game_intent.py): started / played here, before the model answers — left to the model, it
    sometimes played by talking (stand, 2026-10-12). {"view", "block"} or None."""
    from src import game_mode
    from src.game_intent import bare_move, game_command, game_request, move_attempt
    from src.tools.game_play import _strength, game_command_step, live_game_board

    live = live_game_board(session)
    command = game_command(message)
    if live is None and command:
        # After the game: «давай ещё раз» starts the same game again (the panel's «New game»); «верни ход», «ты
        # ошибся», «покажи позицию после…», «продолжим отсюда» act on the finished game on the board — a mis-made
        # last move that ended it can be undone and the game reopens (audit 26.10).
        from src.tools.game_play import POST_GAME_COMMANDS, last_game_board

        last = last_game_board(session)
        on_board = _after_the_game(session, active_board, last)
        named = bool(re.search(r"парти|игр|реванш|сыгра|game|rematch", message, re.IGNORECASE))
        if last is not None and command == "restart" and (on_board or named):
            return game_command_step(session, last, "restart", message)
        if last is not None and on_board and command in POST_GAME_COMMANDS:
            return game_command_step(session, last, command, message, view_ply=view_ply)
    if live is None:
        req = game_request(message)
        if not req:
            # A move written with no game on, right after one (stand run 28.10: «d4» after a resignation — the coach
            # answered «соперник ответил 3...exd4» for a game that did not exist): said so, nothing is played.
            from src.tools.game_play import last_game_board

            last = last_game_board(session)
            if last is not None and last.game_state and _after_the_game(session, active_board, last):
                final = game_mode.replay(last.game_state)
                if bare_move(message, final) or move_attempt(message):
                    state = last.game_state
                    return {"view": None, "block": (
                        "## No game is on — nothing was played\n"
                        f"The last game is over ({state.get('result') or 'finished'}"
                        + (f", {state.get('termination')}" if state.get("termination") else "")
                        + f"; record: {game_mode._moves_text(state.get('moves') or [], base=game_mode.ply_base(state)) or 'no moves'}). The student wrote "
                        f"«{message.strip()}» as a move, but there is no game to play it in: the board did not change and "
                        "the engine made no move. Say so plainly and offer a new game («давай ещё раз»); never answer "
                        "with a move of yours or as if a game went on."
                    )}
            return None
        start = None
        if written_fen:
            # The message itself carries the position (src/message_position.py, 07.12): the game is asked for from it,
            # with or without «с этой позиции» — the server had started from the board it held, the initial one, while
            # the coach described the written endgame as the game on.
            start = written_fen
        elif req.get("from_here"):
            # «давай сыграем с этой позиции»: the position the student is looking at (tester 04.12 — a pasted endgame,
            # the game began from the initial position and the coach said so only when asked).
            start = (getattr(active_board, "fen", None) if active_board is not None else None) or session.board_state
        try:
            _, view = game_mode.start_game(session, req["color"], _strength(req["elo"]), "quiet", start_fen=start)
        except game_mode.GameError as exc:
            return {"view": None, "block": (
                "## No game was started — the position on the board cannot be played\n"
                f"The student asked to play from the position on the board ({start}): {exc} The board did not change "
                "and no game is on. Say so plainly in a sentence or two and offer a game from the initial position "
                "instead; never call start_game and never start a game from another position."
            )}
        engine = (view.get("engine") or {}).get("san")
        where = (f"from the position that was on the board ({view.get('start_fen')}), NOT from the initial position — "
                 "say that the game goes on from this position" if view.get("start_fen") else "from the initial position")
        block = (
            "## The game has started on the board (the system started it)\n"
            f"The student asked to play: the game is on, {where}. The student plays {view['student_color']}, the engine "
            f"about {view['engine_elo']} Elo. " + (f"The engine opened with {game_mode.told_ply(view, 1) or engine}: say this "
                                                   "move in words, naming exactly that piece and square, then that it is "
                                                   "their move. " if engine else "The student moves first. ")
            + "Tell them it is on and whose move it is. Never play or invent a move of yours: every move of the "
            "student goes through make_game_move, and the engine makes yours. " + game_mode.NO_MOVE_TIP
        )
        return {"view": view, "block": block}
    if live.id != active_board.id or not live.game_state:
        return None
    asked = game_request(message)
    if asked and asked.get("from_here"):
        # «давай сыграем с этой позиции» while a game is on: the position on the board is the game's — «продолжим
        # отсюда» from an earlier position the student looks at, else the game simply goes on (it is never restarted
        # from the initial position for these words).
        if command:
            return game_command_step(session, live, command, message, view_ply=view_ply, view_line=view_line)
        return {"view": None, "block": (
            "## The game is already on from this position\n"
            "The student asked to play from the position on the board, and that is the game against you already in "
            "progress: nothing changed. Say so in one sentence and ask for their move (or wait for yours, if it is "
            "the engine's turn — then the [Game] note has it)."
        )}
    if asked:
        # A new game asked for while one is on: resigned and restarted with the named colour and strength.
        return game_command_step(session, live, "restart", message)
    if command:
        return game_command_step(session, live, command, message, view_ply=view_ply, view_line=view_line)
    board = game_mode.replay(live.game_state)
    browsing_ply = view_ply is not None and int(view_ply) < len(live.game_state.get("moves") or [])
    if view_line or browsing_ply:
        # The board shows another position (a side line, or an earlier ply): a move named now is read on THAT board
        # and never played in the live game (audit 26.10: it was parsed on the live board first and played).
        shown = (game_mode._replay([str(m) for m in view_line], live.game_state.get("start_fen")) if view_line
                 else game_mode.position_at(live.game_state, int(view_ply)))
        if bare_move(message, shown) or bare_move(message, board) or move_attempt(message):
            if view_line:
                return {"view": None, "block": (
                    "## A move named while the student looks at a SIDE LINE of the game — nothing was played\n"
                    "The board shows a line that was taken back, not the game's position. Ask in one sentence whether they want "
                    "to go back to the game («вернись к партии») — moves are played from the game's live position only."
                )}
            return {"view": None, "block": (
                "## A move named while the student looks at an EARLIER position — nothing was played\n"
                f"The board shows the position after ply {int(view_ply)}; the game stands further on. Ask in one sentence "
                "whether they want to continue the game from the shown position («продолжим отсюда» — the later moves "
                "are then undone) or go back to the game's current position. Never play the move yourself."
            )}
        return None
    if not game_mode._student_to_move(live.game_state, board):
        return None
    san = bare_move(message, board)
    if not san:
        from src.move_matcher import named_moves

        asked = [m["san"] for m in named_moves(message, board)] or [
            m for m in (_parse_move_token(t, board) for t in re.findall(r"[^\s,.;:!?]+", message)) if m]
        if not asked and move_attempt(message):
            # «Кe5» from the start: the model said «путь к нему закрыт» about a knight that cannot get there.
            legal = sorted(board.san(m) for m in board.legal_moves)
            return {"view": None, "block": (
                "## Not a legal move — nothing was played\n"
                f"The student wrote «{message.strip()}», which is not a legal move in the game's position "
                f"({board.fen()}). Say so plainly, with the true reason read from the position (which piece could "
                f"go there, if any), and ask for another move. Legal moves: {', '.join(legal[:40])}."
            )}
        if not asked:
            return None
        # «А если Кf3?» in the game: the model played it, or answered with a move of its own (stand, 2026-10-12).
        return {"view": None, "block": (
            "## A question about a move in the game — not a move\n"
            f"The student asks about {', '.join(dict.fromkeys(asked))}: the board did not change and nothing was "
            "played. Answer the question as their coach in the game — what the move would do, a hint, not the best "
            "move. Do not call make_game_move and never answer with a move of yours: they play it by writing it."
        )}
    view = game_mode.play_move(session, live, san)
    student = view.get("student") or {}
    engine = (view.get("engine") or {}).get("san")
    # numbered and in words: a bare «e4» came back as «4.e4» for 3.e4 and «dxc6 берёт пешку» for the knight (28.10)
    n = len(view.get("moves") or [])
    student_told = game_mode.told_ply(view, n - 1 if engine else n) or student.get("san")
    engine_told = game_mode.told_ply(view, n) if engine else None
    facts = f"{student_told}, verdict {student.get('verdict')}" + (
        f"; the engine answered {engine_told or engine} — name exactly that piece, and if you give a move number, "
        "this one" if engine else "")
    if student.get("verdict") in ("mistake", "blunder") and student.get("best"):
        facts += f" (a better move was {student['best']})"
    end = (f" The game is over: {view.get('result')} ({view.get('termination')})." if view.get("status") != "playing"
           else "")
    if spoken:
        # The voice pipeline has already read the moves out («е четыре. Отвечаю е пять.», 25.10): the model
        # goes straight to the comment, or the student hears both moves twice.
        said = f"{student.get('san')}" + (f", and your reply {engine}" if engine else "")
        block = (
            "## The student's move was played and ALREADY SAID ALOUD (the system did both)\n"
            f"{facts}.{end} The student has just heard «{said}» from the system — do NOT repeat the moves. Start with "
            "the comment itself: one or two short sentences as their coach in the game — a hint, never the best move "
            "unless they ask. Do not call make_game_move for this move: it is played."
        )
        return {"view": view, "block": block}
    block = (
        "## The student's move was played on the board (the system played it)\n"
        f"{facts}.{end} Tell them the engine's reply in a sentence and comment as their coach in the game — a "
        "hint, never the best move unless they ask. Do not call make_game_move for this move: it is played."
    )
    return {"view": view, "block": block}


def _puzzle_prestep(session, active_board, message: str, user_id: Optional[str], locale: Optional[str]) -> Optional[dict]:
    """A puzzle asked for in words — «дай задачу на связку», «ещё задачу», «дай три задачи», «дальше» after
    them — put on the board here, before the model answers (src/tools/puzzles._handle_get_puzzle does the
    choosing: the site's sets, no repeats, the queue). Production 21.10: «Ещё задачу» left to the model got
    a hint at the old task and no get_puzzle call at all. {"result", "block", "summary", "actions"} or None.

    In a warm-up (src/warmup.py, 18.11) the result carries the puzzle's place in the set, and after the last puzzle
    it is the warm-up's ending with no puzzle at all: the turn then writes the server's own first line of the answer
    (``warmup.lead_line`` — «Задача 2 из 5.», «Разминка окончена: решено 4 из 5.») and the model goes on from it."""
    from src.intent import read_intent
    from src.tools.game_play import live_game_board

    if live_game_board(session) is not None:
        return None
    intent = read_intent(message, fen=getattr(active_board, "fen", None), pgn=getattr(active_board, "pgn", None),
                         puzzle_on_board=getattr(active_board, "kind", None) == "puzzle",
                         puzzle_queue=session.next_puzzle_due)
    if intent.get("kind") != "puzzle":
        return None
    from src.tools.puzzles import _handle_get_puzzle

    args = {"theme": intent.get("theme")} if intent.get("theme") else {}
    if re.search(r"(?<![\w-])(?:любую|случайную|any|random)(?![\w-])", message, re.IGNORECASE):
        args["any"] = True
    if locale:
        # The lesson/course names and hints in the student's interface language (seam audit 28.10: dropped here).
        args["locale"] = locale
    # caller "turn": the system's own call for the student's words — the model's get_puzzle call for the same words
    # later in the turn gets the same answer (src/warmup.same_request).
    raw = _handle_get_puzzle(args, session_id=session.id, user_id=user_id, student_message=message, caller="turn")
    try:
        result = json.loads(raw)
    except ValueError:
        return None
    puzzles = result.get("puzzles") or []
    actions = result.get("board_actions") or []
    if result.get("warmup_over") and not result.get("error"):
        # The next puzzle asked for after the last one of the warm-up: its ending, and no puzzle goes on the board —
        # only the board's own position again, which ends the puzzle mode on the page (src/warmup._close_actions).
        closing = [a for a in actions if isinstance(a, dict) and a.get("type") == "set_fen"]
        if closing:
            session.apply_board_actions(closing, board_id=active_board.id)
        return {"result": result, "summary": None, "actions": closing, "block": (
            "## The warm-up is OVER — the system ended it and put NO new puzzle on the board\n"
            f"{result.get('note', '')}\n"
            "The system has ALREADY written the first line of your answer for the student — that the warm-up is over"
            + (", with the count of solved puzzles" if result.get("solved") is not None else "")
            + ". Do not write that line again and give no other number: go on from it with a word about how it went "
              "and the offer."
        )}
    if not puzzles or not actions or result.get("error"):
        return None
    session.apply_board_actions(actions, board_id=active_board.id)
    first = puzzles[0]
    queued = len(puzzles) - 1 if not result.get("from_queue") else int(result.get("left_in_queue") or 0)
    place = result.get("place") if isinstance(result.get("place"), dict) else None
    block = (
        "## The puzzle the student asked for is ALREADY on the board (the system put it there)\n"
        f"{result.get('how_to_show', '')}\n"
        f"Puzzle id {first.get('puzzle_id')}, {first.get('side_to_move') or 'White'} to move; solution (private, never read "
        f"it out unless the student gives up): {' '.join(str(m) for m in first.get('solution') or [])}. "
        + (f"{queued} more {'is' if queued == 1 else 'are'} lined up: when the student solves this one or gives up, tell them "
           "to say «дальше» and the system puts the next one up. " if queued else "")
        + (f"The system has ALREADY written the first line of your answer for the student — the place of this puzzle "
           f"in the warm-up, «{place.get('n')} of {place.get('of')}» in their language. Do not write the place again "
           "and never number the puzzles yourself: go on from that line. " if place else "")
        + "Do not call get_puzzle or board_control for this request."
    )
    summary = None
    try:
        summary = build_summary("get_puzzle", args, result)
    except Exception:  # noqa: BLE001
        summary = None
    return {"result": result, "block": block, "summary": summary, "actions": actions}


# For how many of the student's messages a link Chess.com did not give waits for a player's name.
LINK_TURNS = 3


def _link_prestep(session, active_board, message: str) -> Optional[dict]:
    """A Chess.com game by its link — done here, before the model answers (src/tools/game_url.py, 30.11).

    Chess.com does not give a game by its link to the production coach (tester 28.11, twice: «Не удалось получить
    партию с Chess.com»), and its public API reaches a game only through one of its players. So:

    * a Chess.com game link in the message — the game is fetched; when Chess.com does not give it, the session keeps
      the link and the turn's block has the coach ask for the username of one of the players;
    * the student's next words that are a username (within ``LINK_TURNS`` messages) — the game is found among that
      player's games and put on the board; a name Chess.com does not know, or a player who has no such game, is
      said so, and the link goes on waiting.

    {"block", "actions"?} or None (no link and none waiting, a live game, anything this step does not decide — the
    model's own import_game_from_url then, as before)."""
    from src.tools import game_url
    from src.tools.game_play import live_game_board

    if live_game_board(session) is not None:
        return None
    link = game_url.chesscom_link_in(message)
    username = None
    if link is None:
        pending = getattr(session, "_pending_link", None)
        if not pending or session.user_turns() - int(pending.get("turn") or 0) > LINK_TURNS:
            return None
        username = game_url.player_named(message)
        if username is None:
            return None                  # not a name on its own: an ordinary message
        link = pending["url"]
    try:
        game = game_url.fetch_game_by_url(link, username=username)
    except game_url.GameUrlError as exc:
        if exc.code == "unreachable:Chess.com" and username is None:
            game_url.remember_link(session, link)
            return {"block": ("## A Chess.com game link — Chess.com did not give the game by the link alone\n"
                              f"{game_url.ASK_PLAYER_HINT} Do not call import_game_from_url for this link now.")}
        if username and exc.code in ("player_not_found:Chess.com", "not_players_game:Chess.com"):
            game_url.remember_link(session, link)     # the link goes on waiting for the right name
            what = (f"Chess.com has no player «{username}»" if exc.code.startswith("player_not_found")
                    else f"the player «{username}» has no game with this link on Chess.com")
            return {"block": ("## The student named a Chess.com player for the game they linked — it was NOT found\n"
                              f"The system looked: {what}. Tell them so in a sentence and ask to check the spelling "
                              "or to give the other player's username; or, on the game's page on Chess.com, «Поделиться» "
                              "(Share) → «PGN» → copy and paste it here. Do not call import_game_from_url now.")}
        if username and exc.code == "unreachable:Chess.com":
            # the name is there, Chess.com's public API is not (a timeout, the network): said as it is, the link waits
            game_url.remember_link(session, link)
            return {"block": ("## The student named a Chess.com player for the game they linked — Chess.com did not answer\n"
                              "The system asked Chess.com's public service for that player's games and got no answer "
                              "just now. Tell them so in a sentence: they can write the name again in a minute, or, on "
                              "the game's page on Chess.com, «Поделиться» (Share) → «PGN» → copy and paste it here. Do "
                              "not call import_game_from_url now and do not say the player or the game does not exist.")}
        return None
    except Exception:  # noqa: BLE001 — a network failure: the model's own tool may still say what happened
        logger.warning("link pre-step failed for %s", link[:120], exc_info=True)
        return None
    session._pending_link = None
    actions = [{"type": "load_pgn", "pgn": game["pgn"]}]
    session.apply_board_actions(actions, board_id=active_board.id)
    how = f" (found among the games of «{username}» on Chess.com)" if username else ""
    return {"actions": actions, "game": game, "block": (
        f"## The game the student linked is ALREADY on the board (the system loaded it{how})\n"
        f"{game.get('white')} – {game.get('black')}, result {game.get('result')}"
        + (f", {game.get('date')}" if game.get("date") else "") + ". "
        "Do not call import_game_from_url or board_control load_pgn for it. Say in a sentence that the game is on "
        "the board, and go on with what they asked — a review of it if they asked for one, else offer one.")}


def _puzzle_block(board) -> str:
    """The puzzle on *board* — its solution and how far the student got — while the board still shows
    it or a position along its solution; "" otherwise (a board set to something else since)."""
    import chess

    pz = getattr(board, "puzzle", None) or {}
    solution = [str(m) for m in (pz.get("solution") or [])]
    if getattr(board, "kind", None) != "puzzle" or not pz.get("fen") or not solution:
        return ""
    try:
        line = chess.Board(pz["fen"])
        now = chess.Board(board.fen)
    except (ValueError, IndexError):
        return ""

    def key(b):
        return b.board_fen() + (" w" if b.turn else " b")

    sans, reached = [], None
    for i in range(len(solution) + 1):
        if reached is None and key(line) == key(now):
            reached = i
        if i == len(solution):
            break
        try:
            mv = line.parse_san(solution[i])
        except ValueError:
            try:
                mv = chess.Move.from_uci(solution[i])
                if mv not in line.legal_moves:
                    return ""
            except ValueError:
                return ""
        sans.append(line.san(mv))
        line.push(mv)
    if reached is None:
        return ""
    solver = "White" if chess.Board(pz["fen"]).turn else "Black"
    progress = ("not started — the student has not moved yet" if reached == 0
                else f"the student is {reached} half-move(s) into it; next is {sans[reached]}" if reached < len(sans)
                else "solved — the board shows the final position")
    told = ""
    try:  # what every move of the solution does on its own position: the reasons are the server's (26.11)
        from src import puzzle_facts

        lines = puzzle_facts.solution_facts(pz["fen"], solution)
        if lines:
            told = ("What each move of the solution does, on the position it is played in (the system's own facts):\n"
                    + "\n".join(f"- {line}" for line in lines) + f"\n{puzzle_facts.RULE}\n")
    except Exception:  # noqa: BLE001 — the block is told without them
        logger.debug("puzzle facts failed", exc_info=True)
    return (
        "## The puzzle on the board (private — its solution)\n"
        f"{solver} to move in {pz['fen']}; solution: {' '.join(sans)}. Progress: {progress}.\n"
        f"{told}"
        "A hint leads to THIS solution — the idea, the target or the piece first, never another move as the "
        "answer; say the whole solution only when the student asks for it or gives up. A move they propose is "
        "right only if it is the next move of this solution."
    )


def _engine_moves(game: dict) -> list:
    """The moves the engine made in a game (game_mode state or a game view): every other one."""
    from src.game_mode import engine_moves_first

    first = 0 if engine_moves_first(game) else 1
    return [m for i, m in enumerate(game.get("moves") or []) if i % 2 == first]


def _record_leads_to(moves: list, fen: Optional[str]) -> bool:
    """The game record *moves* (SAN from the start) ends in the position of *fen* — pieces, side to move."""
    try:
        board = chess.Board()
        for san in moves:
            board.push_san(san)
        target = chess.Board(fen) if fen else None
    except ValueError:
        return False
    return target is not None and board.board_fen() == target.board_fen() and board.turn == target.turn


def _parse_move_token(token: str, board) -> Optional[str]:
    """*token* as a legal SAN move of *board* (Russian notation too), else None."""
    from src.notation import russian_to_san

    for candidate in (token, russian_to_san(token)):
        try:
            return board.san(board.parse_san(candidate))
        except ValueError:
            continue
    return None


def _chat_in_session(agent, message: str, session_id: Optional[str], stream_callback=None,
                     student_message: str = "", game_step: bool = False) -> str:
    """agent.chat, with the turn's tools seeing the coach session (src/tools.turn_session): the
    framework gives them only a task id, so the turn's task id is ours."""
    import functools
    from uuid import uuid4

    from src.tools import turn_session

    task_id = f"coach-turn-{uuid4().hex}"
    run = getattr(agent, "run_conversation", None)
    if callable(run):
        agent.run_conversation = functools.partial(run, task_id=task_id)  # agent.chat calls it
    kwargs = {"stream_callback": stream_callback} if stream_callback is not None else {}
    if not session_id:
        return agent.chat(message, **kwargs)
    with turn_session(task_id, session_id, student_message, game_step):
        return agent.chat(message, **kwargs)


def _turn_fallback_model(routed_model: str) -> Optional[str]:
    """Fallback for this turn, or ``None`` when failover is switched off."""
    if not config.COACH_MODEL_FALLBACK_ENABLED:
        return None
    suffix = config.COACH_WEB_ONLINE_SUFFIX or ""
    online = bool(suffix) and (routed_model or "").endswith(suffix)
    base = routed_model[: -len(suffix)] if online else routed_model
    fallback = fallback_model_for(base)
    # A turn that went online stays online on its fallback (the question is about the present).
    return f"{fallback}{suffix}" if fallback and online and not fallback.endswith(suffix) else fallback


def _hedge_state(agent) -> dict:
    """The race record of the turn (src/llm_transport.py), {} when there is none."""
    hedge = getattr(agent, "_coach_hedge", None)
    return dict(hedge) if isinstance(hedge, dict) else {}


def _reply_model(reply) -> Optional[str]:
    """The model that wrote a reaction (the backup when it won the race)."""
    model = getattr(reply, "model", None)
    return model if isinstance(model, str) and model else None


def _served_model(agent, routed_model: str) -> str:
    """The model that actually produced the turn (differs after a failover, or
    when the backup won the race against a stalled provider)."""
    hedge = _hedge_state(agent)
    if hedge.get("winner") == "backup" and isinstance(hedge.get("model"), str):
        return hedge["model"]
    served = getattr(agent, "model", None)
    if isinstance(served, str) and served:
        return served
    return routed_model


# Engine lines for text turns run here, not on the default executor that also
# carries the agent and the reaction; engine_note itself caps parallel engines.
# 8 threads (plan 31.10 P7a): the Stockfish processes are the engine pool's now (src/engine_pool.py), so a thread
# waiting here for a process costs nothing, and the pool is the CPU limit.
class _ContextExecutor(ThreadPoolExecutor):
    """A thread pool whose tasks run in a copy of the submitter's context (contextvars), as asyncio.to_thread's do:
    a caller's turn_facts.suspended() — the lesson tutor's, whose facts stay as main's — and its answer-check shadow
    sink reach the engine work it submits."""

    def submit(self, fn, /, *args, **kwargs):
        import contextvars

        ctx = contextvars.copy_context()
        return super().submit(ctx.run, fn, *args, **kwargs)


_engine_pool = _ContextExecutor(max_workers=8, thread_name_prefix="engine-note")

# Every board save starts the analysis of its new position in the background (src/engine_precompute.py, plan 31.10
# P7b; COACH_PRECOMPUTE=0 or STOCKFISH_POOL=0 switches it off at call time).
from src import engine_pool, engine_precompute  # noqa: E402

engine_precompute.install()


def _after_engine_line(future, session_id: str, board_id: str, fen: str) -> None:
    """The turn's engine line is ready: the positions after its top moves are analysed as the answer check will ask."""
    try:
        if future.cancelled() or future.exception() is not None:
            return
        engine_precompute.after_engine_line(session_id, board_id, fen, future.result())
    except Exception:  # noqa: BLE001 — background work never touches the turn
        logger.debug("precompute after the engine line failed", exc_info=True)


def _after_ideas(future, session_id: str, board_id: str) -> None:
    """The student's idea moves were looked at: the positions after them get the forced-reply confirm in advance."""
    try:
        if future.cancelled() or future.exception() is not None:
            return
        engine_precompute.after_ideas(session_id, board_id, list((future.result() or {}).get("fens") or []))
    except Exception:  # noqa: BLE001 — background work never touches the turn
        logger.debug("precompute after the idea moves failed", exc_info=True)


def _game_final_fen(pgn: str) -> Optional[str]:
    """The final position of a game's PGN, or None."""
    try:
        import io as _io

        import chess.pgn as _pgn

        game = _pgn.read_game(_io.StringIO(pgn or ""))
        if game is None:
            return None
        board = game.end().board()
        return None if board.is_game_over() or not board.move_stack else board.fen()
    except Exception:  # noqa: BLE001
        return None


def _review_final_block(note: dict) -> str:
    """The engine line of a reviewed game's final position (plan 31.10 P7b): the model needed an analyze_position
    round of its own for it (prod 29.10, `game-load`: a whole extra model call)."""
    return ("## Engine analysis of the game's final position\n"
            f"{note['note']}\n"
            "Stockfish already analysed the position the game ended in, as analyze_position would: do not call "
            "analyze_position for it. Evaluations are from White's side.")


def _engine_priority(level: int):
    """fn → fn(*args) with its Stockfish searches at *level* in the engine pool's queue (src/engine_pool.py):
    0 a sentence the answer check holds, 1 an engine line, 2 a tool call, 3 work done in advance."""
    from src import engine_pool

    return lambda fn, *args, **kwargs: engine_pool.at_priority(level, fn, *args, **kwargs)


def _held_check(ctx, sentence: Optional[str]):
    """fn → fn(*args) for a sentence the answer check holds: its searches at the front of the engine pool's queue
    (PRIORITY_CHECK — every engine check of a held sentence, not only the line verdict), and the shadow records its
    detectors make on the worker thread go to the turn's check (src/answer_check.shadow_into), so they reach the
    detector_shadow event like the sync detectors' (review-wiring 01.11)."""
    from src import engine_pool
    from src.answer_check import shadow_into

    def run(fn, *args, **kwargs):
        with shadow_into(ctx, sentence), engine_pool.priority(engine_pool.PRIORITY_CHECK):
            return fn(*args, **kwargs)

    return run


_POSITION_ACTIONS = frozenset({"set_fen", "set_puzzle", "load_pgn", "clear_board"})
# The board lock rule (_board_lock_level & co.) lives in src/board_lock.py: the voice tool calls use it too.
from src.question_position import endgame_block, hidden_note_block  # noqa: E402
from src.board_lock import (  # noqa: E402,F401 — the names tests and callers use
    _ABOUT_POSITION, _ABOUT_THIS_BOARD, _DEFAULT_BOARDS, _WANTS_NEW_BOARD, _WANTS_NEW_PUZZLE,
    _board_lock_for_turn, _board_lock_level, wants_new_puzzle,
)


def _idea_verdict(hypo: Optional[dict]) -> Optional[dict]:
    """{'kind': 'stalemate'|'trapped'|'blunder', 'headline'} for the student's idea when it
    loses the game's point outright, else None."""
    for item in (hypo or {}).get("items", []):
        head = item.get("headline")
        if not head:
            continue
        if item.get("draw") and "stalemate" in head:
            return {"kind": "stalemate", "headline": head}
        if "TRAPPED" in head:
            return {"kind": "trapped", "headline": head}
        loss = item.get("loss")
        if loss is not None and loss >= 1.5:
            return {"kind": "blunder", "headline": head}
    return None


def _spoken_language(text: Optional[str]) -> Optional[str]:
    """'ru' or 'kk' when the student's words are clearly Cyrillic, 'en' when clearly English, else None.

    Speech recognition sometimes writes spoken Kazakh as Uzbek in Latin letters
    (voice bench, 2026-10-06): Latin text that is not plain English decides nothing."""
    t = text or ""
    cyr = len(re.findall(r"[а-яёәғқңөұүһі]", t, re.IGNORECASE))
    lat = len(re.findall(r"[a-z]", re.sub(r"(?<![a-z])[a-h][1-8](?![0-9])", " ", t, flags=re.IGNORECASE), re.IGNORECASE))
    if cyr >= 6 and cyr > 2 * lat:
        return "kk" if re.search(r"[әғқңөұүһі]", t, re.IGNORECASE) else "ru"
    english = len(re.findall(r"(?<![a-z])(?:the|is|can|i|my|what|how|it|to|a|now|here|this|move|should|castle|play)(?![a-z])", t, re.IGNORECASE))
    if lat >= 6 and cyr == 0 and english >= 2:
        return "en"
    return None


def _parse_white_eval(text) -> Optional[float]:
    """'+0.35' → 0.35; 'mate in 3 for Black' → -100; None when there is no line."""
    if not text:
        return None
    t = str(text).strip()
    if t.startswith("mate"):
        return 100.0 if t.endswith("White") else -100.0
    try:
        return float(t)
    except ValueError:
        return None


def _shown_game(session, board_id: Optional[str]) -> tuple:
    """(pgn, ply) of the game the board *board_id* shows at the session's position, or (None, None) — what the arrows
    of the turn are judged against (src/board_markup.prune_board_actions)."""
    try:
        board = session.get_board(board_id) or session.active_board()
        if board is not None and board.pgn and board.fen == session.board_state:
            return board.pgn, board.ply
    except Exception:  # noqa: BLE001
        pass
    return None, None


def _puzzle_secret(session, board_id: Optional[str] = None) -> list:
    """The solution moves of the unsolved puzzle on the session's board *board_id* (the active one by default) that
    no mark may draw now — src/solution_guard.py, 17.11. Read from the session at every call: a tool may have put
    another puzzle up, or the solution may have been shown, since the turn began."""
    try:
        from src.solution_guard import secret_moves

        from src.solution_guard import guarded

        board = (session.get_board(board_id) if board_id else None) or session.active_board()
        return secret_moves(guarded(session, board)) if board is not None else []
    except Exception:  # noqa: BLE001 — bookkeeping never breaks a turn
        return []


def _hint_safe(actions: list, session, board_id: Optional[str] = None) -> list:
    """*actions* without the arrows and highlights that draw the solution of the puzzle the student is still solving
    (src/solution_guard.withhold_solution): the last stop of every board action of a chat turn, whatever wrote it —
    an inline mark, board_control, any other tool."""
    try:
        from src.solution_guard import withhold_solution

        from src.solution_guard import guarded

        board = (session.get_board(board_id) if board_id else None) or session.active_board()
        kept, withheld = withhold_solution(actions, guarded(session, board))
    except Exception:  # noqa: BLE001 — bookkeeping never breaks a turn
        logger.debug("solution guard failed", exc_info=True)
        return actions
    if withheld:
        logger.info("solution guard: withheld from the board (the puzzle is unsolved): %s", ", ".join(withheld))
    return kept


_MARKS = ("draw_arrows", "highlight_squares")
_SETS_POSITION = ("set_fen", "load_pgn", "set_puzzle", "clear_board", "game")


def _no_marks_of_a_hidden_position(actions: list, state: dict) -> list:
    """*actions* without arrows and highlights while the turn is about a position the student does not see (the hidden
    board: a position written in the message while their own stays, an opening's or an endgame's typical position —
    ``state["hidden"]``). The marks are of THAT position, and the page would draw them over another one: «поставь на
    доску <FEN>» after a game drew the endgame's arrows over the finished game (stand 07.12). An action that puts a
    position on the board ends it: what is marked after it is marked on what the student sees."""
    if not state.get("hidden"):
        return actions
    kept = []
    for action in actions or []:
        kind = action.get("type") if isinstance(action, dict) else None
        if kind in _SETS_POSITION:
            state["hidden"] = False
        if state.get("hidden") and kind in _MARKS:
            state["dropped"] = int(state.get("dropped") or 0) + 1
            continue
        kept.append(action)
    return kept


LINKED_NAMES_WAIT_S = 0.7


async def _linked_names_once(session, user_id: Optional[str]) -> Optional[set]:
    """The student's linked Lichess / Chess.com usernames, read once per session (src/game_owner.linked_names): None
    when they could not be read in LINKED_NAMES_WAIT_S — nothing is decided by names then, and the next turn asks
    again."""
    from src import board_game_owner as bgo

    kept = bgo.kept_names(session)
    if kept is not None:
        return kept
    try:
        from src.game_owner import linked_names

        names = await asyncio.wait_for(asyncio.to_thread(linked_names, user_id), LINKED_NAMES_WAIT_S)
    except Exception:  # noqa: BLE001 — a late or failed read
        return None
    if names is not None:
        bgo.keep_names(session, names)
    return names


def _student_side_note(ctx) -> str:
    """Whose side «ты» is, for the rewrite: the student's colour in a game, else
    the side to move (production, 2026-10-05: the rewrite told a student playing
    Black «у тебя лишняя ладья» about White's rook). A master game the coach loaded
    is nobody's: «У тебя ферзь и конь…» about Carlsen's game (review 03.11)."""
    neutral = getattr(ctx, "neutral_game", None)
    if neutral:
        # A game whose owner the server does not know, or someone else's (src/side_claims.py, 08.12).
        return (f"The game this turn is about (White {neutral.get('White') or 'not named'}, Black "
                f"{neutral.get('Black') or 'not named'}) is "
                + ("not the student's own" if neutral.get("foreign") else "not known to be the student's own")
                + ": neither side is the student — never «ты», «твой», «у тебя», «тебе», «соперник», \"you\", "
                "\"your\" for a side of it; name the colours («белые», «чёрные») or the players.")
    if getattr(ctx, "master_game", None) and getattr(ctx, "student_color", None) is None:
        from src.answer_check_db import master_game_side_note

        return master_game_side_note(ctx)
    side = getattr(ctx, "student_color", None)
    if side is None and getattr(ctx, "current", None) is not None:
        side = ctx.current.turn
    if side is None:
        return ""
    name, other = ("White", "Black") if side else ("Black", "White")
    why = (getattr(ctx, "student_side_why", "") or "the side to move on the board") \
        if getattr(ctx, "student_color", None) is not None else "the side to move on the board"
    return (f"The student plays {name} ({why}): «ты», «твой», \"you\", \"your\" mean {name}; "
            f"{other} is the opponent.")


def _await_engine_note(future, started: float, state: dict) -> Optional[dict]:
    """The turn's engine line, waiting at most COACH_ENGINE_NOTE_WAIT_MS from *started*.

    Runs on the agent's executor thread. A late or failed analysis never blocks
    the turn: the agent starts without it and can still call the engine itself.
    """
    if future is None:
        return None
    budget = config.COACH_ENGINE_NOTE_WAIT_MS / 1000.0 - (time.monotonic() - started)
    try:
        note = future.result(timeout=max(0.0, budget))
    except FutureTimeout:
        state["timed_out"] = True
        return None
    except Exception:  # noqa: BLE001 — the engine line is best-effort
        logger.debug("engine note failed", exc_info=True)
        return None
    state["ms"] = int((time.monotonic() - started) * 1000)
    state["used"] = bool(note)
    return note


# One line per text turn with its stage timings, for `pm2 logs hermes-chess`.
# The app's own loggers print nothing below WARNING under uvicorn.run (only
# uvicorn's loggers are configured), so this one carries its own handler.
_timings_log = logging.getLogger("hermes.turn_timings")
if not _timings_log.handlers:
    _timings_handler = logging.StreamHandler()
    _timings_handler.setFormatter(logging.Formatter("%(asctime)s %(message)s"))
    _timings_log.addHandler(_timings_handler)
    _timings_log.setLevel(logging.INFO)
    _timings_log.propagate = False


# The final position's engine line of a reviewed game is read only when it is ready by the time the scan is: a
# cached line (the precompute analysed the game while it was on the board) ends within this; a search still running
# is left to the model's own analyze_position, as before 31.10.
REVIEW_NOTE_GRACE_S = 0.05


def _ready_result(future, grace_s: float):
    """*future*'s result when it is done within *grace_s*, else None (never raises, never waits longer)."""
    if future is None:
        return None
    try:
        return future.result(timeout=grace_s)
    except Exception:  # noqa: BLE001 — late or failed: left out
        return None


# The tools that scan a whole game: a turn that already carries the server's scan of it does not offer them.
REVIEW_SCAN_TOOLS = ("find_critical_moments", "review_game")


def _drop_tools(agent, names, model: str = "") -> list:
    """Take *names* out of *agent*'s tools for this turn (and out of the call validator); the names dropped. A model
    with a cached tool block (Claude via OpenRouter, see _create_agent) keeps its full set — the cache is worth more."""
    if _model_gets_prompt_cache(model or getattr(agent, "model", "") or ""):
        return []
    tools = getattr(agent, "tools", None)
    if not tools:
        return []
    drop = {t["function"]["name"] for t in tools if t.get("function", {}).get("name") in names}
    if not drop:
        return []
    agent.tools = [t for t in tools if t["function"]["name"] not in drop]
    valid = getattr(agent, "valid_tool_names", None)
    if isinstance(valid, (set, frozenset)):
        agent.valid_tool_names = set(valid) - drop
    return sorted(drop)


# «Разбери нашу партию», "review our game", «партиямызды талда»: the game the student played with the coach, by name.
_OUR_GAME = re.compile(r"(?<![\w-])(?:наш\w*\s+(?:парти|игр)\w*|our\s+game|(?:партия|ойын)\w*мыз\w*)", re.IGNORECASE)


def _our_game_board(session, active_board, message: str):
    """The finished game with the coach that a review request is about, when the page sent another board with it —
    else None. The «Разобрать» button under a finished game sends «Разбери нашу партию…» with the page's study
    board: the page names the game's board only while the game is on. The turn then had no game on its board — the
    coach answered «полную запись партии я не вижу, пришли PGN», or advised a move «сейчас» as in a game still on
    (prod and stand, 18.11). The words name the game («нашу партию»), or the game has just ended and the board the
    page sent holds no game of its own (a game the student loaded there is the one they look at — it is reviewed,
    10.11). A game in progress is never reviewed: the coach hints there."""
    from src.intent import asks_game_review
    from src.tools.game_play import last_game_board, live_game_board

    if active_board is None or not asks_game_review(message):
        return None
    last = last_game_board(session)
    state = (last.game_state or {}) if last is not None else {}
    if last is None or last.id == active_board.id or state.get("status") != "finished" or not state.get("moves"):
        return None
    if live_game_board(session) is not None:
        return None
    named = bool(_OUR_GAME.search(message or ""))
    own_game = getattr(active_board, "kind", None) != "study" or bool((getattr(active_board, "pgn", None) or "").strip())
    if named or (not own_game and _after_the_game(session, active_board, last)):
        return last
    return None


def _board_review_pgn(active_board, message: str, session=None) -> Optional[str]:
    """The game on *active_board* when *message* asks for its review (src/intent.asks_game_review), else None — never
    a game in progress (the coach hints there), never a board without a game of REVIEW_MIN_PLIES.

    A game in progress asked for its review («Главная ошибка» after «Реванш», tester 20.11) means the game that has
    just ended: the session's latest finished game is reviewed — the coach answered «пришли запись партии», with its
    own review of that game just above in the chat."""
    try:
        from src.intent import asks_game_review

        state = getattr(active_board, "game_state", None) or {}
        if getattr(active_board, "kind", None) == "game" and state and state.get("status") == "playing":
            last = _last_finished_game(session, getattr(active_board, "id", None))
            return last if last and asks_game_review(message, last) else None
        pgn = getattr(active_board, "pgn", None) or ""
        if not pgn.strip():
            return None
        return pgn if asks_game_review(message, pgn) else None
    except Exception:  # noqa: BLE001 — the model can still call find_critical_moments
        logger.debug("board review pgn failed", exc_info=True)
        return None


def _last_finished_game(session, but: Optional[str] = None) -> Optional[str]:
    """The PGN of the session's latest finished game against the coach other than the board *but*, or None."""
    boards = [b for b in (getattr(session, "boards", None) or []) if getattr(b, "id", None) != but
              and getattr(b, "kind", None) == "game" and (getattr(b, "game_state", None) or {}).get("status") == "finished"
              and (getattr(b, "pgn", None) or "").strip()]
    if not boards:
        return None
    return max(boards, key=lambda b: getattr(b, "updated_at", 0) or 0).pgn


# A game on the board is reviewed by the server's step only when its scan fits in this share of COACH_REVIEW_WAIT_MS
# (src/tools/critical_moments.scan_estimate_ms: the positions not yet in the cache, at this host's search time and the
# answers' wait for a process now). Half: a scan that does not end in the wait costs the student the whole wait and
# then the model's own step (10.11 load test: 6 s, then 7–10 s to the first word), one skipped costs only what main
# did — so the doubt goes to skipping.
REVIEW_BOARD_FIT = 0.5
# The turn's own share for checking the moments deeper (src/tools/critical_moments._verify_claim): with nothing checked
# in the background the step took the whole 5.5 s of its wait (local, 23.11) — at most this much of it now.
REVIEW_VERIFY_MS = 2500


ENGINE_REFUSED = "Stockfish is not available."  # src/tools/critical_moments.find_critical_moments: no process answered
REVIEW_RETRY_EVERY_S = 2.0
REVIEW_RETRY_LEFT_S = 10.0
REVIEW_NOT_READY_BLOCK = (
    "## The engine's review of this game is not ready\n"
    "The server's scan of the game did not finish in this turn. You may call find_critical_moments yourself. If that "
    "call fails or returns no list either, say in one sentence that the engine's review is not available right now and "
    "that asking again in a minute will give it — and from the record tell only what happened (who took what, how the "
    "game ended). Call no move of the game a mistake, a blunder, the best move or a missed chance without the "
    "engine's list: such a verdict from memory is not shown to the student."
)


def _review_scan(pgn: str, job, wait_ms: Optional[int] = None, level: Optional[int] = None):
    """The turn's review step: the scan at an answer's level, as one job — the turn cancels it if it stops waiting.
    A review the turn waits longer for (*wait_ms*: COACH_REVIEW_LONG_WAIT_MS, 08.12) gives the moments' deeper checks
    the time the model's own call of the scan gave them; a long one (``_review_plan``) runs at *level* — a tool
    call's: the other students' engine lines go ahead of it between its searches."""
    from src.tools import critical_moments as cm

    # The moments' deeper checks (23.11) end before the turn stops waiting, and take at most REVIEW_VERIFY_MS of it: the
    # biggest claim is checked first, the background usually checked them all already (the answer reads its cache).
    # With the long wait they get the tool's own budget: a moment found and not yet checked is no moment to the card
    # (critical_moments.UNCHECKED_KEEP), and the first «Review this game» of a new game was answered «the deeper check
    # is still running — ask again» with no card (stand 08.12; the second ask had it — the background's verdicts).
    deadline = time.monotonic() + (wait_ms or config.COACH_REVIEW_WAIT_MS) / 1000.0 - 0.5
    verify_ms = cm.VERIFY_BUDGET_MS if wait_ms else REVIEW_VERIFY_MS
    with engine_pool.priority(engine_pool.PRIORITY_LINE if level is None else level, job):
        while True:
            result = cm.find_critical_moments(pgn, deadline=deadline, verify_budget_ms=verify_ms)
            # The engine refused (its processes are down: src/engine_pool brings them back in rounds, 08.12): a review
            # the turn waits long for asks again, while enough of the wait is left for a scan.
            if not (wait_ms and isinstance(result, dict) and result.get("error") == ENGINE_REFUSED
                    and deadline - time.monotonic() > REVIEW_RETRY_LEFT_S and not getattr(job, "cancelled", False)):
                return result
            time.sleep(REVIEW_RETRY_EVERY_S)


# The share of COACH_REVIEW_LONG_WAIT_MS a long review's scan may take by its estimate; the rest is for the moments'
# deeper checks. A scan estimated longer is not started by the step: it would be cancelled at the end of the wait.
REVIEW_LONG_FIT = 0.8


REVIEW_LATER = "later"  # the «error» of a review step that was not started: the game is scanned in the background


def _review_later_future(seen: dict):
    """A review step already answered: not now (``_await_review`` reads it as a scan that gave no list)."""
    from concurrent.futures import Future

    future = Future()
    future.set_result({"error": REVIEW_LATER, "seen": dict(seen or {})})
    return future


def review_later_when(seen: dict) -> str:
    """When the background will have scanned the game, for the student: «about 40 seconds», «about 2 minutes». The
    estimate is the answer-time one (two processes); the background has one, and checks the moments after."""
    from src.tools import critical_moments as cm

    procs = max(1, min(2, int(getattr(config, "STOCKFISH_POOL_SIZE", 2) or 1)))
    seconds = float((seen or {}).get("estimate_ms") or 0) / 1000.0 * procs + cm.VERIFY_BUDGET_MS / 1000.0
    if seconds <= 90:
        return f"about {max(20, int(-(-seconds // 10) * 10))} seconds"
    return f"about {int(-(-seconds // 60))} minutes"


def review_later_block(seen: dict) -> str:
    when = review_later_when(seen)
    return (
        "## The engine's review of this game takes longer than one answer\n"
        f"The game is long (or the engine is busy now): scanning it takes {when}, and the server is doing it in the "
        "background right now. Tell the student, in one or two sentences, that the game is long, that the engine's "
        f"review with its «Моменты» card will be ready in {when}, and to ask for the review again then. From the "
        "record you may tell what happened (the opening, who took what, how it ended). Call no move of the game a "
        "mistake, a blunder, the best move or a missed chance: that is the engine's to say when its scan is done."
    )


def _review_plan(pgn: str) -> tuple[str, dict]:
    """How the server's step reviews *pgn* now: ("short" | "long" | "skip", what was measured).

    ``short`` — its scan fits in the turn's usual wait (``_board_review_fits``; mostly the background's cache): at an
    answer's level, COACH_REVIEW_WAIT_MS. ``long`` (08.12) — it does not fit, and the student ASKED for the review:
    the step still scans it, at a tool call's level, and the turn waits COACH_REVIEW_LONG_WAIT_MS. Left to the model
    (before), the game was scanned just the same by its find_critical_moments call, one model round later — when it
    made the call and the call worked: the first «Разбери» of a new game came with no «Моменты» card and the model's
    own «ключевые моменты» (prod 24.11, 02.12; stand 08.12 with a slowed engine: the tool answered «Stockfish is not
    available» and a review was written all the same). ``later`` — its scan would not end in the long wait either
    (REVIEW_LONG_FIT of it: the rest is the checks'): the background scans it and the student is told when to ask
    again (``review_later_block``) — the model's own call would hold the answer for as long, and past it.
    ``skip`` — COACH_REVIEW_LONG_WAIT_MS=0, or the game cannot be estimated: as before, the model and its tools,
    the scan finished in the background."""
    fits, seen = _board_review_fits(pgn)
    if fits:
        return "short", seen
    if config.COACH_REVIEW_LONG_WAIT_MS > 0 and int(seen.get("missing", -1)) >= 0:
        if float(seen.get("estimate_ms") or 0) <= config.COACH_REVIEW_LONG_WAIT_MS * REVIEW_LONG_FIT:
            return "long", seen
        return "later", seen
    return "skip", seen


def _board_review_fits(pgn: str) -> tuple[bool, dict]:
    """Whether the server's review step can scan the board's *pgn* within its wait now; (fits, what was measured).

    10.11 load test (2 vCPU): a tab's game asked about before the background had scanned it made the turn wait the full
    COACH_REVIEW_WAIT_MS and then answer without the moments — 6 s to the model instead of main's 1.6 s, and the scan
    left running at an answer's level held both processes, so the model's own tool call waited behind it (20 s).
    A board's game that does not fit goes as on main (the model and its tools), and is finished in the background."""
    try:
        from src.tools.critical_moments import scan_estimate_ms

        missing, est = scan_estimate_ms(pgn)
    except Exception:  # noqa: BLE001 — no estimate: as on main
        logger.debug("review estimate failed", exc_info=True)
        return False, {}
    seen = {"missing": missing, "estimate_ms": int(est)}
    return missing >= 0 and est <= config.COACH_REVIEW_WAIT_MS * REVIEW_BOARD_FIT, seen


def _await_review(future, started: float, state: dict, job=None, on_late=None,
                  wait_ms: Optional[int] = None) -> Optional[dict]:
    """The game's critical moments, waiting at most *wait_ms* (default COACH_REVIEW_WAIT_MS) from *started*.

    A late or failed scan leaves the review to the model's own tools. A late one gives the engine back: its *job* is
    cancelled (left running at an answer's level it held both processes for seconds — every other student's answer
    and the model's own tool call queued behind it; 10.11 load test) and *on_late* hands the game to the background,
    which keeps what was searched and finishes the rest behind the answers.
    """
    if future is None:
        return None
    budget = (wait_ms or config.COACH_REVIEW_WAIT_MS) / 1000.0 - (time.monotonic() - started)
    try:
        result = future.result(timeout=max(0.0, budget))
    except FutureTimeout:
        state["late"] = True
        if job is not None:
            engine_pool.cancel(job)
        if on_late is not None:
            try:
                on_late()
            except Exception:  # noqa: BLE001 — the background is a bonus
                logger.debug("review hand-off failed", exc_info=True)
        return None
    except Exception:  # noqa: BLE001 — the pre-step is best-effort
        logger.debug("review pre-step failed", exc_info=True)
        return None
    if not isinstance(result, dict) or "error" in result:
        state["failed"] = str((result or {}).get("error") if isinstance(result, dict) else "no result")[:120]
        return None
    state["used"] = True
    state["ms"] = int((time.monotonic() - started) * 1000)
    state["moments"] = len(result.get("critical_moments") or [])
    return result


# When the framework exhausts its retries (and any fallback) it RETURNS the
# failure as the final response text instead of raising — on the bench
# (2026-09-23) 19 Gemini turns reached the student as "API call failed after 3
# retries: HTTP 429 …". These prefixes are that text; the turn is treated as an
# error, never as an answer.
_PROVIDER_ERROR_PREFIXES = (
    "API call failed after",
    "Invalid API response after",
    "Context length exceeded",
    "Request payload too large",
)


def _looks_like_provider_error(text: Optional[str]) -> bool:
    return bool(text) and text.lstrip().startswith(_PROVIDER_ERROR_PREFIXES)


_STUDENT_ERROR_TEXT = {
    "ru": "Тренер сейчас недоступен — попробуйте ещё раз через минуту.",
    "kz": "Жаттықтырушы қазір қолжетімсіз — бір минуттан кейін қайталап көріңіз.",
    "kk": "Жаттықтырушы қазір қолжетімсіз — бір минуттан кейін қайталап көріңіз.",
    "en": "The coach is unavailable right now — please try again in a minute.",
}


def _session_language(session, locale: Optional[str]) -> tuple[str, str]:
    """The language the coach answers this session in, and why (see
    prompt_builder.conversation_language): the one the student asked for in any
    message of the session, else the one they write in, else the interface
    locale. One choice for the chat answer, the reaction and the game's move
    comments — the tester (2026-10-01) asked the coach to speak Russian and
    the comments stayed in the interface language."""
    texts = [m.content for m in reversed(session.messages) if m.role == "user"]
    return conversation_language(texts, locale, spoken_so_far(session.messages))


def _student_error_text(locale: Optional[str]) -> str:
    """What the student sees when the turn fails: never the provider's text."""
    return _STUDENT_ERROR_TEXT.get((locale or "ru").lower(), _STUDENT_ERROR_TEXT["ru"])


# Notices the framework writes into the reply stream when a provider connection
# dies (English, meant for its own chat UI); they never reach the student.
_FRAMEWORK_STREAM_NOTICES = (
    "⚠ Connection dropped mid tool-call",
    "⚠ Stream stalled mid tool-call",
)


def _is_framework_notice(text: str) -> bool:
    return any(notice in text for notice in _FRAMEWORK_STREAM_NOTICES)


# The lesson as a markdown link — [«title»](url), src/lesson_links.lesson_md: the site and the app show it as a link
# that opens the lesson; the bare address after a dash was printed as text (tester, 16.11).
_LESSON_LINK_TEXT = {
    "ru": "Урок на сайте: {link}{course}",
    "kz": "Сайттағы сабақ: {link}{course}",
    "kk": "Сайттағы сабақ: {link}{course}",
    "en": "Lesson on the site: {link}{course}",
}


def lesson_link_line(tool_results: list, answer: str, language: str) -> Optional[str]:
    """The site's lesson a topic or lesson tool found this turn, as one line —
    when the answer itself carries no lesson link.

    get_topic tells the model to end with the lesson and its address; on the
    production sweep of 07.10 it did so in 32 of 48 topics (a re-run of the
    missing 16 gave 13): the model's choice, not the tool's. The link is added
    by the server instead. None when the answer has a link or no tool found one.
    """
    if "/learn/" in (answer or ""):
        return None
    for raw in tool_results or []:
        try:
            data = json.loads(raw) if isinstance(raw, str) else raw
        except (TypeError, ValueError):
            continue
        if not isinstance(data, dict):
            continue
        ex = data.get("example") if isinstance(data.get("example"), dict) else {}
        lesson = None
        if ex.get("source") == "site_lesson" and ex.get("url"):
            lesson = ex
        elif isinstance(data.get("site_lessons"), list) and data["site_lessons"]:
            first = data["site_lessons"][0]
            lesson = first if isinstance(first, dict) and first.get("url") else None
        elif data.get("lesson_id") and data.get("url") and data.get("title"):
            course = data.get("course")
            lesson = {"title": data["title"], "url": data["url"],
                      "course": course.get("title") if isinstance(course, dict) else course}
        if not lesson or "/learn/" not in str(lesson.get("url")):
            continue
        course = f" ({lesson['course']})" if lesson.get("course") else ""
        template = _LESSON_LINK_TEXT.get(language, _LESSON_LINK_TEXT["ru"])
        return template.format(link=lesson_md(lesson.get("title") or "", lesson["url"]), course=course)
    return None


# A turn whose every sentence was left out by the answer check and whose rewrite proved nothing (fix1102 K6): an honest
# line, never an empty bubble and never a guess.
_CHECK_EMPTY_TEXT = {
    "ru": "Не хочу сказать тебе неточность, а проверить свой ответ по доске сейчас не получилось. Спроси, пожалуйста, "
          "ещё раз — можно чуть конкретнее.",
    "kz": "Саған қате айтқым келмейді, ал жауабымды тақтада қазір тексере алмадым. Сұрағыңды қайта қойшы — сәл нақтырақ.",
    "kk": "Саған қате айтқым келмейді, ал жауабымды тақтада қазір тексере алмадым. Сұрағыңды қайта қойшы — сәл нақтырақ.",
    "en": "I don't want to tell you something inaccurate, and I couldn't verify my answer on the board just now. "
          "Please ask again — a bit more specifically if you can.",
}

_STREAM_CUT_TEXT = {
    "ru": "(Связь с моделью оборвалась, ответ неполный — задайте вопрос ещё раз.)",
    "kz": "(Модельмен байланыс үзілді, жауап толық емес — сұрағыңызды қайта қойыңыз.)",
    "kk": "(Модельмен байланыс үзілді, жауап толық емес — сұрағыңызды қайта қойыңыз.)",
    "en": "(The connection to the model dropped and the answer is incomplete — please ask again.)",
}


def _watch_stream_cuts(agent) -> None:
    """Flag ``agent._coach_stream_cut`` when a reply stream dies after its first text.

    The framework then ends the turn with what was streamed so far (a retry
    would repeat the text on screen) and says nothing; the chat adds a note
    so the student knows the answer is cut, not finished.
    """
    agent._coach_stream_cut = False
    call = getattr(agent, "_interruptible_streaming_api_call", None)
    if call is None:
        return

    def _streaming_call(*args, **kwargs):
        response = call(*args, **kwargs)
        if getattr(response, "id", None) == "partial-stream-stub":
            agent._coach_stream_cut = True
        return response

    agent._interruptible_streaming_api_call = _streaming_call


def _chunk_text(text: str, size: int = 80):
    """Yield *text* in fixed-size chunks so a buffered reply can be streamed out
    as SSE ``delta`` frames — the same frame type the live-token path emits."""
    for i in range(0, len(text), size):
        yield text[i:i + size]


def _run_bestofn_pipeline(
    *,
    base_agent,
    model: str,
    system_prompt: str,
    session_id: str,
    session_real_id: str,
    user_query: str,
    augmented_message: str,
    user_id: str,
    fen: str,
):
    """Best-of-N (CL Phase 2, Slice 3): generate N buffered candidates, let the
    engine rank the correctness channel, then let the cheap-tier judge pick the
    clearest survivor. Blocking (creates agents + runs a thread pool) — call in
    an executor. Returns ``(BestOfNResult, winner_agent, winner_tool_results)``.

    Candidate 0 reuses the already-created ``base_agent`` (so the turn_start
    telemetry stays accurate and one agent is spared); candidates 1..N-1 are
    fresh agents. Each candidate's real token usage is recorded through the
    existing accounting, and the judge's usage is recorded too.
    """
    import functools

    from src import bestofn

    agents: dict = {}
    tool_results_by_idx: dict = {}

    def _generate(i: int) -> str:
        agent = base_agent if i == 0 else _create_agent(
            model=model, system_prompt=system_prompt, session_id=session_id,
            user_query=user_query,
        )
        # Buffer this candidate's tool outputs so the winner's board actions can
        # be extracted afterwards (candidates are non-streamed — no live frames).
        results: list = []
        agent.tool_complete_callback = (
            lambda _cid, _tn, _args, res: results.append(res)
        )
        text = _chat_in_session(agent, augmented_message, session_real_id)
        _record_turn_usage(agent, user_id, session_real_id, model, surface="text")
        agents[i] = agent
        tool_results_by_idx[i] = results
        return text

    def _judge_usage(prompt_tokens: int, completion_tokens: int, judge_model: str) -> None:
        _do_record_usage(
            user_id, session_real_id, judge_model,
            prompt_tokens, completion_tokens, "text",
        )

    judge_fn = functools.partial(
        bestofn.run_judge, user_text=user_query,
        model=bestofn.cheap_model(), on_usage=_judge_usage,
    )

    result = bestofn.run_bestofn(
        fen=fen,
        user_text=user_query,
        generate=_generate,
        judge_fn=judge_fn,
        n=config.COACH_BESTOFN_N,
        budget_ms=config.COACH_BESTOFN_BUDGET_MS,
    )
    winner_agent = agents.get(result.selected_idx) or base_agent
    winner_results = tool_results_by_idx.get(result.selected_idx, [])
    return result, winner_agent, winner_results


# ── Health endpoint (enhanced) ─────────────────────────────────────────


@app.get("/health")
async def health():
    """Health check endpoint with service status details."""
    import psutil

    process = psutil.Process()
    mem = process.memory_info()

    stockfish_available = shutil.which("stockfish") is not None or os.path.exists(
        os.environ.get("STOCKFISH_PATH") or "/usr/games/stockfish"
    )

    return {
        "status": "ok",
        "service": "hermes-chess-coach",
        "uptime_seconds": round(time.time() - _start_time, 2),
        "memory_mb": round(mem.rss / (1024 * 1024), 2),
        "stockfish": {
            "available": stockfish_available,
            "circuit": stockfish_circuit.status(),
            # The persistent analysis processes (src/engine_pool.py): processes alive, busy, waiting, restarts.
            "pool": _engine_pool_status(),
            # The background analysis of the boards' positions (src/engine_precompute.py): jobs, steps, the queue now.
            "precompute": _precompute_status(),
        },
        "supabase": {
            "configured": bool(os.environ.get("SUPABASE_URL")),
            "circuit": supabase_circuit.status(),
        },
        # The ECO book's indexes the text gate reads (src/answer_check_facts.py, src/openings_book.py) are built: until
        # then the first turns after a restart do not judge «здесь белые пошли …» (plan 31.10 [J]; built in _warm_up).
        "book_index_ready": _book_index_ready(),
    }


def _engine_pool_status() -> dict:
    try:
        from src import engine_pool

        return engine_pool.status()
    except Exception:  # noqa: BLE001 — the health check never fails on it
        return {"on": None}


def _precompute_status() -> dict:
    try:
        return engine_precompute.status()
    except Exception:  # noqa: BLE001 — the health check never fails on it
        return {"on": None}


def _book_index_ready() -> bool:
    try:
        from src.answer_check_facts import book_index_ready
        from src.openings_book import position_index_ready

        return bool(book_index_ready() and position_index_ready())
    except Exception:  # noqa: BLE001 — the health check never fails on it
        return False


@app.post("/v1/chat/completions")
async def chat_completions(body: ChatCompletionRequest, request: Request):
    """OpenAI-compatible chat completions endpoint."""
    _verify_api_key(request)

    # Session management
    session_id = (
        body.session_id
        or request.headers.get("x-hermes-session-id")
        or str(uuid.uuid4())
    )
    user_id = request.headers.get("x-clerk-user-id", "anonymous")

    # Get or create session — never over another user's session (the store is
    # keyed by id alone, so create() would overwrite it).
    session = await asyncio.to_thread(session_store.get, session_id, user_id)
    if session is None:
        if await asyncio.to_thread(session_store.get, session_id) is not None:
            raise HTTPException(status_code=404, detail="Session not found")
        session = await asyncio.to_thread(session_store.create, user_id=user_id, session_id=session_id)

    # Build the user message from the last message in the conversation
    user_message = body.messages[-1].content if body.messages else ""
    if not user_message:
        raise HTTPException(status_code=400, detail="No message content provided")

    # Hygiene: normalize inbound free-text (no-op unless COACH_NORMALIZE_INPUT)
    user_message = _clean_user_text(user_message)

    # Record user message in session
    session.add_message("user", user_message)

    # Load user profile for personalization
    profile = await asyncio.to_thread(_get_voice_profile, user_id)

    # Build personalized system prompt
    system_prompt = await asyncio.to_thread(build_system_prompt, 
        soul_content=_soul_content,
        user_profile=profile,
        board_fen=session.board_state,
    )

    # Route model based on query complexity
    model = _resolve_model(body.model, user_message)
    # «Кто сейчас чемпион мира?»: the model goes online for this turn (OpenRouter's web plugin), beside the
    # Wikipedia block of src/current_facts.py (Asan's choice, 20.10).
    try:
        from src.current_facts import web_model

        model = web_model(model, user_message)
    except Exception:  # noqa: BLE001
        pass

    # Capture the raw current message before history is prepended — tool
    # subsetting scores keyword relevance and prepended history would dilute it.
    raw_user_query = user_message

    # If there's conversation history, prepend it as context
    if len(body.messages) > 1:
        history = "\n".join(
            f"[{m.role}]: {m.content}" for m in body.messages[:-1]
        )
        user_message = f"Previous conversation:\n{history}\n\nCurrent message:\n{user_message}"

    agent = await asyncio.to_thread(_create_agent, 
        model=model, system_prompt=system_prompt, session_id=session_id,
        user_query=raw_user_query, fallback_model=_turn_fallback_model(model),
    )

    # Run the agent in a thread to avoid blocking the event loop
    loop = asyncio.get_event_loop()
    try:
        response_text = await loop.run_in_executor(None, agent.chat, user_message)
    except Exception as exc:
        diag.record(
            "agent_error",
            request_id=getattr(request.state, "request_id", None),
            message="agent.chat raised on /v1/chat/completions",
            exc=exc,
            model=model,
        )
        raise HTTPException(status_code=502, detail=f"Agent error: {exc}")

    if not response_text:
        diag.record(
            "empty_response",
            request_id=getattr(request.state, "request_id", None),
            level="warning",
            message="agent returned empty text; served fallback",
            model=model,
            path="/v1/chat/completions",
        )
        response_text = "I wasn't able to generate a response. Please try again."

    # Record real token usage for this turn (fire-and-forget; never blocks/raises)
    _record_turn_usage(agent, user_id, session_id, model, surface="text")

    # Record assistant response in session
    session.add_message("assistant", response_text)

    # Wrap response with board actions envelope
    envelope = wrap_response(response_text)

    response = ChatCompletionResponse(
        id=f"chatcmpl-{uuid.uuid4().hex[:12]}",
        created=int(time.time()),
        model=model,
        choices=[
            ChatCompletionChoice(
                message=Message(role="assistant", content=envelope["message"])
            )
        ],
        board_actions=envelope.get("board_actions", []),
    )
    return response


# ── /api/coach/* routes ────────────────────────────────────────────────


# A FEN from the site with castling/en-passant flags its position allows (src/fen_repair.py):
# 16 of the 187 lesson puzzles say «w Qkq» with the white king on g1, and the engine, the board
# facts and the «а если…» notes refused such a board (2026-10-07).
SiteFen = Annotated[Optional[str], AfterValidator(repair_fen)]


# «что было лучше вместо моего хода», «как надо было сыграть», "what should I have played" (26.10)
_ASKS_BETTER_MOVE = re.compile(
    r"(?<![\w-])(?:лучше\s+(?:было|бы)|вместо\s+(?:моего|этого)\s+хода|что\s+(?:надо|нужно|следовало)\s+было|как\s+(?:надо|нужно)\s+было\s+(?:сыграть|пойти|ходить)"
    r"|где\s+я\s+ошиб\w*|what\s+should\s+i\s+have\s+played|what\s+was\s+better|better\s+move\s+(?:was|instead))", re.IGNORECASE)


class CoachChatRequest(CoachRequest):
    message: str = ""
    fen: SiteFen = None
    session_id: Optional[str] = None
    locale: Optional[str] = None
    # Per-turn grounding the UI adds (e.g. the Review drawer's "[Review context]
    # … classified as blunder …" note). Sent apart from ``message`` so model
    # routing, tool selection, history and memory see the student's actual
    # question; the note only reaches the model for this turn.
    context_note: Optional[str] = None
    # The board (tab) the student is looking at; becomes the session's active
    # board and the target of the coach's board actions this turn.
    board_id: Optional[str] = None
    # One of the student's saved games (user_games.id) to review this turn — the daily plan's
    # «review my last game» card. The server loads it and finds its critical moments up front.
    review_game_id: Optional[str] = None
    # The answer will be read aloud (the site's voice pipeline, 25.10): kept short, and a move the
    # system has already said («е четыре. Отвечаю е пять.») is not restated.
    speech: Optional[bool] = None
    # The page plays audio sent in this stream (20.11, src/voice_speak.py): the first sentence of the spoken answer is
    # read here and its sound comes down the stream — no request of its own through the site. Only with ``speech``.
    speech_audio: Optional[bool] = None
    # The ply of the game's earlier position the student is looking at (the move panel, 26.10): the coach
    # answers about that position; «продолжим отсюда» cuts the game there; a bare move is not played.
    view_ply: Optional[int] = None
    # A side line of the game on the board (a variation kept after a takeback, 26.10): the moves from the start.
    view_line: Optional[list[str]] = None
    # The game on the page's study board (a pasted PGN, a .pgn file, a link): the turn is about the board the student
    # sees, moves and all. A game put up before the session existed reached the server as its last position only — the
    # coach reviewed the Opera Game's final position and asked for its moves (prod 24.11, a .pgn file in a new session).
    board_pgn: Optional[str] = Field(default=None, max_length=60000)
    # What the student's screen shows as the question is sent (the clients of 29.11): {"mode": "explore" | "puzzle" |
    # "play" | "moments" | "viewer", "puzzle": {"fen": its start, "solved": bool, "step": n}, "moment": n}. The mode
    # was the page's own and never told: a puzzle panel closed with ✕ left the position where it was, so for the
    # server the puzzle was still being solved and «дальше» skipped it (tester 28.11). Read by src/tasks.reconcile;
    # a client that sends none is read as before, from its board alone.
    screen: Optional[dict] = None
    # The question is the phrase the page has just sent to be heard (src/voice_turns.py, 10.12): the token it gave
    # that audio (``X-Voice-Turn`` on /api/coach/voice/stt). ``message`` is then empty — the server waits for the
    # words here instead of the page waiting for them there and sending them back.
    voice_turn: Optional[str] = Field(default=None, max_length=64)


class CoachSessionCreateRequest(CoachRequest):
    title: Optional[str] = None


class CoachSessionUpdateRequest(CoachRequest):
    title: Optional[str] = None
    active_board_id: Optional[str] = None


class CoachBoardCreateRequest(CoachRequest):
    kind: str = "study"
    title: Optional[str] = None
    pgn: Optional[str] = None
    fen: SiteFen = None
    ply: Optional[int] = None
    orientation: str = "white"
    source: Optional[dict] = None
    activate: bool = True


class CoachBoardUpdateRequest(CoachRequest):
    title: Optional[str] = None
    pgn: Optional[str] = None
    # fen: a new study position (drops the loaded game). position: the FEN the
    # student is looking at — a navigation when it belongs to the loaded game.
    fen: SiteFen = None
    position: SiteFen = None
    ply: Optional[int] = None
    orientation: Optional[str] = None
    annotations: Optional[dict] = None
    game_state: Optional[dict] = None
    active: Optional[bool] = None


class CoachMessageRequest(CoachRequest):
    role: str
    content: str
    source: Optional[str] = None
    # Phase 2 (Task 4): true utterance timestamp (ISO8601, stamped in the browser
    # at turn completion) and the turn correlation id, so voice message rows carry
    # the spoken time — not the write time — and join to coach_events by turn_id.
    client_ts: Optional[str] = None
    turn_id: Optional[str] = None


class CoachImportUrlRequest(CoachRequest):
    url: str
    # Chess.com only: the username of one of the game's players — the game is then found among that player's games
    # on Chess.com's public API (src/tools/game_url.chesscom_game_of_player, 30.11).
    username: Optional[str] = None


class CoachGameStartRequest(CoachRequest):
    color: str = "white"          # white | black | random
    elo: int = 1500
    comment_mode: str = "mistakes"  # quiet | mistakes | every
    # The position the game starts from — «Реванш» of a game that began from a set position (tester 08.12: the
    # rematch of «король и пешка — король» began from the initial position); None: the initial position.
    start_fen: Optional[str] = Field(default=None, max_length=120)


class CoachGameMoveRequest(CoachRequest):
    move: str                     # SAN or UCI


class CoachGameCommentRequest(CoachRequest):
    locale: Optional[str] = None
    event: str = "move"           # move | end
    speech: Optional[bool] = None  # read aloud after the system said the moves (the voice pipeline, 26.10)


class CoachFeedbackRequest(CoachRequest):
    # turn_id / rating are validated in the handler (returning 400, not 422) so a
    # malformed body is a clean client error per the feedback contract.
    turn_id: Optional[str] = None
    rating: Optional[int] = None
    session_id: Optional[str] = None
    comment: Optional[str] = None
    surface: Optional[str] = None
    client_ts: Optional[str] = None


class CheckoutRequest(CoachRequest):
    tier: str
    redirect_url: Optional[str] = None


def _get_user_id(request: Request) -> str:
    """Extract user ID from X-User-Id header (required)."""
    user_id = request.headers.get("x-user-id")
    if not user_id:
        raise HTTPException(status_code=401, detail="X-User-Id header required")
    return user_id


def _sse(data: dict) -> str:
    """Serialize a dict as a single SSE `data:` frame."""
    return f"data: {json.dumps(data)}\n\n"


def _safe_int(value) -> Optional[int]:
    """Coerce *value* to int, returning None for bools / non-numeric / mocks."""
    if isinstance(value, bool):
        return None
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def _selected_tool_names(agent) -> list[str]:
    """Best-effort list of the tool names available to *agent* (subset-aware)."""
    try:
        return [t["function"]["name"] for t in getattr(agent, "tools", []) or []]
    except Exception:
        return []


def _tool_call_payload(tool_name: str, args, result) -> tuple[bool, Optional[str], dict]:
    """Build (ok, error_code, payload) for a text-path ``tool_call`` event.

    Parses the tool result to classify success/failure, truncates args + a result
    summary for the log, and — for ``check_moves`` — folds in the legal/illegal
    verdict counts (our hallucination metric).
    """
    ok = True
    error_code: Optional[str] = None
    parsed = None
    try:
        parsed = json.loads(result) if isinstance(result, str) else result
    except (json.JSONDecodeError, TypeError):
        parsed = None
    if isinstance(parsed, dict) and "error" in parsed:
        ok = False
        error_code = str(parsed.get("error"))[:100]

    payload: dict = {
        "args": str(args)[:500],
        "result_summary": str(result)[:500],
    }

    if tool_name == "check_moves" and isinstance(parsed, dict):
        results = parsed.get("results")
        if isinstance(results, list):
            legal = sum(1 for r in results if isinstance(r, dict) and r.get("legal") is True)
            illegal = len(results) - legal
            payload["check_moves_verdict"] = {
                "candidates": len(results),
                "legal": legal,
                "illegal": illegal,
            }
    return ok, error_code, payload


async def _bestofn_event_stream(
    *,
    base_agent,
    model: str,
    system_prompt: str,
    session_id: str,
    session,
    body,
    augmented_message: str,
    user_id: str,
    turn_id: str,
    prompt_version,
    evt_ctx: dict,
    request: Request,
    loop,
):
    """SSE generator for a best-of-N coach turn (CL Phase 2, Slice 3).

    Runs the buffered generate→engine-rank→judge pipeline off the event loop,
    then emits the winning candidate through the SAME frames as the live path:
    chunked ``delta`` frames, then ``board_actions`` / ``game_results`` (from the
    winner's tool outputs), then the terminal ``done``. Fully fail-open — a
    pipeline exception yields a single ``error`` frame exactly like the normal
    path's LLM failure. The audit row and memory writer run fire-and-forget and
    never block the reply.
    """
    fen = session.board_state
    turn_started = time.monotonic()
    try:
        result, winner_agent, tool_results = await loop.run_in_executor(
            None,
            lambda: _run_bestofn_pipeline(
                base_agent=base_agent, model=model, system_prompt=system_prompt,
                session_id=session_id, session_real_id=session.id,
                user_query=body.message, augmented_message=augmented_message,
                user_id=user_id, fen=fen,
            ),
        )
    except Exception as exc:  # noqa: BLE001 — surfaced as an SSE error frame
        latency_ms = int((time.monotonic() - turn_started) * 1000)
        log_event(
            "llm_error",
            severity="error",
            surface="text",
            user_id=user_id,
            session_id=session.id,
            turn_id=turn_id,
            model=model,
            duration_ms=latency_ms,
            ok=False,
            error_code=type(exc).__name__,
            payload={"error_class": type(exc).__name__, "message": str(exc)[:2000],
                     "path": "bestofn"},
        )
        diag.record(
            "agent_error",
            request_id=getattr(request.state, "request_id", None),
            message="best-of-N pipeline raised on /api/coach/chat (streaming)",
            exc=exc,
            model=model,
        )
        yield _sse({"error": _student_error_text(body.locale)})
        return

    latency_ms = int((time.monotonic() - turn_started) * 1000)
    response_text = result.text or "I wasn't able to generate a response. Please try again."
    # The winner is buffered text: the live path's filters never saw it. Inline
    # [[arrows: …]] marks reached the student as text (production, 2026-09-28)
    # and so could the framework's stream notices.
    for notice in _FRAMEWORK_STREAM_NOTICES:
        response_text = re.sub(re.escape(notice) + r"[^\n]*", "", response_text)
    response_text, mark_actions = strip_markup(response_text, getattr(session, 'board_state', None),
                                               secret=lambda: _puzzle_secret(session))
    response_text = response_text.strip() or response_text
    # A lesson's bare address becomes a named link, as in the streamed answer (src/lesson_links.py, 17.11).
    response_text = link_lessons(response_text, tool_results, _session_language(session, body.locale)[0])
    mark_actions = _hint_safe(mark_actions, session)  # a hint never draws the puzzle's solution (17.11)
    if mark_actions:
        board = session.ensure_board()
        for action in mark_actions:
            action.setdefault("board_id", board.id)
        try:
            session.apply_board_actions(mark_actions, board_id=board.id)
        except Exception:
            logger.debug("applying board actions to the session board failed", exc_info=True)
        yield _sse({"board_actions": mark_actions})

    # Stream the buffered winner as chunked deltas (client contract unchanged).
    for chunk in _chunk_text(response_text):
        yield _sse({"delta": chunk})

    # Candidate + judge token usage was recorded inside the pipeline; stamp the
    # assistant row telemetry from the winning candidate's agent.
    prompt_tokens = _safe_int(getattr(winner_agent, "session_prompt_tokens", 0)) or 0
    completion_tokens = _safe_int(getattr(winner_agent, "session_completion_tokens", 0)) or 0

    assistant_extra = {
        "turn_id": turn_id,
        "model": model,
        "prompt_version": prompt_version,
        "latency_ms": latency_ms,
        "prompt_tokens": prompt_tokens,
        "completion_tokens": completion_tokens,
    }
    session.add_message("assistant", response_text, extra=assistant_extra, evt=evt_ctx)

    log_event(
        "turn_end",
        surface="text",
        user_id=user_id,
        session_id=session.id,
        turn_id=turn_id,
        model=model,
        duration_ms=latency_ms,
        ok=True,
        payload={
            "prompt_tokens": prompt_tokens,
            "completion_tokens": completion_tokens,
            "latency_ms": latency_ms,
            "finish_reason": "bestofn",
            "bestofn": {
                "n": result.n,
                "selected_idx": result.selected_idx,
                "fallback_reason": result.fallback_reason,
            },
        },
    )

    # Append the audit row fire-and-forget (failure to audit never blocks reply).
    try:
        from src import bestofn

        bestofn.write_audit(result, user_id, session.id, fen)
    except Exception:
        logger.debug("bestofn audit scheduling failed", exc_info=True)

    # Per-student memory (CL Phase 1): same off-request-path treatment as the
    # normal turn path — flag-gated (default OFF) and fully fail-open.
    if config.COACH_MEMORY_WRITER:
        try:
            from src.memory_writer import schedule_memory_writer

            schedule_memory_writer(
                user_id=user_id,
                turn_id=turn_id,
                user_message=body.message,
                coach_reply=response_text,
                board_fen=session.board_state,
                tool_results=list(tool_results),
                model=model,
            )
        except Exception:
            logger.debug("memory writer scheduling failed", exc_info=True)

    envelope = wrap_response(response_text, tool_results=tool_results)

    board_actions = _hint_safe(envelope.get("board_actions", []), session)
    if board_actions:
        yield _sse({"board_actions": board_actions})

    game_results = envelope.get("game_results", [])
    if game_results:
        yield _sse({"game_results": game_results})

    yield _sse({"done": True, "session_id": session.id, "turn_id": turn_id})


# What the student sees when the whole small-talk reply came in the wrong language.
_SMALL_TALK_FALLBACK = {
    "ru": "Хорошо. Чем займёмся дальше?",
    "kk": "Жарайды. Әрі қарай не істейміз?",
    "kz": "Жарайды. Әрі қарай не істейміз?",
    "en": "Alright. What shall we do next?",
}


async def _small_talk_stream(body, session, user_id: str, turn_id: str, prompt_version: str):
    """A greeting, thanks or goodbye: one fast tool-free reply (the quick model)
    instead of the agent turn. The agent took 3–7 s to say hello, and with the
    two-stage reaction on top it greeted twice (live site, 2026-09-26).
    Streams like a chat answer: ``delta`` frames, then ``done``."""
    from src.quick_reply import build_small_talk_messages, stream_completion

    loop = asyncio.get_event_loop()
    model = quick_model()
    history = [(m.role, m.content) for m in session.messages[:-1]]
    talk_language = _session_language(session, body.locale)[0]
    messages = build_small_talk_messages(body.message, talk_language, history)
    log_event("turn_start", surface="text", user_id=user_id, session_id=session.id, turn_id=turn_id,
              model=model, payload={"small_talk": True, "prompt_version": prompt_version,
                                    "message_length": len(body.message)})
    queue: asyncio.Queue = asyncio.Queue()
    sentinel = object()

    def _on_delta(text):
        if text:
            loop.call_soon_threadsafe(queue.put_nowait, text)

    def _run():
        try:
            return stream_completion(
                model=model, api_key=os.environ.get("OPENROUTER_API_KEY", ""),
                messages=messages, on_delta=_on_delta, timeout_s=8.0, max_tokens=120, temperature=0.6,
            )
        finally:
            loop.call_soon_threadsafe(queue.put_nowait, sentinel)

    # The language is judged here too: the quick model answered a Russian
    # session in English on the stand (2026-10-04). A greeting is one or two
    # short sentences, so the reply is collected whole (a second at most) and
    # judged once — a wrong-language reply is replaced by one short line.
    from src.answer_check import language_issue, looks_wrong_script

    started = time.monotonic()
    future = loop.run_in_executor(None, _run)
    parts: list[str] = []
    while True:
        item = await queue.get()
        if item is sentinel:
            break
        parts.append(item)
    reply = await future
    text = "".join(parts).strip()
    if text and config.COACH_ANSWER_CHECK:
        wrong = language_issue(text, talk_language) or (
            "wrong script" if looks_wrong_script(text, talk_language) else None)
        if wrong:
            logger.info("answer check: %s | %s", wrong, text[:200])
            text = _SMALL_TALK_FALLBACK.get(talk_language, _SMALL_TALK_FALLBACK["ru"])
    if text:
        yield _sse({"delta": text})
    latency_ms = int((time.monotonic() - started) * 1000)
    if not text:
        log_event("llm_error", severity="warn", surface="text", user_id=user_id, session_id=session.id,
                  turn_id=turn_id, model=model, ok=False,
                  error_code=str(getattr(reply, "error", "") or "empty")[:80], payload={"path": "small_talk"})
        yield _sse({"error": _student_error_text(talk_language)})
        return
    prompt_tokens = getattr(reply, "prompt_tokens", 0) or 0
    completion_tokens = getattr(reply, "completion_tokens", 0) or 0
    if prompt_tokens or completion_tokens:
        threading.Thread(
            target=_do_record_usage,
            args=(user_id, session.id, model, prompt_tokens, completion_tokens, "text", turn_id, 0),
            daemon=True,
        ).start()
    session.add_message(
        "assistant", text,
        extra={"turn_id": turn_id, "model": model, "prompt_version": prompt_version, "latency_ms": latency_ms,
               "prompt_tokens": prompt_tokens, "completion_tokens": completion_tokens},
        evt={"user_id": user_id, "turn_id": turn_id, "surface": "text", "model": model},
    )
    log_event("turn_end", surface="text", user_id=user_id, session_id=session.id, turn_id=turn_id,
              model=model, duration_ms=latency_ms, ok=True,
              payload={"small_talk": True, "prompt_tokens": prompt_tokens,
                       "completion_tokens": completion_tokens, "finish_reason": "stop"})
    yield _sse({"done": True, "session_id": session.id, "turn_id": turn_id,
                "active_board_id": session.active_board_id})


async def _enforce_text_quota(user_id: str, tier: str) -> None:
    """Refuse a text turn once the period's text time is used up (429 ``text_quota_exceeded``), else book it.

    The 429 carries ``period`` (``"month"`` or ``"day"``) and ``resets_at``; ``month_key`` stays for back-compat
    (it is the day bucket ``dYYYY-MM-DD`` for a daily tier)."""
    exhausted = await asyncio.to_thread(text_quota_ledger.check_exhausted, user_id, tier)
    if exhausted is not None:
        log_event(
            "quota_exhausted",
            severity="warn",
            surface="text",
            user_id=user_id,
            ok=False,
            error_code="text_quota_exceeded",
            payload={k: exhausted[k] for k in ("used_seconds", "limit_seconds", "month_key", "period")},
        )
        raise HTTPException(
            status_code=429,
            detail={
                "error": "text_quota_exceeded",
                "message": f"{'Daily' if exhausted['period'] == 'day' else 'Monthly'} coach chat time is used up.",
                "tier": tier,
                **{k: exhausted[k] for k in ("used_seconds", "limit_seconds", "month_key", "period", "resets_at")},
            },
        )
    await asyncio.to_thread(text_quota_ledger.record_message, user_id, tier)


async def _heard_stream(frames: list):
    for frame in frames:
        yield _sse(frame)


@app.post("/api/coach/chat")
async def coach_chat(body: CoachChatRequest, request: Request):
    """The coach's chat. A question that names a phrase still being heard (``voice_turn``, src/voice_turns.py) waits
    for its words first and then is the same turn as a question sent with them; its stream opens with
    ``{"heard": <the words>}``. No words (a noise), a refusal of the transcriber, an audio that never came: the
    stream is ``{"heard": "", "voice_turn": "silent" | "failed" | "unknown"}`` and ``{"done": true}`` — nothing is
    asked, nothing is written to the session."""
    token = (body.voice_turn or "").strip()
    if not token:
        return await _coach_chat_turn(body, request)
    from src import voice_turns

    user_id = _get_user_id(request)
    if not voice_turns.valid(token):
        raise HTTPException(status_code=400, detail="Bad voice_turn")
    heard = await voice_turns.words(user_id, token)
    timing = {"waited": heard.waited_ms, "stt": heard.stt_ms}
    if heard.outcome != voice_turns.HEARD:
        logger.info("voice turn %s: %s (status %s, waited %s ms)", token[:8], heard.outcome, heard.status, heard.waited_ms)
        frames = [{"heard": "", "voice_turn": heard.outcome, "status": heard.status, "heard_ms": timing},
                  {"done": True, "session_id": body.session_id}]
        return StreamingResponse(_heard_stream(frames), media_type="text/event-stream")
    body.message = heard.text
    body.voice_turn = None
    response = await _coach_chat_turn(body, request)
    inner = getattr(response, "body_iterator", None)
    if inner is None:
        return response

    async def _with_heard():
        yield _sse({"heard": heard.text, "heard_ms": timing})
        async for chunk in inner:
            yield chunk

    response.body_iterator = _with_heard()
    return response


async def _coach_chat_turn(body: CoachChatRequest, request: Request):
    """Coach chat endpoint — streams the agent's reply as SSE token events.

    Emits, in order: one `{"delta": ...}` frame per streamed text chunk, then
    (if present) `{"board_actions": [...]}` and `{"game_results": [...]}`, and
    finally `{"done": true, "session_id": ...}`. On failure a single
    `{"error": ...}` frame is emitted instead of the trailing events.
    """
    # Stage timings of the turn (ms from the request): logged with turn_end and
    # as one "turn timings" log line, so production shows where time goes.
    request_started = time.monotonic()
    stages: dict = {}

    def _mark(stage: str) -> None:
        stages[stage] = int((time.monotonic() - request_started) * 1000)

    user_id = _get_user_id(request)
    # The student's Chess Empire level, as the site resolved it (x-learn-floor): /learn's locks for the lessons the
    # coach offers this turn (src/learn_access.py, 22.11).
    learn_access.note_floor(user_id, learn_access.floor_from_header(request.headers.get("x-learn-floor")))

    # Rate limiting
    await enforce_rate_limit(request)

    # Text-chat time (src/text_quota.py): only limited tiers (Chess Empire school / school_plus students) are read and
    # booked; a spoken turn is voice, metered by its minutes instead.
    tier = get_user_tier(request)
    if not body.speech and text_quota_ledger.is_limited(tier):
        await _enforce_text_quota(user_id, tier)

    # Analytics
    analytics_tracker.track_chat(user_id, body.session_id or "")

    # The profile depends on the user alone: its (rare) Supabase read starts
    # now and overlaps the session and opening steps below.
    profile_task = asyncio.create_task(asyncio.to_thread(_get_voice_profile, user_id))

    # A new chat sends no session id: the session is created here, without a
    # database lookup for an id that cannot exist yet (one roundtrip saved on
    # the first message of every chat). An id that belongs to someone else, or
    # to nobody, gets a fresh one too — as the voice path does — instead of an
    # upsert over the other user's row.
    session = None
    if body.session_id:
        session = await asyncio.to_thread(session_store.get, body.session_id, user_id)
    if session is None:
        session = await asyncio.to_thread(session_store.create, user_id=user_id)
    session_id = session.id
    _mark("session")

    # Hygiene: normalize inbound free-text (no-op unless COACH_NORMALIZE_INPUT).
    # body.fen is handled separately below and is never normalized.
    body.message = _clean_user_text(body.message)

    # ── Phase-1 turn instrumentation identifiers ──────────────────────────
    # One turn_id correlates the user/assistant coach_messages rows, the
    # token_usage row, and every coach_events row for this turn. prompt_version
    # + the routing decision are captured up front so they can stamp the user
    # message row and the turn_start event. All fail-open (log_event never raises).
    turn_id = new_turn_id()
    prompt_version = get_prompt_version()
    tiers = _model_config.get("tiers", {})
    route = explain_route(body.message, tiers, _model_config["default"])
    model = route["model"]
    # «Кто сейчас чемпион мира?»: the model goes online for this turn (OpenRouter's web plugin), beside the
    # Wikipedia block of src/current_facts.py (Asan's choice, 20.10).
    try:
        from src.current_facts import web_model

        model = web_model(model, body.message)
    except Exception:  # noqa: BLE001
        pass

    msg_extra = {"turn_id": turn_id, "model": model, "prompt_version": prompt_version}
    evt_ctx = {"user_id": user_id, "turn_id": turn_id, "surface": "text", "model": model}
    session.add_message("user", body.message, extra=msg_extra, evt=evt_ctx)

    if body.board_id and session.get_board(body.board_id):
        session.set_active_board(body.board_id)
    if body.board_pgn:
        session.take_page_game(body.board_pgn, board_id=body.board_id)
    if body.fen:
        try:
            session.set_board_state(body.fen, board_id=body.board_id)
        except ValueError:
            pass  # ignore invalid FEN, use existing board state
    active_board = session.ensure_board()
    # The screen's own account of what it shows, against the session's record of tasks (src/tasks.reconcile): a
    # puzzle panel closed, a puzzle solved before its last position was saved, a puzzle the page re-opened by itself.
    try:
        from src import tasks as _tasks

        screen_change = _tasks.reconcile(session, active_board, body.screen)
        if screen_change:
            logger.info("screen reconcile: %s (session %s)", screen_change, session_id)
    except Exception:  # noqa: BLE001 — bookkeeping never breaks a turn
        logger.debug("screen reconcile failed", exc_info=True)
    # «Разобрать» after a game with the coach comes with the page's study board: the review is of that game — its
    # record, its facts, its scan (src/server._our_game_board, 18.11).
    try:
        our_game = _our_game_board(session, active_board, body.message)
    except Exception:  # noqa: BLE001 — the turn goes on with the board the page sent
        logger.debug("our game board failed", exc_info=True)
        our_game = None
    if our_game is not None:
        session.set_active_board(our_game.id)
        active_board = our_game
    # A position the student wrote in the message (src/message_position.py, 07.12): on their board, or the hidden
    # board's, before anything of the turn looks at the board — it was the model's to notice.
    position_step, written_fen = None, None
    try:
        from src import message_position

        written_fen = message_position.fen_in(body.message)
        if written_fen:
            position_step = message_position.step(session, active_board, body.message)
    except Exception:  # noqa: BLE001 — the turn goes on with the board it has
        logger.debug("message position failed", exc_info=True)
        position_step = None
    # A game asked for in words, or a move written on its own in the game: done here (src/game_intent.py).
    game_step = None
    if config.COACH_GAME_PRESTEP:
        try:
            game_step = await asyncio.to_thread(_game_prestep, session, active_board, body.message, bool(body.speech), body.view_ply, body.view_line, written_fen)
        except Exception:  # noqa: BLE001 — the model can still use the tools
            logger.warning("game pre-step failed", exc_info=True)
            game_step = None
        if game_step:
            active_board = session.ensure_board()  # a game just started is the active board
    # A puzzle asked for in words: on the board now (src/server._puzzle_prestep, 21.10).
    puzzle_step = None
    if config.COACH_PUZZLE_PRESTEP and not game_step:
        try:
            puzzle_step = await asyncio.to_thread(_puzzle_prestep, session, active_board, body.message, user_id, body.locale)
        except Exception:  # noqa: BLE001 — the model can still call get_puzzle
            logger.warning("puzzle pre-step failed", exc_info=True)
            puzzle_step = None
        if puzzle_step:
            active_board = session.ensure_board()
    # A Chess.com game by its link, or by the name of one of its players for a link that is waiting (30.11).
    link_step = None
    if not game_step and not puzzle_step:
        try:
            link_step = await asyncio.to_thread(_link_prestep, session, active_board, body.message)
        except Exception:  # noqa: BLE001 — the model can still call import_game_from_url
            logger.warning("link pre-step failed", exc_info=True)
            link_step = None
        if link_step and link_step.get("actions"):
            active_board = session.ensure_board()
    # The student turned away from a warm-up (a pasted game, another position): said once, by the server (20.11).
    warmup_paused = None
    if not puzzle_step:
        try:
            from src import warmup as _warmup

            warmup_paused = _warmup.paused(session, game_in_message=route.get("reason") == "pgn_in_message")
        except Exception:  # noqa: BLE001 — bookkeeping never breaks a turn
            logger.debug("warm-up pause check failed", exc_info=True)

    # Small talk ("Привет", "спасибо") gets one fast tool-free reply instead of
    # the agent loop — see _small_talk_stream.
    from src.quick_reply import is_small_talk

    live_game = active_board.kind == "game" and bool(active_board.game_state)
    # The language of everything said this turn — the reaction, the answer, the
    # rewrite after a wrong sentence: what the student asked for in this session,
    # else the language of their message, else the interface locale.
    turn_language, turn_language_why = _session_language(session, body.locale)
    lang_note = language_note(turn_language, turn_language_why)
    if config.COACH_TWO_STAGE and not body.context_note and not live_game and is_small_talk(body.message):
        return StreamingResponse(
            _small_talk_stream(body, session, user_id, turn_id, prompt_version),
            media_type="text/event-stream",
        )

    # The engine line (see config.COACH_ENGINE_NOTE): Stockfish starts now and runs
    # while the profile loads, the prompt is built and the reaction streams. Not
    # during a live game — the coach must hint there, not hold the best move.
    engine_started = time.monotonic()
    engine_future = None
    # A game in the message: the server loads it and finds its critical moments
    # right away, beside the reaction — the model's first review step did only
    # that (2-3.5 s). COACH_REVIEW_PRESTEP=0 leaves it to the model.
    review_pgn = None
    review_future = None
    review_row, review_who = None, None   # the saved game asked for by id, and whose it is (src/game_owner.py)
    if config.COACH_REVIEW_PRESTEP and not live_game:
        from src.model_router import extract_game_pgn
        from src.tools.user_data import get_user_game_pgn

        if body.review_game_id:
            # …and whose game it is (src/game_owner.py, 18.11): a game saved from the Database section is reviewed as
            # someone else's — the card's «Разбери мою последнюю партию» was told «нападением на твоего ферзя».
            from src.game_owner import review_owner

            review_pgn, (review_row, review_who) = await asyncio.gather(
                asyncio.to_thread(get_user_game_pgn, user_id, body.review_game_id),
                asyncio.to_thread(review_owner, user_id, body.review_game_id))
        elif route.get("reason") == "pgn_in_message":
            review_pgn = extract_game_pgn(body.message)
    # «Разбери эту партию», «где я ошибся?» about the game ON the board — a finished game with the coach, a database
    # game in its tab, a loaded game — gets the same step (10.11, COACH_REVIEW_BOARD): before, the model spent a call
    # deciding to scan it, and the scan the precompute had already done waited in the cache for that call. A game in
    # progress never: the coach gives hints there, not the engine's verdicts.
    review_from_board = False
    review_how = "short"   # short | long | skip (``_review_plan``)
    review_state = {"used": False, "ms": None, "moments": None}
    if review_pgn is None and config.COACH_REVIEW_PRESTEP and config.COACH_REVIEW_BOARD and not body.review_game_id:
        review_pgn = _board_review_pgn(active_board, body.message, session)
        if review_pgn:
            # A scan that fits in the wait (mostly the background's cache) runs as before; one that does not is still
            # the server's, with a longer wait (``_review_plan``, 08.12). Only with COACH_REVIEW_LONG_WAIT_MS=0 does
            # such a game go to the model and its tools, finished in the background for the next ask.
            review_how, seen = _review_plan(review_pgn)
            review_state["board_estimate"] = seen
            if review_how in ("skip", "later"):
                review_state["board_skipped"] = seen
                engine_precompute.review_soon(f"{session_id}/{getattr(active_board, 'id', '')}#review", review_pgn)
                if review_how == "skip":
                    review_pgn = None
        review_from_board = bool(review_pgn)
    elif review_pgn:
        # A game pasted into the message or asked for by its id: the step always ran — and gave up after the usual
        # wait on a game not yet scanned; it gets the long wait as well.
        review_how, seen = _review_plan(review_pgn)
        review_state["estimate"] = seen
        if review_how == "later":
            engine_precompute.review_soon(f"{session_id}/review", review_pgn)
    # A review asked for is waited for (COACH_REVIEW_LONG_WAIT_MS, 08.12): the scan when it does not fit the usual wait
    # (``long``: at a tool call's level, shown as the tool at work), and the moments' deeper checks in any case.
    review_long = bool(review_pgn) and review_how == "long"
    review_wait_ms = config.COACH_REVIEW_LONG_WAIT_MS if (review_pgn and config.COACH_REVIEW_LONG_WAIT_MS > 0) else None
    review_job = None
    review_later = None  # what was measured, when the game's scan is left to the background (``later``)
    if review_pgn and review_how == "later":
        review_later = dict(seen or {})
        review_state["later"] = review_later
        review_future = _review_later_future(review_later)
    elif review_pgn:
        review_job = engine_pool.Job("review step")
        if review_wait_ms:
            review_state["long"] = review_long
            review_future = _engine_pool.submit(_review_scan, review_pgn, review_job, review_wait_ms,
                                                engine_pool.PRIORITY_TOOL if review_long else None)
        else:
            review_future = _engine_pool.submit(_review_scan, review_pgn, review_job)
    # …and the engine line of the game's final position, as the analyze_position tool asks it (depth 16, 3 lines):
    # read from what the precompute did while the game was on the board, else searched beside the scan.
    review_note_future = None
    if review_future is not None and config.COACH_ENGINE_NOTE and engine_precompute.enabled():
        final_fen = _game_final_fen(review_pgn)
        if final_fen:
            # Behind the scan in the engine pool's queue (a tool call's level): the scan's two halves keep both
            # processes, and the note is read only when it is ready by the time the scan is (review-wiring 01.11:
            # at the scan's level it took a process from it, and the game-load turn waited 2.1 s against 1.4 s).
            review_note_future = _engine_pool.submit(_engine_priority(2), engine_note, final_fen, explicit_rules=True)
    # An opening named in the message: its book line goes on the board and into
    # the turn before the model is called (src/opening_knowledge.py) — the engine
    # line below then describes the line's final position, not the old board.
    opening_plan = None
    # The hidden board (src/question_position.py, 2026-10-20): a position the question is about — an
    # opening line's end, a famous game, a textbook endgame — goes on the student's board only when the
    # board is nobody's (the start position, the coach's last example) or they ask to see it; otherwise
    # it is built and analysed on a second board they do not see, and their own position stays.
    from src.question_position import show_on_board

    show_board = show_on_board(body.message, active_board) or not config.COACH_HIDDEN_BOARD
    if config.COACH_OPENING_PRESTEP and not live_game and review_future is None:
        try:
            from src.opening_knowledge import plan_opening

            opening_plan = await asyncio.to_thread(
                plan_opening, body.message, session.board_state, active_board.pgn, show_board,
            )
            if opening_plan and opening_plan.load:
                session.apply_board_actions(
                    [{"type": "load_pgn", "pgn": opening_plan.pgn}], board_id=active_board.id
                )
        except Exception:  # noqa: BLE001 — the pre-step is best-effort
            logger.debug("opening pre-step failed", exc_info=True)
            opening_plan = None
    # A famous game named in the message («оперная партия Морфи», «партия века»): its verified score goes
    # on the board, its moves and what each side gave up into the turn (src/famous_games.py; production
    # 08.10: the coach took another game from the database, the board refused it, and the Opera Game was
    # told from memory, wrong).
    famous = None
    if config.COACH_OPENING_PRESTEP and not live_game and review_future is None and opening_plan is None:
        try:
            from src.famous_games import famous_game

            famous = famous_game(body.message, hidden=not show_board)
            if famous and not famous.get("hidden"):
                session.apply_board_actions([{"type": "load_pgn", "pgn": famous["pgn"]}], board_id=active_board.id)
        except Exception:  # noqa: BLE001 — the pre-step is best-effort
            logger.debug("famous game pre-step failed", exc_info=True)
            famous = None
    # A textbook endgame named by its material («ферзь против ладьи — выигрыш?», «как поставить мат конём и
    # слоном»): its verified position with the textbook verdict and method, looked at by the engine and the
    # tablebase (src/question_position.endgame_theory). Not when the board already holds that material — then
    # the question is about the student's own position.
    endgame = None
    if (config.COACH_HIDDEN_BOARD and not live_game and review_future is None and opening_plan is None
            and famous is None):
        try:
            from src.question_position import about_own_position, board_material, endgame_theory

            endgame = endgame_theory(body.message)
            if endgame and board_material(session.board_state) == tuple(endgame["sides"]):
                endgame = None
            # The student's own position stays on the board and the words point at it: the question is about it.
            if endgame and not show_board and about_own_position(body.message):
                endgame = None
            if endgame:
                endgame["shown"] = show_board
                if show_board:
                    session.apply_board_actions([{"type": "set_fen", "fen": endgame["fen"]}], board_id=active_board.id)
        except Exception:  # noqa: BLE001 — the pre-step is best-effort
            logger.debug("endgame pre-step failed", exc_info=True)
            endgame = None
    # The position on the hidden board this turn, and what it is (for the engine block).
    hidden_fen = hidden_what = None
    if position_step and not position_step["shown"] and not game_step:
        hidden_fen, hidden_what = position_step["fen"], "the position the student wrote in their message"
    elif opening_plan is not None and opening_plan.hidden:
        hidden_fen, hidden_what = opening_plan.final_fen, f"the final position of the {opening_plan.name} line"
    elif endgame and not endgame["shown"]:
        hidden_fen, hidden_what = endgame["fen"], f"a typical position of {endgame['title']}"
    elif famous and famous.get("hidden"):
        try:
            from src.boards import _fens_from_pgn

            hidden_fen, hidden_what = _fens_from_pgn(famous["pgn"])[-1], f"the final position of {famous['name']}"
        except Exception:  # noqa: BLE001
            hidden_fen = hidden_what = None
    # The marks of this turn are of that position, not of the board on the screen (_no_marks_of_a_hidden_position).
    hidden_marks = {"hidden": bool(hidden_fen)}
    # The puzzle on the board, with its solution, on every turn it stays there: «Не знаю, дай подсказку» got a
    # hint toward Qe2 for a puzzle solved by Qxf1+ — the solution was only in the turn that set it (prod,
    # 2026-10-13).
    puzzle_note = _puzzle_block(active_board)
    # A task the student closed without solving, its position still on the board (src/tasks.left_here, 04.12): the
    # turn knows its solution and keeps it as while the panel was open — until the student asks to be shown it.
    puzzle_board = active_board   # the board the solution checks read: the puzzle's, or the left task's stand-in
    if not puzzle_note and not live_game:
        try:
            from src import tasks as _left_tasks
            from src.solution_guard import guarded
            from src.tools.puzzles import asks_solution as _asks_solution

            stand_in = guarded(session, active_board)
            left_task = getattr(stand_in, "left_task", None)
            if left_task:
                puzzle_note = _puzzle_block(stand_in)
                if puzzle_note and _asks_solution(body.message):
                    _left_tasks.shown_left(session, left_task)   # theirs to hear now; no guard from here on
                elif puzzle_note:
                    puzzle_board = stand_in
                    puzzle_note += (
                        "\nThe student CLOSED this task without solving it; it waits for them (they can come back "
                        "to it). Whatever they ask about this position now — its evaluation, a plan, the best move "
                        "— answer in words about the position (material, the kings, what is under attack, what to "
                        "look at) and do NOT name, describe or draw the solution's moves; say they can return to "
                        "the task or ask to be shown its solution.")
        except Exception:  # noqa: BLE001 — the turn goes on as before
            logger.debug("left task lookup failed", exc_info=True)
            puzzle_board = active_board
    # «Сдаюсь, покажи решение» on the puzzle: the system shows the verified solution (arrows) and hands the model
    # the exact line to say (src/tools/puzzles.puzzle_solution, 23.10 — left to the model, «Qf3+ Kg1 и Qh1#»
    # was told for a puzzle solved by Nh3#).
    solution_step = None
    if puzzle_note and not live_game:
        try:
            from src.tools.puzzles import _handle_puzzle_solution, asks_solution

            if asks_solution(body.message):
                sol = json.loads(_handle_puzzle_solution({}, session_id=session.id, user_id=user_id,
                                                         student_message=body.message))
                if sol.get("ok") and sol.get("board_actions"):
                    solution_step = {
                        "actions": sol["board_actions"],
                        "block": "## The student gave up / asked for the solution — the system has SHOWN it on the "
                                 f"board with arrows\n{sol['note']}\nDo not call puzzle_solution or board_control for this.",
                    }
        except Exception:  # noqa: BLE001 — the model still has the private solution block
            logger.debug("solution step failed", exc_info=True)
            solution_step = None
    # The position itself recognised (2026-10-22): a task of the site's lessons that came onto the board as a
    # FEN gets its lesson and solution (src/site_puzzle_lookup — the programme run's misses); a position on a
    # known trap's line gets the trap's lines (src/trap_positions — «да, можно взять e5» in the Blackburne
    # Shilling position). Not for a new-puzzle request, a live game or a board the tools already marked.
    site_puzzle_note = trap_note = ""
    site_puzzle_hit = None  # the lesson task itself: its solution is a solution line for the answer check
    wants_puzzle_now = wants_new_puzzle(body.message or "")
    if session.board_state and not live_game and review_future is None and not wants_puzzle_now and not hidden_fen:
        if config.COACH_SITE_PUZZLE_LOOKUP and not puzzle_note:
            try:
                from src.site_puzzle_lookup import site_puzzle_at, site_puzzle_block

                site_puzzle_hit = await asyncio.to_thread(site_puzzle_at, session.board_state)
                site_puzzle_note = site_puzzle_block(site_puzzle_hit)
            except Exception:  # noqa: BLE001 — best-effort
                logger.debug("site puzzle lookup failed", exc_info=True)
                site_puzzle_note = ""
                site_puzzle_hit = None
        if config.COACH_TRAP_POSITIONS:
            try:
                from src.trap_positions import trap_block

                trap_note = trap_block(session.board_state)
            except Exception:  # noqa: BLE001
                logger.debug("trap lookup failed", exc_info=True)
                trap_note = ""
    # The Laws of Chess a rules question is about (src/rules_facts.py): «кончилось время, у соперника один король»
    # went «ничья» in one run and «победил соперник» in the next (2026-10-13).
    try:
        from src.rules_facts import rules_block

        rules_note = rules_block(body.message)
    except Exception:  # noqa: BLE001
        rules_note = ""
    # The present state of the chess world («кто сейчас чемпион мира?»), fetched now from Wikipedia — the
    # model's memory ends before Gukesh (src/current_facts.py; Alexander's screenshot, 20.10).
    facts_note = ""
    try:
        from src.current_facts import asks_current_facts, current_facts, facts_block

        if asks_current_facts(body.message):
            facts_note = facts_block(await asyncio.to_thread(current_facts, body.message))
    except Exception:  # noqa: BLE001
        facts_note = ""
    # «Загрузи третью из списка», «а следующую?»: the game of the list the coach showed, by its id
    # (src/game_list_ref.py; live run 04.11 loaded the fifth for «третью»).
    list_ref_note = ""
    try:
        from src.game_list_ref import list_note

        listed, loaded_id = session.recent_db_list()
        if listed:
            previous = next((m.content for m in reversed(session.messages[:-1]) if m.role == "assistant"), "")
            list_ref_note = list_note(body.message, listed, loaded_id, previous)
            if list_ref_note:
                logger.info("game list: %s", list_ref_note.splitlines()[-1][:200])
    except Exception:  # noqa: BLE001 — a hint, never a failure
        logger.debug("game list note failed", exc_info=True)
        list_ref_note = ""
    _mark("opening")
    # Under load (several students' engines at work) the searches are shorter, so
    # the lines are ready within the wait instead of missing it altogether.
    from src.tools.stockfish import engines_running

    load = engines_running()
    note_movetime = config.COACH_ENGINE_NOTE_MOVETIME_MS if load < 2 else max(400, config.COACH_ENGINE_NOTE_MOVETIME_MS // 3)
    idea_movetime = config.COACH_HYPOTHETICAL_MOVETIME_MS if load < 2 else max(150, config.COACH_HYPOTHETICAL_MOVETIME_MS // 2)
    # A request for a new puzzle is not about the board in front of the student: its line
    # only misleads — «Дай мне тактическую задачу» on the start position was answered with
    # «сыграй d4, на Nf6 — c4» about the puzzle just put up (stand, 2026-10-09).
    wants_puzzle = wants_new_puzzle(body.message or "")
    note_fen = hidden_fen or session.board_state  # the hidden board's position when the question is about it
    # (in a game the board's own line is withheld — the coach hints there; a position the student WROTE is another
    # position, and its line is the hidden board's as on any turn)
    written_hidden = bool(position_step and not position_step["shown"] and hidden_fen == position_step["fen"])
    if (config.COACH_ENGINE_NOTE and (body.fen or opening_plan or endgame or hidden_fen) and note_fen
            and (not live_game or written_hidden) and review_future is None and not wants_puzzle):
        engine_future = _engine_pool.submit(engine_note, note_fen, movetime_ms=note_movetime, explicit_rules=True)
        engine_future.add_done_callback(
            lambda f, sid=session.id, bid=active_board.id, fen=note_fen: _after_engine_line(f, sid, bid, fen))
    # A live game: the evaluation and the opponent's threat (no best move) — the
    # coach hints, but it must know what hangs and what is coming (2026-10-05).
    live_future = None
    live_state = {"used": False, "ms": None, "timed_out": False}
    if config.COACH_ENGINE_NOTE and live_game and session.board_state:
        from src.hypothetical import live_game_note

        live_future = _engine_pool.submit(live_game_note, session.board_state, max(200, note_movetime // 2))
    engine_state = {"used": False, "ms": None, "timed_out": False, "load": load, "movetime_ms": note_movetime}
    # The student's idea on the board (src/hypothetical.py): the moves the
    # message names («а если Rg1?», «поставить ладью на g1») are played and
    # looked at by the engine now, beside the engine line — in a live game too,
    # since the student asks about their own move there.
    # The student's position stays on the board this turn when they ask about it
    # (or a game is on): get_topic / get_lesson / get_puzzle explain without
    # replacing it (src/sessions.board_lock_for). Production, 2026-10-06: a
    # lesson's puzzle was replaced by a topic example and the coach solved the
    # example — «Qg4+» on a board where the queen could not reach g4.
    if config.COACH_HIDDEN_BOARD:
        # The student's own position stays unless they ask for another (src/question_position): a topic's
        # example is then analysed on the hidden board and told in words (HIDDEN_BOARD_NOTE).
        from src.board_lock import board_lock_with_owner

        lock_fen, lock_strict, lock_reason = board_lock_with_owner(body.message, bool(body.fen), live_game, session)
    else:
        lock_fen, lock_strict, lock_reason = _board_lock_level(body.message, bool(body.fen), live_game, session.board_state)
    session.lock_board(lock_fen, strict=lock_strict, reason=lock_reason)
    turn_board_locked = bool(session.board_lock)  # the lock is cleared when the agent thread ends
    named_moves: list = []
    hypo_future = None
    hypo_state = {"used": False, "ms": None, "timed_out": False, "moves": 0}
    # «А если бы на 8-м ходу я взял на g5?» — an earlier moment of the game on
    # the board: the idea is played there, not on the final position
    # (src/past_move.py; production, 2026-10-06).
    past = None
    idea_fen = hidden_fen or session.board_state
    if session.board_state and active_board.pgn and not live_game and not hidden_fen:
        try:
            from src.past_move import past_position

            past = past_position(body.message, active_board.pgn)
            if past:
                idea_fen = past["fen"]
        except Exception:  # noqa: BLE001
            logger.debug("past move lookup failed", exc_info=True)
            past = None
    # «А если бы я в прошлой партии взял конём на d5?» — the game finished before the one on the board (a rematch, a
    # new board): its record goes to the turn, and the idea is played at its moment of that game (src/prior_game.py;
    # tester 25.11: «пришли запись партии», the coach's own review of it just above). Not when the board itself holds
    # a finished game — «прошлая партия» is then the one in front of them.
    prior_note = None
    board_game_over = active_board.kind == "game" and (active_board.game_state or {}).get("status") == "finished"
    if past is None and not hidden_fen and not board_game_over:
        try:
            from src import prior_game

            if prior_game.names_prior_game(body.message):
                prior_rec = prior_game.prior_board(session, active_board)
                if prior_rec is not None:
                    past = prior_game.moment(body.message, prior_rec.game_state)
                    if past:
                        idea_fen = past["fen"]
                    prior_note = prior_game.block(prior_rec.game_state, past)
        except Exception:  # noqa: BLE001 — the turn goes on without the earlier game
            logger.debug("prior game lookup failed", exc_info=True)
            prior_note = None
    # A moment of the game before this one is a finished game's: the idea there is judged in full, not as a hint.
    idea_live = bool(live_game) and not (past and past.get("prior"))
    # The student's words about moves: a pasted game's moves are the game, not ideas for the board in front of them.
    asked = body.message
    if route.get("reason") == "pgn_in_message":
        try:
            from src.model_router import without_game

            asked = without_game(body.message)
        except Exception:  # noqa: BLE001
            asked = body.message
    if idea_fen:
        try:
            from src.prompt_builder import question_moves

            named_moves = question_moves(asked, idea_fen)
            if past:
                played = past["played"].rstrip("+#")
                named_moves = [q for q in named_moves if q["san"].rstrip("+#") != played]  # the game's own move
            legal_named = [q for q in named_moves if q.get("legal")]
            hypo_state["moves"] = len(legal_named)
            if legal_named and config.COACH_HYPOTHETICAL_NOTE:
                from src.hypothetical import hypothetical_notes

                hypo_future = _engine_pool.submit(
                    hypothetical_notes, idea_fen, legal_named, idea_movetime, not idea_live,
                    past["played"] if past and not idea_live else None,  # the idea beside the game's own move
                )
                hypo_future.add_done_callback(
                    lambda f, sid=session.id, bid=active_board.id: _after_ideas(f, sid, bid))
        except Exception:  # noqa: BLE001 — the idea block is best-effort
            logger.debug("question moves failed", exc_info=True)
            named_moves = []

    # Whose side the student plays: decided once, from the game, the student's words and who the question says made a
    # move (src/student_side.py, 06.11) — the same decision goes to the model (the block below) and to every check
    # (check_ctx.student_color). «Они сыграли f5» made the student the side that had just moved (shipped1104 t25, t46).
    # COACH_STUDENT_SIDE=shadow (default): only logged — the checks, the rewrite and the model get exactly the 04.11
    # pin (a game; a move of the question «already played» is the student's); ``on`` applies the decision.
    from src import student_side as _side

    side_on = _side.mode() == "on"
    side_legacy = _side.legacy_color(named_moves, session.board_state)  # the 04.11 pin (2026-10-08)
    student_side = (_side.StudentSide(side_legacy, "legacy") if side_legacy is not None
                    else _side.StudentSide(None, "none"))
    side_decided = None
    try:
        side_decided = _side.decide(body.message, session.board_state, pgn=active_board.pgn,
                                    game_state=active_board.game_state if live_game else None,
                                    master_game=bool((active_board.source or {}).get("twic_game_id"))
                                    or bool(review_who is not None and review_who.neutral))
        side_pinned = _side.legacy_moves(named_moves)
        student_side = _side.applied(side_decided, side_legacy, pinned_moves=side_pinned)
        if side_decided.exact or side_legacy is not None:
            log_event("student_side", surface="text", user_id=user_id, session_id=session.id, turn_id=turn_id,
                      payload=_side.log_payload(side_decided, student_side, side_legacy, pinned_moves=side_pinned))
    except Exception:  # noqa: BLE001 — the 04.11 pin stands
        logger.debug("student side failed", exc_info=True)

    # Whose game the finished game of this turn is — on the study board (a pasted PGN, a file, a link) or pasted into
    # the message (src/board_game_owner.py, 08.12): the student's and from which side, someone else's, or not known.
    # «Твоя пешка», «ты позволил», «ход позволил тебе зацепиться» were told of games of two other players: the side
    # was the model's guess. A game with the coach, a database game and a saved game asked for by its id are decided
    # elsewhere (the game's state, src/answer_check_db.note_board_game, src/game_owner.py).
    page_pgn, page_who, page_ask = None, None, False
    try:
        if (not live_game and review_who is None and active_board.kind not in ("game", "puzzle")
                and not (active_board.source or {}).get("twic_game_id")):
            from src import board_game_owner as _bgo

            page_cand = review_pgn if (review_pgn and not review_from_board) else (active_board.pgn or "")
            # A game somebody played — not a line, a study from a set-up position, an opening's first moves…
            if page_cand.strip() and _bgo.is_game(page_cand, asked_review=bool(review_pgn)):
                if (active_board.source or {}).get("coach") and not (review_pgn and not review_from_board):
                    # …that the coach put up itself: a famous game is someone else's, an example line is nobody's game
                    page_who = _bgo.coach_put(page_cand)
                else:
                    page_who = _bgo.decide(session, page_cand, await _linked_names_once(session, user_id),
                                           side_decided, body.message)
                page_pgn = page_cand
                if page_who.verdict == "unknown":
                    page_pgn, page_who = None, None
                elif page_who.verdict == "saved" and _bgo.may_ask(session, page_cand):
                    from src.intent import asks_game_review

                    if review_pgn or asks_game_review(body.message, page_cand):
                        page_ask = True  # asked once per game, with its review
                        _bgo.note_asked(session, _bgo.game_key(page_cand))
    except Exception:  # noqa: BLE001 — not decided: the turn goes as before
        logger.debug("board game owner failed", exc_info=True)
        page_pgn, page_who, page_ask = None, None, False

    # The agent does not depend on the prompt (it only stores it), so it is
    # built while the profile arrives and the prompt is assembled.
    fallback_model = _turn_fallback_model(model)
    # The conversation's database game: «загрузи вторую», «а предыдущую?» after a search keep the game tools
    # (src/tool_selector.game_context_tools; review 03.11 — the selector saw only this message).
    carry_tools: tuple = ()
    try:
        from src.tool_selector import game_context_tools

        earlier = [m.content for m in session.messages[:-1] if m.role == "user"][-2:]
        carry_tools = game_context_tools(body.message, tuple(earlier), session.game_tools_turns_ago(),
                                         active_board.source)
    except Exception:  # noqa: BLE001 — bookkeeping never breaks a turn
        logger.debug("game context tools failed", exc_info=True)
    # A spoken turn is answered at once, without looking a lesson up (20.11; tool_selector.spoken_lookup_skipped).
    from src.tool_selector import spoken_lookup_skipped

    # Never in a game or a turn the game step played: the board is the point there.
    spoken_quick = (bool(body.speech) and config.COACH_SPOKEN_QUICK and not live_game and not game_step
                    and spoken_lookup_skipped(body.message))
    agent_task = asyncio.create_task(asyncio.to_thread(
        _create_agent, model=model, system_prompt="", session_id=session_id,
        user_query=body.message, fallback_model=fallback_model, carry_tools=carry_tools,
        spoken_quick=spoken_quick,
    ))
    profile = await profile_task
    _mark("profile")
    # Static persona/tool guidance stays in the system prompt (cacheable);
    # date, profile, memory and board state travel in the user message.
    system_prompt, turn_context = await asyncio.to_thread(build_system_prompt, 
        soul_content=_soul_content,
        user_profile=profile,
        board_fen=session.board_state,
        locale=body.locale,
        return_parts=True,
    )
    _mark("prompt")
    logger.info("Model routed: %s for message: %s", model, body.message[:80])

    # Build conversation context from session history (exclude the just-added user message)
    history_messages = session.messages[:-1]
    current_message = (
        f"{body.context_note.strip()}\n\n{body.message}" if body.context_note else body.message
    )
    # The typed facts (src/turn_facts) the blocks below give the model this turn — the answer check's
    # CheckContext.facts: this turn's own, never the last ones another session collected for the position.
    given_facts: list = []
    # A live game on the active board: the coach must know it is playing, what
    # has been played, and that hints are hints (see game_mode.game_context).
    if active_board.kind == "game" and active_board.game_state:
        try:
            from src.game_mode import game_context

            game_note = game_context(active_board)
            if game_note:
                turn_context = f"{turn_context}\n\n{game_note}" if turn_context else game_note
                # The engine line is withheld in a game (the coach hints); the
                # board's own facts are not — what hangs is a fact, not a hint.
                from src.prompt_builder import board_facts_block

                facts_note = board_facts_block(session.board_state, given=given_facts, explicit_rules=True)
                if facts_note:
                    turn_context = f"{turn_context}\n\n{facts_note}"
        except Exception:  # noqa: BLE001 — never block a turn on the game note
            logger.debug("game context failed", exc_info=True)
    if prior_note:
        turn_context = f"{turn_context}\n\n{prior_note}" if turn_context else prior_note
    if (active_board.source or {}).get("twic_game_id") and active_board.pgn and active_board.kind != "game":
        # The database game on the board from an earlier turn: its facts (material, trades, ending — computed from its
        # moves, src/game_story.py) and the position the board shows, for what the student asks of it now (06.11).
        try:
            from src.game_story import game_facts

            story_note = game_facts(active_board.pgn, active_board.ply)
            if story_note:
                story_note = f"## The database game on the board\n{story_note}"
                turn_context = f"{turn_context}\n\n{story_note}" if turn_context else story_note
        except Exception:  # noqa: BLE001 — never block a turn on the game's facts
            logger.debug("game facts failed", exc_info=True)
    elif active_board.pgn and active_board.kind != "game":
        # Any other game on the board (a pasted PGN, a file, a link): its record and the move shown — the model had the
        # position alone, and told the game from memory or asked for its moves (src/board_record.py, prod 24.11).
        try:
            from src.board_record import block as board_record_block

            record_note = board_record_block(active_board.pgn, active_board.ply)
            if record_note:
                turn_context = f"{turn_context}\n\n{record_note}" if turn_context else record_note
        except Exception:  # noqa: BLE001 — never block a turn on the game's record
            logger.debug("board record failed", exc_info=True)
    if active_board.kind == "game" and active_board.game_state and _ASKS_BETTER_MOVE.search(body.message or ""):
        # «Что было лучше вместо моего хода?»: the engine judged the student's last move when it was played; its better
        # move is a fact — the model guessed another, illegal one on the long prod run (26.10: «слон c1 бьёт на h6»
        # through its own queen on d2).
        try:
            from src.game_mode import _moves_text, ply_base, position_at

            st = active_board.game_state
            ann = (st.get("annotations") or [])
            if ann:
                last = ann[-1]
                before = position_at(st, int(last["ply"]) - 1)
                better = last.get("best")
                better_note = (
                    "## The student asks what was better than their last move — the engine's verdict (facts)\n"
                    f"Their last move: {last.get('san')} (ply {last.get('ply')}), verdict {last.get('verdict')}, lost "
                    f"{last.get('cp_loss', 0)} centipawns; the position before it: FEN {before.fen()} "
                    f"({_moves_text((st.get('moves') or [])[: int(last['ply']) - 1], base=ply_base(st)) or 'the start'}). "
                    + (f"The engine's better move there: {better} — name exactly this move as the better one; it is legal there. "
                       if better else "The engine found no clearly better move: say their move was fine. ")
                    + "Never offer another move as «better» unless it is this one."
                )
                turn_context = f"{turn_context}\n\n{better_note}" if turn_context else better_note
        except Exception:  # noqa: BLE001 — never block a turn on this
            logger.debug("better-move block failed", exc_info=True)
    if body.view_line and active_board.kind == "game" and active_board.game_state:
        # A side line kept after a takeback is on the board (26.10): the coach answers about it and knows it is not
        # the game's position.
        try:
            from src.game_mode import _moves_text, _replay, ply_base

            st = active_board.game_state
            shown = _replay([str(m) for m in body.view_line], st.get("start_fen"))
            side_note = (
                "## The student is looking at a SIDE LINE of the game (a line taken back and kept in the notation)\n"
                f"Shown: {_moves_text([str(m) for m in body.view_line][: len(shown.move_stack)], base=ply_base(st))}, FEN {shown.fen()}, "
                f"{'White' if shown.turn else 'Black'} to move there. The game itself stands at {_moves_text(st.get('moves') or [], base=ply_base(st)) or 'the start'} "
                "and goes on from its live position. Answer about the shown line; nothing is played by talking."
            )
            turn_context = f"{turn_context}\n\n{side_note}" if turn_context else side_note
        except Exception:  # noqa: BLE001 — never block a turn on this
            logger.debug("side-line block failed", exc_info=True)
    if body.view_ply is not None and active_board.kind == "game" and active_board.game_state:
        # The student is looking at an earlier position of the game (the move panel, 26.10): the coach answers
        # about it and knows the game itself stands further on.
        try:
            from src.game_mode import _moves_text, ply_base, position_at

            st = active_board.game_state
            n = len(st.get("moves") or [])
            if 0 <= int(body.view_ply) < n:
                shown = position_at(st, int(body.view_ply))
                viewed_note = (
                    "## The student is looking at an EARLIER position of the game, not the live one\n"
                    f"Shown: the position after ply {int(body.view_ply)} ({_moves_text(st['moves'][: int(body.view_ply)], base=ply_base(st)) or 'the start'}), "
                    f"FEN {shown.fen()}, {'White' if shown.turn else 'Black'} to move there. The game itself stands at ply {n} and goes "
                    "on from its live position unless the student says «продолжим отсюда». Answer about the shown position; "
                    "nothing is played by talking."
                )
                turn_context = f"{turn_context}\n\n{viewed_note}" if turn_context else viewed_note
        except Exception:  # noqa: BLE001 — never block a turn on this
            logger.debug("viewed-position block failed", exc_info=True)
    # Moves the student named («могу ли я сыграть Qxg7?»): their legality is a
    # fact of the board, decided here, not left to the model.
    moves_note = None
    try:
        from src.prompt_builder import moves_in_question_block

        moves_note = moves_in_question_block(asked, idea_fen, named_moves if past else (named_moves or None),
                                             where=past["label"] if past else None)
        if moves_note:
            turn_context = f"{turn_context}\n\n{moves_note}" if turn_context else moves_note
    except Exception:  # noqa: BLE001 — never block a turn on this
        logger.debug("moves-in-question block failed", exc_info=True)
    try:
        side_board = chess.Board(session.board_state) if session.board_state else None
    except ValueError:
        side_board = None
    side_block = student_side.note(side_board) if side_on else ""  # shadow: the 04.11 prompt, byte for byte
    if side_block:
        turn_context = f"{turn_context}\n\n{side_block}" if turn_context else side_block
    if body.speech:
        # The site's voice pipeline reads the answer aloud sentence by sentence, with a pause before the first
        # (25.10): the point first and short, nothing a listener cannot follow.
        spoken_note = (
            "## Spoken answer\nThe student HEARS this answer read aloud, sentence by sentence, and waits for the first "
            "one. First sentence: the point, in at most twelve words. Then at most three short sentences. No lists, "
            "no headings, no markdown, no lines of moves longer than three moves; name a move by piece and square."
        )
        if spoken_quick:
            spoken_note += (
                " Answer from what you know right away: there is no lesson or topic lookup in this spoken turn — do "
                "not name, link or offer a lesson, and do not mention any tool. Do not set up or play anything on the "
                "board either — the student did not ask to be shown; a move in the question is answered in words. The "
                "engine and the board facts above stay the truth about the position."
            )
        turn_context = f"{turn_context}\n\n{spoken_note}" if turn_context else spoken_note
    current_message = attach_turn_context(current_message, turn_context)
    # The blocks about the board the student sent — its state and analysis, the moves they named —
    # leave the model's later calls once a tool puts a different position up (_forget_old_board).
    turn_board_blocks = turn_board_blocks_of(turn_context)
    if moves_note:
        turn_board_blocks.append(moves_note)
    if history_messages:
        from src.conversation_digest import KEEP_MESSAGES, conversation_digest

        recent = history_messages[-KEEP_MESSAGES:]  # last ~10 turns, in full
        history_text = "\n".join(f"[{m.role}]: {m.content}" for m in recent)
        # The exchanges before those, one quoted line each (src/conversation_digest.py): a long session no
        # longer forgets what was discussed fifteen turns back (the voice pipeline, 25.10).
        digest = conversation_digest(history_messages, keep=KEEP_MESSAGES)
        augmented_message = (f"{digest}\n\n" if digest else "") + \
            f"Previous conversation:\n{history_text}\n\nCurrent message:\n{current_message}"
    else:
        augmented_message = current_message

    agent = await agent_task
    agent.ephemeral_system_prompt = system_prompt
    _mark("agent")

    log_event(
        "turn_start",
        surface="text",
        user_id=user_id,
        session_id=session.id,
        turn_id=turn_id,
        model=model,
        payload={
            "routing_tier": route["tier"],
            "routing_reason": route["reason"],
            "routing_matched": route["matched"],
            "message_length": len(body.message),
            "fen": session.board_state if body.fen else None,
            "prompt_version": prompt_version,
            "tools_selected": _selected_tool_names(agent),
            "fallback_model": fallback_model,
            "two_stage": bool(config.COACH_TWO_STAGE),
            "opening": opening_plan.name if opening_plan else None,
            "opening_loaded": bool(opening_plan and opening_plan.load),
        },
    )

    # Capture tool results for board action extraction
    tool_results: list[str] = []

    loop = asyncio.get_event_loop()

    async def event_stream():
        # Best-of-N (CL Phase 2, Slice 3): flag-gated AND only on a FEN-anchored
        # turn. Candidates are generated buffered (non-streamed); the engine
        # ranks the correctness channel and the cheap-tier judge picks the
        # clearest survivor; the winner is then emitted through this same SSE
        # machinery (chunked deltas + the same terminal frames) so the client
        # contract is unchanged. Flag OFF or no FEN → the original single-streamed
        # path below runs, byte-identical. The FEN-anchored signal is an
        # explicit body.fen on this turn (the position the student is asking
        # about) — a chit-chat turn carries no fen and always takes the normal
        # path, even though the session always holds a default board position.
        if config.COACH_BESTOFN and body.fen and session.board_state:
            # Fail-open on pipeline import/setup errors (before any candidate is
            # generated): if the best-of-N module can't be imported/prepared,
            # degrade to the NORMAL streaming path instead of emitting an SSE
            # error frame. Prod incident 2026-09-09: src.eval/src.optimize were
            # missing, so this import raised and the error escaped to the client.
            bestofn_ready = True
            try:
                from src import bestofn  # noqa: F401 — pre-flight import check
            except Exception:
                logger.warning(
                    "best-of-N unavailable (pipeline import/setup failed); "
                    "falling back to normal streaming path", exc_info=True,
                )
                bestofn_ready = False

            if bestofn_ready:
                # The candidates get the turn's engine line too — without it each
                # one called analyze_position itself (or answered without it).
                note = await loop.run_in_executor(
                    None, _await_engine_note, engine_future, engine_started, engine_state
                )
                bestofn_message = augmented_message
                if opening_plan:
                    bestofn_message = f"{bestofn_message}\n\n{opening_plan.block}"
                if endgame:
                    bestofn_message = f"{bestofn_message}\n\n{endgame_block(endgame, note['note'] if note else None, endgame['shown'])}"
                elif note and hidden_fen:
                    bestofn_message = f"{bestofn_message}\n\n{hidden_note_block(note['note'], hidden_what)}"
                elif note:
                    bestofn_message = (f"{bestofn_message}\n\n"
                                       f"{engine_note_block(note['note'], opening=bool(opening_plan and not opening_plan.relative), mate_in=note.get('mate_in'), fen=note.get('fen'), facts=note.get('typed_facts'))}")
                bestofn_message = f"{bestofn_message}\n\n{lang_note}"
                async for frame in _bestofn_event_stream(
                    base_agent=agent, model=model, system_prompt=system_prompt,
                    session_id=session_id, session=session, body=body,
                    augmented_message=bestofn_message, user_id=user_id,
                    turn_id=turn_id, prompt_version=prompt_version, evt_ctx=evt_ctx,
                    request=request, loop=loop,
                ):
                    yield frame
                return

        # Bridge the agent's synchronous, executor-thread token callback onto the
        # event loop via a thread-safe queue so tokens stream out as they arrive.
        queue: asyncio.Queue = asyncio.Queue()
        sentinel = object()
        # The first sentence of a spoken answer read here, its sound in this stream (src/voice_speak.py, 20.11).
        speech = {"on": bool(body.speech) and bool(body.speech_audio) and config.COACH_SERVER_SPEECH,
                  "sent": False, "task": None}

        def _speech_head(text: str) -> list:
            """Before the answer's first text: the frame naming the sentence read here, its reading started. The
            first text only — a later sentence read here would come out of order."""
            if not speech["on"] or speech["sent"] or not text.strip():
                return []
            speech["sent"] = True
            from src import voice_speak

            head = voice_speak.first_sentence(text)
            if not head:
                return []
            speech["task"] = asyncio.get_running_loop().create_task(voice_speak.stream(
                head, turn_language, lambda kind, payload: queue.put_nowait((kind, payload))))
            _mark("speech_head")
            return [_sse({"speech": {"id": 1, "text": head}})]

        def _spoken_delta(text: str, final: bool) -> list:
            """The answer's text as a delta frame, its first sentence read here (_speech_head). While that sentence is
            still being written, its beginning waits here for its end: the check lets a sentence out in pieces
            («…открываем дорогу слону » + «c1.»), and a head given up on its first piece left the whole sentence to the
            page — its own reading, one trip to the server later (stand 17.12: 2 spoken moves of 8 in a game).
            Only while nothing of the answer has gone out; *final* or a head too long to be read here lets it go."""
            if speech["on"] and not speech["sent"]:
                from src import voice_speak

                speech["wait"] = speech.get("wait", "") + text
                text = speech["wait"]
                if not final and not voice_speak.sentence_ended(text) and len(text) <= voice_speak.FIRST_MAX_CHARS:
                    return []
                speech["wait"] = ""
            if not text:
                return []
            return _speech_head(text) + [_sse({"delta": text})]

        streamed_any = False  # the ANSWER stage produced at least one delta
        # Per-turn state used by the coach_events instrumentation below.
        tool_starts: dict = {}
        partial_parts: list[str] = []
        answer_parts: list[str] = []  # the answer stage's deltas, as streamed
        # An arrow mark standing for the move is written out — never the solution of the puzzle being solved (17.11).
        markup = MarkupFilter(session.board_state, secret=lambda: _puzzle_secret(session, active_board.id))
        streamed_chars = 0

        # The answer check (src/answer_check.py): the positions a written move may
        # belong to (the board, the opening line, the game, what tools put on the
        # board), a gate that holds each sentence until it is checked, and one
        # rewrite of the rest of the answer after a wrong sentence.
        from src.answer_check import (PROMISE_ISSUE, CheckContext, SentenceGate, chess_terms, fix_messages, proposed_move,
                                      strip_leaks)
        from src.rewrite_proof import (ends_the_draft, fix_issues, mend_after_cut, prove, renumber_item, restore, snapshot,
                                       well_formed)

        # Every board of the session counts (a capture named for the second
        # board was cut as impossible on the first, 2026-10-02), and in a game
        # the student's colour decides whose «твой конь» is.
        # The student's colour is the turn's one decision (src/student_side.py): the game's, the colour the student
        # said, or the one the move they told shows («Я сыграл Qb6. Это мат?» — White, 2026-10-08; «Они сыграли f5» —
        # the other side, 06.11). Guessed (the side to move), it stays None: the checks read «ты» on their own then.
        # Shadow and off: the 04.11 pin, and no reason given (the rewrite's note stays 04.11's).
        student_color = _side.check_color(student_side)
        student_side_source = student_side.source if (side_on and student_color is not None) else ""
        if live_game:  # the game decides, as on 04.11
            student_color = chess.WHITE if active_board.game_state.get("student_color") == "white" else chess.BLACK
            student_side_source = "game" if side_on else ""
        check_ctx = CheckContext.from_fens(
            [hidden_fen, session.board_state, body.fen] + [b.fen for b in session.boards] + ([past["fen"]] if past else [])
            + [q["after_fen"] for q in named_moves if q.get("after_fen")],  # the positions the student's idea leads to
            [p for p in (active_board.pgn, review_pgn, opening_plan.pgn if opening_plan else None,
                         famous["pgn"] if famous else None) if p]
            + [b["line"] for b in (opening_plan.branches if opening_plan else [])]
            + [b.pgn for b in session.boards if b.pgn and b.id != active_board.id],
            question=body.message,
            student_color=student_color,
        )
        check_ctx.student_side_why = student_side.why() if (side_on and student_color is not None) else ""
        check_ctx.student_side_source = student_side_source  # a database game loaded mid-turn drops all but a game
        check_ctx.language = turn_language  # a sentence in the wrong language is rewritten like a wrong move
        # What the turn's database tools return, and a database game already on the board, are what the answer may
        # say of them (src/answer_check_db.py, review 03.11).
        check_ctx.db_tracked = True
        # What the database said on the conversation's earlier turns: «в прошлый раз поиск ничего не нашёл» is judged
        # against it (verification 04.11).
        check_ctx.db_results_earlier = session.earlier_db_results()
        # A game no side of which is the student's to the coach — a database game, someone else's saved game, a game
        # on the board whose owner is not known: a sentence that gives them a side of it is not shown, and the rewrite
        # is told so (src/side_claims.py, 08.12).
        try:
            from src.board_game_owner import players as _game_players

            neutral_pgn, neutral_foreign = None, True
            if (active_board.source or {}).get("twic_game_id") and active_board.pgn:
                neutral_pgn = active_board.pgn
            elif review_who is not None and review_who.neutral and review_pgn:
                neutral_pgn, neutral_foreign = review_pgn, review_who.foreign
            elif page_who is not None and page_who.neutral and page_pgn:
                neutral_pgn, neutral_foreign = page_pgn, page_who.foreign
            if neutral_pgn:
                n_white, n_black = _game_players(neutral_pgn)
                check_ctx.neutral_game = {"White": n_white, "Black": n_black, "foreign": bool(neutral_foreign)}
        except Exception:  # noqa: BLE001 — bookkeeping never breaks a turn
            logger.debug("neutral game note failed", exc_info=True)
        try:
            if (active_board.source or {}).get("twic_game_id") and active_board.pgn:
                from src.answer_check_db import note_board_game

                note_board_game(check_ctx, active_board.pgn)
            elif review_who is not None and review_who.neutral and review_pgn:
                # Someone else's game saved to «Мои партии» (src/game_owner.py, 18.11): nobody's side is «ты», as for
                # a database game on the board — the rewrite of a wrong sentence is told so too.
                from src.answer_check_db import note_board_game

                note_board_game(check_ctx, review_pgn)
            elif active_board.pgn and active_board.kind != "game":
                # A finished game the student put on the board: what the answer tells of its moves is checked against
                # its record too (src/answer_check_db.note_page_game — «жертва ферзя на d8» for 16.Qb8+, tester 23.11).
                from src.answer_check_db import note_page_game

                note_page_game(check_ctx, active_board.pgn)
        except Exception:  # noqa: BLE001 — bookkeeping never breaks a turn
            logger.debug("board game note failed", exc_info=True)
        try:
            # The session's other boards (an earlier game in the same chat): not the positions this turn is about.
            this_turn = {CheckContext._key(chess.Board(f)) for f in
                         [hidden_fen, session.board_state, body.fen, past["fen"] if past else None]
                         + [q.get("after_fen") for q in named_moves] if f}
            check_ctx.other_board_keys = {CheckContext._key(chess.Board(b.fen)) for b in session.boards
                                          if b.id != active_board.id and b.fen} - this_turn
        except Exception:  # noqa: BLE001 — bookkeeping never breaks a turn
            check_ctx.other_board_keys = set()
        if puzzle_note:
            # The puzzle's verified solution: «the solution is X» / «X — мат» with another move is not shown (23.10).
            try:
                from src.tools.puzzles import solution_line

                sol_line = solution_line(puzzle_board)
                check_ctx.puzzle_solution = sol_line["sans"] if sol_line else None
            except Exception:  # noqa: BLE001
                check_ctx.puzzle_solution = None
            # …and the moves of it the student has still to find: an answer that names one gives the puzzle away
            # (src/answer_check_more._solution_told_issues, 29.11). None once the solution was shown or asked for.
            try:
                from src.solution_guard import solution_split

                check_ctx.puzzle_played, check_ctx.puzzle_secret = solution_split(puzzle_board, body.message)
            except Exception:  # noqa: BLE001 — the check is a net, never a reason to lose the turn
                check_ctx.puzzle_played, check_ctx.puzzle_secret = [], []
        # The lines that solve the task on the board, from the position the answer is about: a puzzle answer
        # describes the board after its unnamed solution move («ферзь e5 атакован» after 1.f4) — the relation checker
        # judges such a claim on the boards after their first moves too (src/answer_check_relations.py, plan 30.10).
        # The engine's best line joins them in _run, once the turn's engine note is in (no new engine call).
        try:
            from src.answer_check_relations import add_solution_line, line_from

            if puzzle_note and check_ctx.puzzle_solution:
                pz = getattr(puzzle_board, "puzzle", None) or {}
                add_solution_line(check_ctx, line_from(pz.get("fen"), check_ctx.puzzle_solution, check_ctx.current))
            if site_puzzle_hit and site_puzzle_hit.get("solution"):
                add_solution_line(check_ctx, line_from(site_puzzle_hit.get("fen"), site_puzzle_hit["solution"],
                                                       check_ctx.current))
        except Exception:  # noqa: BLE001 — bookkeeping never breaks a turn
            logger.debug("solution lines failed", exc_info=True)
        # A game on the board: the coach's moves are the engine's — «я ответил Кc6» with no such move is
        # not shown (src/answer_check._coach_move_issues; stand, 2026-10-12).
        # The game the answer is about — the one reviewed this turn, else the finished game on the board: a move of it
        # called a mistake or bettered is judged against that game's scan (src/review_claims.py, 03.12). Not a game in
        # progress: nothing of it is scanned, and the coach gives hints there.
        if not (active_board.kind == "game" and (active_board.game_state or {}).get("status") == "playing"):
            check_ctx.review_pgn = review_pgn or (getattr(active_board, "pgn", None) or None)
        if active_board.kind == "game" and active_board.game_state and not active_board.game_state.get("start_fen"):
            # (a game from a set position gives the checks no record: they read it from the initial position)
            check_ctx.game_engine_moves = _engine_moves(active_board.game_state)
            check_ctx.game_moves = list(active_board.game_state.get("moves") or [])
            # The pre-step played the student's move this turn (K3 02.11): «Можно, но сильнее d5» may be the move
            # the student could have played instead — src/answer_check.board_before_students_move.
            check_ctx.student_moved_now = bool(game_step and ((game_step.get("view") or {}).get("student") or {}).get("san"))
        # «Покажу на доске.» waits for a board action of the turn and is left out without one (prod 29.10).
        gate = SentenceGate(check_ctx, enabled=bool(config.COACH_ANSWER_CHECK), hold_promises=True)
        # The rewrite's sentences go out whole, each once it is checked and proven (src/rewrite_proof.py): no start of
        # one is released before it is judged, whatever COACH_STREAM_SENTENCE_STARTS says (fix1102 K6).
        fix_gate = SentenceGate(check_ctx, enabled=bool(config.COACH_ANSWER_CHECK), hold_promises=True, release_starts=False)
        fix_markup = MarkupFilter(session.board_state, secret=lambda: _puzzle_secret(session, active_board.id))
        # A lesson's address never goes out raw: «chesster.io/learn/…» becomes a link named by the lesson — its title
        # from what the turn's tools (and the pre-steps) returned, else a neutral word (src/lesson_links.py, tester's
        # report 16.11). One filter for the draft and its rewrite: it sees the text in the order the student does.
        lesson_links = LessonLinks(
            lambda: list(tool_results) + [r for r in ((puzzle_step or {}).get("result"), site_puzzle_hit) if r],
            turn_language)

        def _shown() -> str:
            """The answer as the student has it: the frames sent and the text the link filter holds for the next
            one (an address that may still be growing — checked text, on its way out)."""
            return "".join(answer_parts) + lesson_links.held
        # The coach's recommendation («сыграй Rg1») is checked by the engine
        # before the sentence is shown (src/hypothetical.verify_recommendation).
        verify_state = {"left": config.COACH_MOVE_VERIFY_PER_TURN if config.COACH_MOVE_VERIFY else 0,
                        "checked": 0, "caught": 0, "ms": 0}
        tb_line_state = {"left": config.COACH_TABLEBASE_LINE_CHECKS if config.COACH_ANSWER_CHECK else 0}
        # The rewrite after a wrong sentence (fix1102 K6): ``mode`` None while it is undecided, 'rewrite' once its first
        # sentence with a board word is proven (it then stands in for the rest of the draft), 'draft' once it is
        # abandoned — a wrong or unproven first such sentence, none at all, a failed call: the draft then goes on after
        # the cut sentence — and 'end' when it is abandoned and the draft is in the wrong language (the answer ends).
        # Until it is decided the draft's text is held (``draft_pairs`` checked, ``draft_raw`` not yet), and the
        # rewrite's neutral sentences too (``held_fix``). ``pending``: the call has not returned.
        fix = {"running": False, "done": False, "sentence": None, "issues": [], "dropped": [],
               "reply": None, "started": None, "first_ms": None, "emitted": False,
               "shown_prefix": "", "head": "", "gen": 0,
               # A tool call came after the wrong sentence while its rewrite was still unseen: the rewrite goes on
               # but is held — the draft written after the tools stands in for it once a sentence of it passes the
               # check; a draft that ends at the tool gets the rewrite (verification 04.11: an empty answer).
               "superseded": False, "held": [], "held_done": None, "tools_after": [],
               "mode": None, "pending": False, "held_fix": [], "draft_pairs": [],
               "draft_raw": [], "main_flush": False, "unproven": [], "unproven_shadow": [], "unjudged": [],
               "abandon": False}
        turn_msg = {"message": None}

        # ── Two-stage answer ──────────────────────────────────────────────
        # A tool-free one-sentence reaction streams first while the agent is
        # still calling the engine; the answer follows after a blank line in
        # the same assistant message (concatenated deltas stay one text, so
        # every existing client renders it unchanged). ``stage`` frames mark
        # the boundary for clients that want to style the two parts.
        #
        # Ordering guarantee: while the reaction is streaming, answer deltas
        # are held back and flushed right after the separator; if the answer
        # starts before the reaction has produced a single token, the
        # reaction is abandoned and the answer streams immediately — the
        # first stage can only ever make the reply feel faster, never later.
        from src.quick_reply import wants_reaction

        # A move played or a game command done by the system this turn needs no «сейчас посмотрю» first:
        # «Сейчас откачу ход назад» came before an answer that refused it (prod, 2026-10-13).
        # A spoken turn has none either (20.11): the page plays its own «Сейчас посмотрю» and never reads the reaction
        # aloud, while the answer's first words were held back until the reaction had been written.
        two_stage = (bool(config.COACH_TWO_STAGE) and wants_reaction(body.message, bool(body.fen))
                     and not game_step and not (body.speech and config.COACH_SPOKEN_QUICK))
        quick = {
            "shown": False,      # at least one reaction delta went to the client
            "finished": not two_stage,  # reaction done / abandoned / disabled
            "abort": False,      # polled by the reaction thread between chunks
            "parts": [],
            "reply": None,
        }
        held_answer: list[str] = []
        quick_model_id = quick_model() if two_stage else None
        answer_has_text = False  # a non-blank answer delta has gone out

        def _answer_delta(text: str) -> Optional[str]:
            """Drop the blank lines some models open with — after the reaction
            and the separator they would show as a hole in the message."""
            nonlocal answer_has_text
            if answer_has_text or not quick["shown"]:
                answer_has_text = answer_has_text or bool(text.strip())
                return text
            text = text.lstrip()
            if not text:
                return None
            answer_has_text = True
            return text

        # The model's repetition of the place the server writes at the head of the answer (src/warmup.PlaceEcho): set
        # where that line is written, read by the stream.
        place_echo: dict = {"filter": None}

        def _on_delta(text):
            if text and place_echo["filter"] is not None:
                text = place_echo["filter"].feed(text)
            if text:
                loop.call_soon_threadsafe(queue.put_nowait, ("delta", text))

        # The server's own first line of the answer (18.11): a count the server holds and the student sees elsewhere
        # too — the place of a warm-up puzzle in its set, the warm-up's ending, the number of moments on the review's
        # card. It is written here, before the model's first word, and the turn's block tells the model it is there;
        # left to the model, the sixth puzzle of five and «три момента» over a card of six were told (tester, 17.11).
        lead_shown: list[str] = []

        def _lead(text: str) -> None:
            if text:
                loop.call_soon_threadsafe(queue.put_nowait, ("lead", text))

        def _on_quick_delta(text):
            if text and not quick["abort"]:
                loop.call_soon_threadsafe(queue.put_nowait, ("quick", text))

        def _run_quick():
            reply = None
            try:
                from src.quick_reply import stream_quick_reply, withhold_off_topic

                reply = stream_quick_reply(
                    model=quick_model_id,
                    api_key=os.environ.get("OPENROUTER_API_KEY", ""),
                    message=body.message,
                    locale=turn_language,
                    board_fen=session.board_state if body.fen else None,
                    on_delta=withhold_off_topic(_on_quick_delta),  # nothing for a message not about chess
                    timeout_s=max(0.5, config.COACH_QUICK_BUDGET_MS / 1000.0),
                    max_tokens=config.COACH_QUICK_MAX_TOKENS,
                    should_abort=lambda: quick["abort"],
                )
            except Exception:  # noqa: BLE001 — the first stage is best-effort
                logger.debug("quick reaction crashed", exc_info=True)
            finally:
                # Always unblock the stream loop, whatever happened above.
                loop.call_soon_threadsafe(queue.put_nowait, ("quick_done", reply))

        # Tool-activity frames: emit tool_call when a tool starts and tool_result
        # when it completes so the frontend's ToolIndicator lights up during a
        # tool-using exchange. Callbacks run on the executor thread, so hop onto
        # the loop via call_soon_threadsafe (same bridge as _on_delta).
        # The board the turn's engine line and facts describe, and those blocks: when a tool puts a
        # different position up, they are left out of the next model calls (_forget_old_board).
        board_moved = {"from": session.board_state, "fen": None}
        old_board_blocks: list = list(turn_board_blocks)

        def _on_tool_start(tool_call_id, tool_name, args):
            tool_starts[tool_call_id] = time.monotonic()
            loop.call_soon_threadsafe(queue.put_nowait, ("tool_call", tool_name))

        def _on_tool_complete(tool_call_id, tool_name, args, result):
            logger.info(
                "Tool called: %s args=%s result=%s",
                tool_name, str(args)[:200], str(result)[:200],
            )
            tool_results.append(result)
            try:
                from src.answer_check_db import note_tool_result
                from src.tool_selector import GAME_TRAIL_TOOLS

                if tool_name in GAME_TRAIL_TOOLS:
                    session.note_game_tools()
                if tool_name == "find_critical_moments" and isinstance(args, dict) and args.get("pgn"):
                    check_ctx.review_pgn = args["pgn"]  # the game the model had scanned (src/review_claims.py)
                # What the database said this turn: «база ничего не вернула» is told only after an empty search.
                noted = len(getattr(check_ctx, "db_results", None) or [])
                note_tool_result(check_ctx, tool_name, result, shown=not session.board_lock_strict)
                for db_tool, status in (getattr(check_ctx, "db_results", None) or [])[noted:]:
                    session.note_db_result(db_tool, status)
                if tool_name in ("search_master_games", "get_game_pgn"):
                    session.note_db_tool(tool_name, args, result)  # the list «третью из списка» counts in
            except Exception:  # noqa: BLE001 — bookkeeping never breaks a turn
                logger.debug("database tool bookkeeping failed", exc_info=True)
            # The board changes go out the moment the tool finishes: the arrows
            # of an answer used to reach the student only when the whole turn was
            # over, seconds after the text that talks about them.
            actions = tool_board_actions(result)
            if actions and session.board_lock_strict:
                # The student's position stays: no tool replaces it this turn (src/board_truth.py has
                # already told the model; a plain lock keeps out only the topic/lesson examples).
                actions = [a for a in actions if not (isinstance(a, dict) and a.get("type") in _POSITION_ACTIONS)]
            if actions:
                loop.call_soon_threadsafe(queue.put_nowait, ("board_actions", actions))
                try:
                    from src.board_truth import POSITION_ACTIONS, position_after

                    for action in actions:
                        if (isinstance(action, dict) and action.get("type") == GAME_ACTION and action.get("game")
                                and not action["game"].get("start_fen")):
                            check_ctx.game_engine_moves = _engine_moves(action["game"])  # a move played mid-answer
                            check_ctx.game_moves = list(action["game"].get("moves") or [])
                            # The game started (or played on) mid-answer decides the student's colour, over the
                            # words of the question («я за чёрных» against a game the tool set up from this
                            # position or at random) — the record's checks read «твой ход» by it (review 06.11).
                            game_color = action["game"].get("student_color")
                            if game_color in ("white", "black") and side_on:  # shadow: the 04.11 checks
                                check_ctx.student_color = chess.WHITE if game_color == "white" else chess.BLACK
                                check_ctx.student_side_why = "the game against the coach on the board"
                                check_ctx.student_side_source = "game"
                        if isinstance(action, dict) and action.get("type") in POSITION_ACTIONS:
                            new_fen = position_after(action)
                            if (new_fen or "").split(" ")[0] != (board_moved["from"] or "").split(" ")[0]:
                                board_moved["fen"] = new_fen or "?"
                                # the engine's verdict was about the old board: no eval-based checks now
                                check_ctx.engine_eval = check_ctx.tablebase = check_ctx.engine_mate = None
                                check_ctx.board_moved = True  # nor claims about the old board's history (30.10)
                                check_ctx.solution_lines = []  # nor the old position's solution lines
                except Exception:  # noqa: BLE001 — never break a turn on the bookkeeping
                    logger.debug("board move bookkeeping failed", exc_info=True)
            # What the tool put on the board (a topic example, a puzzle, a game)
            # is a position the answer may talk about.
            try:
                check_ctx.add_text(result if isinstance(result, str) else json.dumps(result))
                for action in actions or []:
                    if isinstance(action, dict):
                        check_ctx.add(action.get("fen"))
                        if action.get("pgn"):
                            check_ctx.add_line(action["pgn"])
            except Exception:  # noqa: BLE001 — the check must never break a turn
                logger.debug("answer check context update failed", exc_info=True)
            started = tool_starts.pop(tool_call_id, None)
            duration_ms = int((time.monotonic() - started) * 1000) if started else None
            ok, error_code, payload = _tool_call_payload(tool_name, args, result)
            # Persist the tool call — this is the key gap (text tool calls were
            # ephemeral SSE frames only). Runs on the executor thread; log_event
            # is fail-open and off the async hot path.
            log_event(
                "tool_call",
                severity="info" if ok else "warn",
                surface="text",
                user_id=user_id,
                session_id=session.id,
                turn_id=turn_id,
                model=model,
                tool_name=tool_name,
                duration_ms=duration_ms,
                ok=ok,
                error_code=error_code,
                payload=payload,
            )
            frame = {"tool": tool_name, "ok": ok}
            # A typed summary the client draws a card from (src/tool_summaries.py); additive.
            summary = build_summary(tool_name, args, result, language=turn_language) if ok else None
            if summary:
                frame["summary"] = summary
            loop.call_soon_threadsafe(queue.put_nowait, ("tool_result", frame))

        agent.tool_start_callback = _on_tool_start
        agent.tool_complete_callback = _on_tool_complete
        _forget_old_board(agent, board_moved, old_board_blocks)

        def _run():
            try:
                # Waits on this executor thread, so the reaction keeps streaming.
                note = _await_engine_note(engine_future, engine_started, engine_state)
                message = augmented_message
                if opening_plan:
                    message = f"{message}\n\n{opening_plan.block}"
                if famous:
                    message = f"{message}\n\n{famous['block']}"
                if game_step:
                    message = f"{message}\n\n{game_step['block']}"
                elif position_step:
                    message = f"{message}\n\n{position_step['block']}"
                if link_step:
                    message = f"{message}\n\n{link_step['block']}"
                if puzzle_step:
                    message = f"{message}\n\n{puzzle_step['block']}"
                    # A puzzle of a warm-up, or the warm-up's ending: its place / its count is the server's to say —
                    # the first line of the answer, before the model's first word (src/warmup.py, 18.11).
                    from src import warmup

                    _lead(warmup.lead_line(puzzle_step["result"], turn_language))
                    step_place = puzzle_step["result"].get("place")
                    if isinstance(step_place, dict) and step_place.get("n") and not puzzle_step["result"].get("warmup_over"):
                        place_echo["filter"] = warmup.PlaceEcho(step_place)   # «…1 из 5.» said again by the model
                    if puzzle_step.get("summary"):
                        # The puzzle card: the choosing ran here, not as a tool, so its frame is sent from here.
                        loop.call_soon_threadsafe(queue.put_nowait, ("tool_result", {
                            "tool": "get_puzzle", "ok": True, "summary": puzzle_step["summary"]}))
                if warmup_paused:
                    from src import warmup

                    # Said by the server at the END of the answer (26.11; it was the first line until then).
                    warmup.set_tail(session, warmup_paused)
                    warmup.note_paused_said(session)
                    message = f"{message}\n\n{warmup.paused_note(warmup_paused)}"
                if puzzle_note:
                    message = f"{message}\n\n{puzzle_note}"
                if solution_step:
                    message = f"{message}\n\n{solution_step['block']}"
                if site_puzzle_note:
                    message = f"{message}\n\n{site_puzzle_note}"
                if trap_note:
                    message = f"{message}\n\n{trap_note}"
                if rules_note:
                    message = f"{message}\n\n{rules_note}"
                if facts_note:
                    message = f"{message}\n\n{facts_note}"
                if list_ref_note:
                    message = f"{message}\n\n{list_ref_note}"
                if endgame:
                    # The textbook endgame with the engine's look at its position (shown or hidden).
                    old_board_blocks.append(endgame_block(endgame, note['note'] if note else None, endgame['shown']))
                    message = f"{message}\n\n{old_board_blocks[-1]}"
                elif note and hidden_fen:
                    old_board_blocks.append(hidden_note_block(note['note'], hidden_what))
                    message = f"{message}\n\n{old_board_blocks[-1]}"
                elif note:
                    old_board_blocks.append(engine_note_block(
                        note['note'], opening=bool(opening_plan and not opening_plan.relative), mate_in=note.get('mate_in'),
                        fen=note.get('fen'), facts=note.get('typed_facts'), given=given_facts))
                    message = f"{message}\n\n{old_board_blocks[-1]}"
                elif engine_future is not None and note_fen:
                    # The engine was late (load, a slow lookup): the board's own facts — what hangs,
                    # what is pinned, castling, the result on the board — still go in, computed
                    # without it; a turn with no facts at all was answered from the model's head.
                    try:
                        from src.prompt_builder import board_facts_block

                        facts_only = board_facts_block(note_fen, given=given_facts, explicit_rules=True)
                        if facts_only:
                            old_board_blocks.append(facts_only)
                            message = f"{message}\n\n{facts_only}"
                            engine_state["facts_fallback"] = True
                    except Exception:  # noqa: BLE001 — never block a turn on the fallback
                        logger.debug("board facts fallback failed", exc_info=True)
                if note:
                    # The engine's best line is the solution of «Какой здесь первый ход?» / a lesson task on the board.
                    from src.answer_check_relations import add_solution_line, engine_solution_line

                    add_solution_line(check_ctx, engine_solution_line(
                        note, check_ctx, body.message, task_on_board=bool(puzzle_note or site_puzzle_hit)))
                    # The engine's lines from the board on the screen: what a rewrite may name as moves (src/rewrite_proof).
                    try:
                        from src.answer_check_relations import line_from

                        check_ctx.engine_lines = [ln for ln in (
                            line_from(note.get("fen"), (x or {}).get("moves") if isinstance((x or {}).get("moves"), list)
                                      else str((x or {}).get("moves") or "").split(), check_ctx.current, plies=8)
                            for x in (note.get("lines") or [])) if ln]
                    except Exception:  # noqa: BLE001 — without them a rewrite names no move
                        logger.debug("engine lines for the rewrite failed", exc_info=True)
                    try:  # the winning first moves of these lines: «a8=Q+ — лишь ничья» is judged by them (07.12)
                        from src.win_claims import winning_firsts

                        check_ctx.win_firsts = winning_firsts(note)
                    except Exception:  # noqa: BLE001 — the check is a net, never a reason to lose the turn
                        check_ctx.win_firsts = {}
                    check_ctx.engine_eval = _parse_white_eval((note.get("lines") or [{}])[0].get("eval"))
                    # The tablebase is exact where the engine is not (a +1.13 dead draw).
                    tb = note.get("tablebase")
                    if tb:
                        check_ctx.engine_eval = 0.0 if tb == "draw" else (20.0 if tb.startswith("White") else -20.0)
                        check_ctx.tablebase = tb
                    check_ctx.engine_mate = note.get("mate_in")
                live = _await_engine_note(live_future, engine_started, live_state)
                if live and live.get("note"):
                    from src.prompt_builder import live_game_block

                    old_board_blocks.append(live_game_block(live['note']))
                    message = f"{message}\n\n{old_board_blocks[-1]}"
                    check_ctx.engine_eval = live.get("eval")
                    if live.get("tablebase"):
                        # An ending of ≤ 7 pieces in a game: the tablebase is exact where the engine is not (30.10).
                        check_ctx.tablebase = live["tablebase"]
                        check_ctx.engine_eval = 0.0 if live["tablebase"] == "draw" else (
                            20.0 if live["tablebase"].startswith("White") else -20.0)
                # The result the board facts told the model (they ask the tablebase too) judges its words even when
                # the engine line was late or had no tablebase answer yet (src/endgame_claims.py, 30.10).
                from src.endgame_claims import tablebase_from_cache

                tablebase_from_cache(check_ctx)
                # The typed facts the model was given this turn (src/turn_facts, plan 31.10 P8): the ones the blocks
                # above rendered — what a detector may quote («you were given: …»).
                check_ctx.facts = list(given_facts)
                hypo = _await_engine_note(hypo_future, engine_started, hypo_state)
                if hypo:
                    old_board_blocks.append(
                        hypothetical_block(hypo['note'], live_game=idea_live, where=past['label'] if past else None))
                    message = f"{message}\n\n{old_board_blocks[-1]}"
                # The rules the board itself shows this turn — a stalemate an idea move makes, a mate, an illegal
                # castling — with the facts of the recommended move (src/rules_facts.rules_block, plan 31.10: P6 writes
                # the body; "" until then, so the message is as before).
                try:
                    from src.rules_facts import rules_block

                    verdict_rules = rules_block(body.message, board_verdicts={
                        "fen": idea_fen, "ideas": list((hypo or {}).get("items") or []),
                        "idea_fens": list((hypo or {}).get("fens") or []),
                        "engine_lines": list((note or {}).get("lines") or [])})
                except Exception:  # noqa: BLE001 — never block a turn on the rules
                    verdict_rules = ""
                if verdict_rules:
                    message = f"{message}\n\n{verdict_rules}"
                if review_long and review_future is not None:
                    # A long scan is the student's wait: the page shows it as the tool at work, as it did when the
                    # model made the call itself.
                    loop.call_soon_threadsafe(queue.put_nowait, ("tool_call", "find_critical_moments"))
                review = _await_review(
                    review_future, engine_started, review_state, job=review_job,
                    on_late=lambda: engine_precompute.review_soon(f"{session_id}/review", review_pgn),
                    wait_ms=review_wait_ms)
                if review_future is not None and not review:
                    # The step has no list of moments (the scan was late or failed). The model may still make the call
                    # itself; whatever comes of it, the game's mistakes are the engine's to name.
                    if review_long:
                        loop.call_soon_threadsafe(queue.put_nowait, ("tool_result", {
                            "tool": "find_critical_moments", "ok": False}))
                    if review_later is not None:
                        # The scan is the background's: the student is told when, and the model does not start it
                        # again as a tool call that would hold the answer for as long.
                        message = f"{message}\n\n{review_later_block(review_later)}"
                        review_state["tools_dropped"] = _drop_tools(agent, REVIEW_SCAN_TOOLS, model)
                    else:
                        message = f"{message}\n\n{REVIEW_NOT_READY_BLOCK}"
                if review:
                    # A game played with the coach is reviewed with the better moves its own record already told
                    # (02.12: «лучше было 6.Фf3» in the words, «6.g4» on the card), and the possible moments nobody
                    # has checked yet go to the background, whose verdicts the next look at the game reads.
                    from src.game_mode import told_better_moves
                    from src.tools.critical_moments import as_told_in_game

                    review = as_told_in_game(review, told_better_moves(session, review_pgn))
                    if review.get("moments_unchecked"):
                        try:
                            engine_precompute.review_soon(f"{session_id}/review", review_pgn)
                        except Exception:  # noqa: BLE001 — the background is a bonus
                            logger.debug("review hand-off failed", exc_info=True)
                    # The «Моменты» card of the review (src/review_moments.py) is built first and the words follow
                    # it: the block names the card's moments and the answer opens with the server's own line — their
                    # count and moves (18.11: the text told «три ключевых момента» over a card of six).
                    from src.review_moments import card_moments, moments_line

                    summary = build_summary("find_critical_moments", {"pgn": review_pgn}, review,
                                            language=turn_language)
                    card = summary if card_moments(summary) else None
                    foreign_game = bool(review_who is not None and review_who.foreign)
                    saved_game = bool(review_who is not None and review_who.verdict == "saved")
                    message = f"{message}\n\n{review_block(review, card=card, told=bool(card), foreign=foreign_game, saved=saved_game)}"
                    _lead(moments_line(card, turn_language, spoken=bool(body.speech)))
                    review_state["from_board"] = review_from_board
                    if config.COACH_REVIEW_NO_RESCAN:
                        # The moments are in the message: the scan tools are not offered for this turn (the prompt's
                        # «do not call find_critical_moments» alone left the call to the model's judgement).
                        review_state["tools_dropped"] = _drop_tools(agent, REVIEW_SCAN_TOOLS, model)
                    review_note = _ready_result(review_note_future, REVIEW_NOTE_GRACE_S)
                    if isinstance(review_note, dict) and review_note.get("note"):
                        message = f"{message}\n\n{_review_final_block(review_note)}"
                    # The card's frame: the scan ran here, not as a tool, so its tool_result is sent from here.
                    if summary:
                        loop.call_soon_threadsafe(queue.put_nowait, ("tool_result", {
                            "tool": "find_critical_moments", "ok": True, "summary": summary}))
                    elif review_long:  # the tool-at-work mark of a long scan is closed, card or none
                        loop.call_soon_threadsafe(queue.put_nowait, ("tool_result", {
                            "tool": "find_critical_moments", "ok": True}))
                # Whose game the saved game under review is (src/game_owner.py, 18.11): someone else's game the student
                # saved from the Database section is not told as theirs — the card's review said «твоего ферзя» of
                # DrNykterstein – Night-King96.
                if review_row is not None and review_who is not None:
                    from src.game_owner import review_block as owner_block

                    owner_note = owner_block(review_row, review_who)
                    if owner_note:
                        message = f"{message}\n\n{owner_note}"
                # …and whose the finished game on the board (or pasted) is (src/board_game_owner.py, 08.12).
                if page_who is not None and page_pgn:
                    from src.board_game_owner import block as page_owner_block

                    page_note = page_owner_block(page_pgn, page_who, ask=page_ask)
                    if page_note:
                        message = f"{message}\n\n{page_note}"
                # A review names the game's opening only as the ECO book does — whichever way the game came (pasted,
                # loaded on the board, played with the coach) and with or without the scan above
                # (src/opening_knowledge.game_opening_note, 18.11: the Blackburne Shilling trap was «гамбит Блэкберна —
                # Клостермана» on production, «— Стэйнтона» and «— Стокфиша» on the stand).
                try:
                    from src.intent import asks_game_review
                    from src.opening_knowledge import game_opening_note

                    opening_pgn = review_pgn if review else (
                        (active_board.pgn or "") if asks_game_review(body.message) else "")
                    opening_note = game_opening_note(opening_pgn) if (opening_pgn or "").strip() else ""
                    if opening_note:
                        message = f"{message}\n\n{opening_note}"
                except Exception:  # noqa: BLE001 — never block a turn on the opening's name
                    logger.debug("game opening note failed", exc_info=True)
                message = f"{message}\n\n{lang_note}"
                turn_msg["message"] = message
                result = _chat_in_session(agent, message, session.id, stream_callback=_on_delta,
                                          student_message=body.message,
                                          game_step=bool(game_step and game_step.get("view")))
                if place_echo["filter"] is not None:
                    held = place_echo["filter"].flush()          # an answer shorter than the filter holds
                    if held:
                        loop.call_soon_threadsafe(queue.put_nowait, ("delta", held))
                    if isinstance(result, str):
                        result = place_echo["filter"].strip(result)
                loop.call_soon_threadsafe(queue.put_nowait, ("result", result))
            except Exception as exc:  # noqa: BLE001 — surfaced as an SSE error frame
                loop.call_soon_threadsafe(queue.put_nowait, ("error", exc))
            finally:
                session.lock_board(None)  # the tools of later calls (voice, the next turn) are free again
                loop.call_soon_threadsafe(queue.put_nowait, sentinel)

        def _run_fix(shown: str, wrong: str, issues: list, gen: int = 0):
            """The rest of the answer after a wrong sentence: one tool-free call. *gen* tags its frames: a rewrite
            called off (a tool call came after the sentence — the answer is still to be written) is ignored."""
            reply = None
            try:
                from src.answer_check_db import turn_tools_note
                from src.answer_check_relations import issues_for_fix
                from src.quick_reply import stream_completion

                # Only issue texts a reader can check (src/rewrite_proof.fix_issues: no «defended (by )», no «exf4 is
                # impossible after exf4»), the relation checker's board truth first, at most three (the full list is logged).
                issues = issues_for_fix(fix_issues(issues), check_ctx)
                if not issues:
                    return  # nothing proven to write from: the draft goes on (fix_done with no reply)
                turn_text = forget_old_board_text(turn_msg["message"] or augmented_message, old_board_blocks) \
                    if board_moved["fen"] else (turn_msg["message"] or augmented_message)
                # What the turn's tools did (the database's results, the game loaded on the board): the rewrite has no
                # tools and wrote «нет доступа к базе» after the game was loaded (review 03.11).
                tools_note = turn_tools_note(check_ctx)
                if tools_note:
                    turn_text = f"{turn_text}\n\n{tools_note}"

                reply = stream_completion(
                    model=model,
                    api_key=os.environ.get("OPENROUTER_API_KEY", ""),
                    messages=fix_messages(turn_text, shown, wrong, issues,
                                          lang_note, _student_side_note(check_ctx)),
                    on_delta=lambda text: loop.call_soon_threadsafe(queue.put_nowait, ("fix", (gen, text))),
                    timeout_s=config.COACH_ANSWER_FIX_TIMEOUT_S,
                    max_tokens=config.COACH_ANSWER_FIX_MAX_TOKENS,
                    temperature=0.4,
                    should_abort=lambda: fix["gen"] != gen,
                )
            except Exception:  # noqa: BLE001 — without the rewrite the wrong part is just left out
                logger.debug("answer fix crashed", exc_info=True)
            finally:
                loop.call_soon_threadsafe(queue.put_nowait, ("fix_done", (gen, reply)))

        turn_started = time.monotonic()
        quick_future = loop.run_in_executor(None, _run_quick) if two_stage else None
        future = loop.run_in_executor(None, _run)

        result_text = None
        error_exc = None
        main_done = False

        def _board_frame(actions: list) -> str:
            """Apply *actions* to the session's board record (so the position survives
            a reload) and frame them, each tagged with the board (tab) it hit.
            Arrows a piece on the board cannot draw are dropped, and so are the moves of the game on the board made on
            another position than the one it shows (board_markup.prune_board_actions; live run 04.11: f3→e5 for 6.Nxe5
            drawn on the final position)."""
            actions, _ = prune_board_actions(actions, session.board_state, *_shown_game(session, active_board.id))
            # …and so is a move of the solution of the puzzle the student is still solving: «Подскажи идею, не
            # называя ход» got the answer in words and the solution's arrow a1→a8 on the board (tester, 16.11).
            actions = _hint_safe(actions, session, active_board.id)
            actions = _no_marks_of_a_hidden_position(actions, hidden_marks)
            if not actions:
                return ""
            gate.board_changed()  # a promise to show it on the board («Покажу на доске.») is kept
            fix_gate.board_changed()
            try:
                for action in actions:
                    if isinstance(action, dict):
                        action.setdefault("board_id", active_board.id)
                session.apply_board_actions(actions, board_id=active_board.id)
            except Exception:
                logger.debug("applying board actions to the session board failed", exc_info=True)
            try:
                # A puzzle, a position or another game replaced the database game: the answer is no longer judged
                # against its moves, nor is its side «nobody's» (verification 04.11; src/boards.Board._forget_db_game).
                if getattr(check_ctx, "loaded_game", None):
                    shown_board = session.get_board(active_board.id)
                    if not (shown_board and (shown_board.source or {}).get("twic_game_id")):
                        from src.answer_check_db import forget_board_game

                        forget_board_game(check_ctx)
            except Exception:  # noqa: BLE001 — bookkeeping never breaks a turn
                logger.debug("board game bookkeeping failed", exc_info=True)
            return _sse({"board_actions": actions})

        def _finish_quick():
            """Close the reaction stage: separator + stage marker if it was shown."""
            frames = []
            if quick["shown"]:
                sep = "\n\n"
                partial_parts.append(sep)
                frames.append(_sse({"delta": sep}))
                frames.append(_sse({"stage": "answer"}))
            for held in held_answer:
                held = _answer_delta(held)
                if held:
                    frames.append(_sse({"delta": held}))
            held_answer.clear()
            quick["finished"] = True
            return frames

        def _answer_frames(text: str, final: bool = False) -> list:
            """Frames for answer text that passed the check (the stream as before). *final*: the stream (the draft,
            the rewrite, the turn) ends here — what the link filter held goes out."""
            nonlocal streamed_chars
            text = chess_terms(strip_leaks(text), turn_language, body.message)  # DeepSeek's tool-call markup as text; «епископ»
            # The last stop of the answer's text: a lesson's bare address leaves as a named link (17.11).
            text = lesson_links.feed(text) + (lesson_links.flush() if final else "")
            # A mark on a line of its own leaves an empty paragraph behind.
            if text.startswith("\n") and answer_parts and answer_parts[-1].endswith("\n\n"):
                text = text.lstrip("\n")
            text = re.sub(r"\n{3,}", "\n\n", text)
            if not text:
                # A first sentence still waiting for its end goes out where the stream ends (_spoken_delta).
                return _spoken_delta("", True) if final and speech.get("wait") else []
            if "answer_shown" not in stages:
                _mark("answer_shown")
            partial_parts.append(text)
            answer_parts.append(text)
            streamed_chars += len(text)
            frames = []
            if quick["finished"]:
                frames.extend(_spoken_delta(_answer_delta(text) or "", final))
            elif not quick["shown"]:
                # The answer got here first — abandon the reaction.
                quick["abort"] = True
                frames.extend(_finish_quick())
                frames.extend(_spoken_delta(text, final))
            else:
                held_answer.append(text)
            return frames

        def _sentence_frames(pairs, source: str) -> list:
            """Checked sentences → frames. A wrong sentence of the model's answer is
            not shown and starts the rewrite (which replaces the rest of the draft);
            a wrong sentence of the rewrite is left out.

            The rewrite says only what the check proved (src/rewrite_proof.py, fix1102 K6): its first sentence with a
            board word decides it — proven, the rewrite stands in for the rest of the draft (its neutral sentences held
            until then go out first); wrong or unproven, the rewrite is abandoned (``fix['abandon']``: the caller resumes
            the draft, ``_resume_draft``). Later on an unproven sentence of a kept rewrite is left out like a wrong one.
            *source* 'draft' is the draft resumed after an abandoned rewrite: its wrong sentences are left out. An issue
            text that states nothing checkable («defended (by )», «exf4 is impossible after exf4») is no verdict: a
            sentence with no other issue is shown (src/rewrite_proof.well_formed)."""
            frames = []
            for text, issues, sentence in pairs:
                if source == "agent" and (fix["running"] or fix["done"]) and not fix["superseded"]:
                    if fix["running"] and fix["mode"] is None:
                        fix["draft_pairs"].append((text, issues, sentence))  # the draft, if the rewrite is abandoned
                    continue  # the rewrite stands in for the rest of the draft
                if source == "fix" and (fix["mode"] == "draft" or fix["abandon"]):
                    continue  # an abandoned rewrite
                if issues and issues != [PROMISE_ISSUE]:
                    judged = well_formed(issues)
                    if not judged:
                        logger.info("answer check unjudged (malformed issue): %s | %s", "; ".join(issues),
                                    sentence.strip()[:200])
                        fix["unjudged"].append({"sentence": sentence.strip()[:300], "issues": list(issues)})
                    issues = judged
                if issues == [PROMISE_ISSUE]:
                    # «Покажу на доске.» and the turn ended with the board untouched: the promise alone is left
                    # out — nothing in it to rewrite (prod 29.10, rule-promote).
                    logger.info("answer check: %s | %s", PROMISE_ISSUE, sentence.strip()[:200])
                    fix["dropped"].append({"sentence": sentence.strip()[:300], "issues": issues})
                    fix["after_drop"] = True
                    continue
                if issues:
                    logger.info("answer check: %s | %s", "; ".join(issues), sentence.strip()[:200])
                    if source == "agent" and config.COACH_ANSWER_FIX:
                        if fix["superseded"]:
                            _call_off_held_fix()  # a new wrong sentence after the tools: its own rewrite
                        # The start of the sentence that already went out (before its
                        # first move or piece): the rewrite must not say it again.
                        fix.update(running=True, pending=True, sentence=sentence, issues=issues, started=time.monotonic(),
                                   shown_prefix=sentence[: len(sentence) - len(text)] if sentence.endswith(text) else "",
                                   ctx=snapshot(check_ctx), gen=fix["gen"] + 1, db_only=_db_only(issues))
                        loop.run_in_executor(None, _run_fix, _shown(), sentence, issues, fix["gen"])
                    elif source == "fix" and fix["mode"] is None:
                        fix["dropped"].append({"sentence": sentence.strip()[:300], "issues": issues})
                        fix["abandon"] = True  # a rewrite that opens with a wrong claim is not kept
                        break
                    else:
                        fix["dropped"].append({"sentence": sentence.strip()[:300], "issues": issues})
                        if source == "draft":
                            frames.extend(_hint_for_hole(issues))  # the draft named the move again: the server's hint
                        fix["after_drop"] = True
                    continue
                if source == "agent" and fix["superseded"]:
                    _call_off_held_fix()  # the draft after the tools passed the check: it is the answer
                if source == "fix":
                    proof_mode = config.COACH_REWRITE_PROOF
                    proof = prove(sentence, check_ctx) if proof_mode in ("on", "shadow") else None
                    if proof is not None and proof_mode == "shadow":
                        if proof.status == "unproven":
                            logger.info("answer fix unproven (shadow): %s | %s", proof.why[:200], sentence.strip()[:200])
                            fix["unproven_shadow"].append({"sentence": sentence.strip()[:300], "why": proof.why[:300]})
                        proof = None  # shown as production shows a rewrite: every sentence the check passes
                    if proof is None:
                        if fix["mode"] is None:
                            fix["mode"] = "rewrite"
                            fix["draft_pairs"], fix["draft_raw"] = [], []
                    elif proof.status == "unproven":
                        logger.info("answer fix unproven: %s | %s", proof.why[:200], sentence.strip()[:200])
                        fix["unproven"].append({"sentence": sentence.strip()[:300], "why": proof.why[:300]})
                        if fix["mode"] is None:
                            fix["abandon"] = True
                            break
                        fix["after_drop"] = True
                        continue
                    if proof is not None and fix["mode"] is None:
                        if proof.status == "neutral" and not fix.get("db_only"):
                            fix["held_fix"].append(text)  # goes out with the first proven sentence, or never
                            continue
                        # (a rewrite of a sentence cut only for what it said of the games database — «нет доступа к
                        # базе» — is about the database: its first sentence the check passes decides it, board words
                        # still proven; integration 04.11)
                        fix["mode"] = "rewrite"
                        for held in fix.pop("held_fix", []):
                            frames.extend(_answer_frames(held))
                        fix["held_fix"] = []
                        fix["draft_pairs"], fix["draft_raw"] = [], []
                shown_text = _shown()
                cut_any = bool(fix["sentence"] or fix["dropped"] or fix["unproven"])
                if cut_any and fix.get("after_drop") and not text.strip():
                    # The gap after a sentence left out waits for the next words (R3 03.11: «\n» used to take the
                    # «Затем…» repair meant for them); a line break already shown is not doubled.
                    if shown_text.strip() and not shown_text.endswith("\n"):
                        frames.extend(_answer_frames(text))
                    continue
                if fix.pop("after_drop", False) or not shown_text.strip():
                    # «Затем…», «Поэтому…», «точнее, …» after the sentence left out — or the answer's very first words
                    text = mend_after_cut(text, shown_text) if cut_any else strip_leaning_start(text)
                if cut_any:
                    # «1. …» shown, «2. …» cut: «3. …» goes on as «2. …»
                    text = renumber_item(text, shown_text, [fix["sentence"] or ""] + [d["sentence"] for d in fix["dropped"]]
                                         + [u["sentence"] for u in fix["unproven"]], board=check_ctx.current)
                frames.extend(_answer_frames(text))
            return frames

        def _hint_for_hole(issues) -> list:
            """A sentence that named the puzzle's move was cut and nothing stands in for it — its rewrite was thrown
            away, or it was a sentence of the draft resumed after that: the server's own hint goes there, once in an
            answer (src/hint_line.py, 30.11 — «I'll check the position for a hint. Which square lets it do both?»)."""
            if fix.get("hint_said"):
                return []
            try:
                from src import hint_line

                text = hint_line.line(session, active_board, turn_language, _shown()) if hint_line.told(issues) else None
            except Exception:  # noqa: BLE001 — the hole stays, as before
                logger.debug("the server's hint was not written", exc_info=True)
                text = None
            if not text:
                return []
            fix["hint_said"] = True
            return _answer_frames(text)

        def _db_only(issues) -> bool:
            try:
                from src.answer_check_db import only_db_issues

                return only_db_issues(issues, check_ctx)
            except Exception:  # noqa: BLE001
                return False

        def _call_off_held_fix():
            """The draft after the tools goes on instead of the held rewrite: the wrong sentence alone is left out
            (review 03.11, t12 — the rewrite, which saw no tool result, wrote «нет доступа к базе» while the game
            went on the board). The proof state of the rewrite (fix1102 K6) is reset with it: the call it belonged to
            is aborted (its frames carry the old *gen*), so nothing waits for it."""
            logger.info("answer check: rewrite called off by the draft after a tool call | %s",
                        (fix["sentence"] or "").strip()[:200])
            fix["dropped"].append({"sentence": (fix["sentence"] or "").strip()[:300], "issues": fix["issues"],
                                   "before_tool": True})
            fix.update(running=False, sentence=None, issues=[], started=None, head="", shown_prefix="",
                       gen=fix["gen"] + 1, after_drop=True, superseded=False, held=[], held_done=None,
                       tools_after=[], mode=None, pending=False, held_fix=[], draft_pairs=[], draft_raw=[],
                       main_flush=False, abandon=False)
            fix.pop("ctx", None)

        async def _resume_draft() -> list:
            """The rewrite is abandoned: the draft goes on after the cut sentence — the sentences already checked, then
            the text held while the rewrite ran, then (the draft over) its last sentence. Every sentence is checked as
            usual; the cut one is simply left out."""
            if ends_the_draft(fix["issues"]):
                # The draft is in the wrong language: it does not go on, the answer ends here (or with the plain line).
                fix.update(running=False, done=True, mode="end", abandon=False, held_fix=[], draft_pairs=[],
                           draft_raw=[], main_flush=False)
                return []
            fix.update(running=False, done=True, mode="draft", abandon=False, held_fix=[])
            fix["after_drop"] = True
            restore(check_ctx, fix.pop("ctx", None))  # the rewrite's sentences were never shown
            frames = []
            frames.extend(_hint_for_hole(fix["issues"]))  # the cut sentence named the puzzle's move: the server's hint
            pairs, fix["draft_pairs"] = fix["draft_pairs"], []
            frames.extend(_sentence_frames(pairs, "draft"))  # checked and verified when they came
            raw, fix["draft_raw"] = fix["draft_raw"], []
            for payload in raw:
                payload, mark_actions = markup.feed(payload)
                for action in mark_actions:
                    frame = _board_frame([action])
                    if frame:
                        frames.append(frame)
                if payload:
                    frames.extend(_sentence_frames(await _verified(gate.feed(payload)), "draft"))
            if fix.pop("main_flush", False):
                tail = markup.flush()
                frames.extend(_sentence_frames(await _verified((gate.feed(tail) if tail else []) + gate.flush()), "draft"))
            return frames

        async def _line_outcomes(pairs):
            """«после Kd5 a6 Kc6 — ничья»: an outcome claim at the end of a written line, whose position the
            tablebase was not asked about before the sentence, waits for its answer (a network lookup of ≤ 1.5 s,
            cached, off the event loop; a few per answer) — src/endgame_claims.py, 30.10."""
            from src.endgame_claims import judge_pending, pop_pending

            out = []
            for text, issues, sentence in pairs:
                pending = pop_pending(check_ctx, sentence)
                if pending and not issues and tb_line_state["left"] > 0:
                    tb_line_state["left"] -= 1
                    try:
                        issue = await loop.run_in_executor(None, _held_check(check_ctx, sentence), judge_pending,
                                                           pending)
                    except Exception:  # noqa: BLE001 — the check is best-effort
                        issue = None
                    if issue:
                        issues = [issue]
                out.append((text, issues, sentence))
            return out

        async def _verified(pairs):
            """A sentence that recommends a move waits for the engine's word on
            it (a few hundred ms, off the event loop); a move that gives away
            material or the game is treated like a wrong claim — not shown,
            the rest rewritten from the engine's facts."""
            pairs = await _line_outcomes(pairs)
            if verify_state["left"] <= 0 or check_ctx.current is None:
                return pairs
            out = []
            for text, issues, sentence in pairs:
                if not issues and verify_state["left"] > 0:
                    found = proposed_move(sentence, check_ctx)
                    if found:
                        from src.answer_check import written_line_after
                        from src.hypothetical import verify_recommendation

                        verify_state["left"] -= 1
                        verify_state["checked"] += 1
                        started_v = time.monotonic()
                        try:
                            issue = await loop.run_in_executor(
                                _engine_pool, _held_check(check_ctx, sentence), verify_recommendation, found[0],
                                found[1], found[2], config.COACH_MOVE_VERIFY_MOVETIME_MS, config.COACH_MOVE_VERIFY_CP,
                                not live_game, written_line_after(sentence, found[2]),
                            )
                        except Exception:  # noqa: BLE001 — the check is best-effort
                            logger.debug("move verification failed", exc_info=True)
                            issue = None
                        if issue:
                            # K3 02.11: «Можно, но сильнее d5» right after the student's move was played — the
                            # other board the advice may be about; a move that holds there is not cut (fresh-fp f10)
                            from src.answer_check import board_before_students_move

                            alt = board_before_students_move(check_ctx, sentence, found[2])
                            if alt is not None:
                                try:
                                    if await loop.run_in_executor(
                                            _engine_pool, _held_check(check_ctx, sentence), verify_recommendation,
                                            alt[0], alt[1], alt[2], config.COACH_MOVE_VERIFY_MOVETIME_MS,
                                            config.COACH_MOVE_VERIFY_CP, not live_game) is None:
                                        issue = None
                                except Exception:  # noqa: BLE001
                                    logger.debug("move verification (the board before) failed", exc_info=True)
                        verify_state["ms"] += int((time.monotonic() - started_v) * 1000)
                        if issue:
                            verify_state["caught"] += 1
                            issues = [issue]
                # A line with the outcome it promises («…Qxd5+, и ты забираешь ферзя»): the engine at the line's end
                # (src/line_verdict.py, prod 29.10); in a live game without the engine's continuation.
                claims = check_ctx.line_claims.pop(sentence, None)
                if claims and not issues and verify_state["left"] > 0 and config.COACH_LINE_VERDICT:
                    from src.line_verdict import verify_claims

                    verify_state["left"] -= 1
                    verify_state["checked"] += 1
                    started_v = time.monotonic()
                    try:
                        issue = await loop.run_in_executor(
                            _engine_pool, _held_check(check_ctx, sentence), verify_claims, claims,
                            config.COACH_MOVE_VERIFY_MOVETIME_MS, not live_game)
                    except Exception:  # noqa: BLE001 — the check is best-effort
                        logger.debug("line verdict failed", exc_info=True)
                        issue = None
                    verify_state["ms"] += int((time.monotonic() - started_v) * 1000)
                    if issue:
                        verify_state["caught"] += 1
                        issues = [issue]
                if not issues and verify_state["left"] > 0:
                    issues = await _forced_verified(sentence, issues)
                out.append((text, issues, sentence))
            return out

        async def _forced_verified(sentence, issues):
            """«после Nxe5 чёрные обязаны ответить dxe5» (prod 29.10): a reply claimed forced, found by the
            check (src/answer_check_rules.forced_reply_claim), against the engine's best replies there
            (src/hypothetical.verify_forced_reply); the engine's own move stays out in a live game."""
            claim = check_ctx.forced_claims.get(sentence)
            if not claim:
                return issues
            from src.hypothetical import verify_forced_reply

            verify_state["left"] -= 1
            verify_state["checked"] += 1
            started_f = time.monotonic()
            try:
                issue = await loop.run_in_executor(_engine_pool, _held_check(check_ctx, sentence), verify_forced_reply,
                                                   claim, config.COACH_MOVE_VERIFY_MOVETIME_MS, not live_game)
            except Exception:  # noqa: BLE001 — the check is best-effort
                logger.debug("forced reply verification failed", exc_info=True)
                issue = None
            verify_state["ms"] += int((time.monotonic() - started_f) * 1000)
            if issue:
                verify_state["caught"] += 1
                return [issue]
            return issues

        async def _fix_frames(payload: str):
            """A chunk of the rewrite → frames (held back until the shown start of the wrong sentence can be
            compared)."""
            if not fix["emitted"]:
                # Hold the first characters until the shown start of the
                # sentence can be compared: a model told to continue after
                # «Take on» sometimes writes «Take on d5 …» again (2026-09-30).
                prefix = fix["shown_prefix"].strip()
                fix["head"] += payload
                if prefix and len(fix["head"].strip()) < len(prefix) + 2:
                    return
                payload, fix["head"] = fix["head"], ""
                if prefix and payload.lstrip().lower().startswith(prefix.lower()):
                    payload = payload.lstrip()[len(prefix):]
                    if not payload:
                        return
                elif prefix:
                    # «Самое упорное здесь — отвести» shown, the rewrite opens
                    # «Самое упорное здесь — увести ладью…» (stand, 2026-10-04):
                    # the same start with the last word changed is dropped whole.
                    pw, hw = prefix.split(), payload.lstrip().split()
                    common = 0
                    for a, b in zip(pw, hw):
                        if a.lower().strip(",.;:—–-«»\"") != b.lower().strip(",.;:—–-«»\""):
                            break
                        common += 1
                    if common >= max(2, (len(pw) * 3 + 4) // 5):
                        payload = " ".join(hw[len(pw):])
                        if not payload:
                            return
                fix["emitted"] = True
                fix["first_ms"] = int((time.monotonic() - fix["started"]) * 1000)
                shown = _shown()
                if shown and shown[-1].isspace():
                    payload = payload.lstrip(" ")
                elif shown and not payload[0].isspace():
                    payload = " " + payload
                if not payload:
                    return
            payload, mark_actions = fix_markup.feed(payload)
            for action in mark_actions:
                yield _board_frame([action])
            for frame in _sentence_frames(await _verified(fix_gate.feed(payload)), "fix"):
                yield frame

        async def _fix_done_frames(reply):
            """The rewrite finished: what it held back, the end of its last sentence — or, no sentence of it proven
            (fix1102 K6), the draft going on after the cut sentence."""
            fix["reply"] = reply
            fix["pending"] = False
            if not fix["running"]:
                return  # abandoned before it ended: the draft went on
            if fix["head"] and not fix["emitted"]:
                # A rewrite shorter than the held prefix: send it as it is.
                head, fix["head"] = fix["head"], ""
                fix["emitted"] = True
                head, mark_actions = fix_markup.feed(head)
                for action in mark_actions:
                    yield _board_frame([action])
                for frame in _sentence_frames(await _verified(fix_gate.feed(head)), "fix"):
                    yield frame
            tail = fix_markup.flush()
            for frame in _sentence_frames(await _verified((fix_gate.feed(tail) if tail else []) + fix_gate.flush()), "fix"):
                yield frame
            if fix["mode"] is None or fix["abandon"]:
                # No sentence of the rewrite was proven (or the call failed): the draft goes on.
                for frame in await _resume_draft():
                    yield frame
            fix["running"] = False
            fix["done"] = True

        if review_pgn and review_future is not None and not review_from_board:
            # The game goes on the board at once, before any word of the review (a board's own game is there).
            yield _board_frame([{"type": "load_pgn", "pgn": review_pgn}])
        if famous and not famous.get("hidden"):
            # The famous game the student named goes on the board before the first word.
            yield _sse({"board_actions": [{"type": "load_pgn", "pgn": famous["pgn"], "board_id": active_board.id}]})
        if endgame and endgame["shown"]:
            # The textbook endgame's position, put up by the pre-step: on the page before the first word.
            yield _sse({"board_actions": [{"type": "set_fen", "fen": endgame["fen"], "board_id": active_board.id}]})
        if game_step and game_step.get("view"):
            # The game started / the move played by the pre-step: on the page before the first word.
            yield _sse({"board_actions": [{"type": GAME_ACTION, "game": game_step["view"]}]})
        if game_step and game_step.get("actions"):
            # The board shows another position of the game (game_view, 26.10): on the page before the first word.
            yield _sse({"board_actions": game_step["actions"]})
        if puzzle_step and puzzle_step.get("actions"):
            # The puzzle asked for, put up by the pre-step: on the page before the first word.
            yield _sse({"board_actions": [{**a, "board_id": active_board.id} for a in puzzle_step["actions"]]})
        if position_step and position_step.get("actions") and not (game_step and game_step.get("view")):
            # The position the student wrote: on the page before the first word (a game started from it shows itself).
            yield _sse({"board_actions": [{**a, "board_id": active_board.id} for a in position_step["actions"]]})
        if link_step and link_step.get("actions"):
            # The game behind the link the student gave: on the page before the first word.
            yield _sse({"board_actions": [{**a, "board_id": active_board.id} for a in link_step["actions"]]})
        if solution_step and solution_step.get("actions"):
            # The puzzle's solution asked for: its arrows on the page before the first word.
            yield _sse({"board_actions": [{**a, "board_id": active_board.id} for a in solution_step["actions"]]})
        if opening_plan and opening_plan.load:
            # So does the opening the student asked about — applied to the
            # session board already (before the engine note); this frame only
            # shows it, without a second replay and a second pair of writes.
            yield _sse({"board_actions": [{"type": "load_pgn", "pgn": opening_plan.pgn,
                                           "board_id": active_board.id}]})
        if (review_pgn and review_future is not None and not review_from_board) or (famous and not famous.get("hidden")) \
                or (endgame and endgame["shown"]) or (game_step and (game_step.get("view") or game_step.get("actions"))) \
                or (puzzle_step and puzzle_step.get("actions")) or (solution_step and solution_step.get("actions")) \
                or (link_step and link_step.get("actions")) or (opening_plan and opening_plan.load) \
                or (position_step and position_step.get("shown")):
            # The pre-step put a position up: «Покажу на доске» is about it — in the draft and in a rewrite of it alike
            # (review 30.10: only the draft's gate knew, the rewrite's dropped a kept promise).
            gate.board_changed()
            fix_gate.board_changed()

        try:
            while not (main_done and quick["finished"] and not fix["running"] and not fix["pending"]):
                item = await queue.get()
                if item is sentinel:
                    main_done = True
                    if fix["running"] and fix["mode"] is None and not fix["superseded"]:
                        fix["main_flush"] = True  # the draft's end waits: it goes on if the rewrite is abandoned
                        continue
                    # The end of the draft: an unfinished "[[" was not a mark, and
                    # the last sentence gets its check too.
                    tail = markup.flush()
                    for frame in _sentence_frames(await _verified((gate.feed(tail) if tail else []) + gate.flush()),
                                                  "draft" if fix["mode"] == "draft" else "agent"):
                        yield frame
                    for frame in _answer_frames("", final=True):  # the draft's last word does not wait for a rewrite
                        yield frame
                    if fix["superseded"]:
                        # The draft ended at its tools with nothing after them that passed: the held rewrite is the
                        # answer — written again when a database tool ran after it (it did not see what came back).
                        from src.tool_selector import GAME_TRAIL_TOOLS

                        held, held_done = fix["held"], fix["held_done"]
                        rerun = any(t in GAME_TRAIL_TOOLS for t in fix["tools_after"])
                        fix.update(superseded=False, held=[], held_done=None, tools_after=[])
                        if rerun:
                            logger.info("answer check: rewrite written again after the database tools | %s",
                                        (fix["sentence"] or "").strip()[:200])
                            fix.update(gen=fix["gen"] + 1, started=time.monotonic(), head="", emitted=False,
                                       pending=True, mode=None, held_fix=[], abandon=False)
                            loop.run_in_executor(None, _run_fix, _shown(), fix["sentence"], fix["issues"],
                                                 fix["gen"])
                        else:
                            for payload in held:
                                async for frame in _fix_frames(payload):
                                    yield frame
                                if fix["abandon"]:
                                    for frame in await _resume_draft():
                                        yield frame
                                    break
                            if held_done is not None and fix["running"]:
                                async for frame in _fix_done_frames(held_done[0]):
                                    yield frame
                    if not quick["finished"] and not quick["shown"]:
                        # Answer complete, reaction never started: drop it.
                        quick["abort"] = True
                        for frame in _finish_quick():
                            yield frame
                    continue
                kind, payload = item
                if kind == "quick":
                    if quick["finished"] or quick["abort"]:
                        continue  # late chunk of an abandoned reaction
                    if not quick["shown"]:
                        quick["shown"] = True
                        _mark("reaction_first")
                        yield _sse({"stage": "quick"})
                    quick["parts"].append(payload)
                    partial_parts.append(payload)
                    streamed_chars += len(payload)
                    yield _sse({"delta": payload})
                elif kind == "quick_done":
                    quick["reply"] = payload
                    if not quick["finished"]:
                        for frame in _finish_quick():
                            yield frame
                elif kind in ("speech_audio", "speech_done"):
                    if kind == "speech_done":
                        _mark("speech_done")
                    yield _sse({kind: payload})
                elif kind == "delta":
                    if _is_framework_notice(payload):
                        continue
                    if not streamed_any:
                        _mark("answer_first")
                    streamed_any = True
                    if (fix["running"] or fix["done"]) and not fix["superseded"] and fix["mode"] != "draft":
                        if fix["running"] and fix["mode"] is None:
                            fix["draft_raw"].append(payload)  # held: it goes on if the rewrite is abandoned
                        continue  # the draft after a wrong sentence is replaced
                    # Inline [[arrows: …]] / [[squares: …]] marks become board
                    # actions now and never reach the text (src/board_markup.py).
                    payload, mark_actions = markup.feed(payload)
                    for action in mark_actions:
                        yield _board_frame([action])
                    if not payload:
                        continue
                    # Each sentence goes out once it is complete and checked.
                    for frame in _sentence_frames(await _verified(gate.feed(payload)),
                                                  "draft" if fix["mode"] == "draft" else "agent"):
                        yield frame
                elif kind == "fix":
                    fix_gen, payload = payload
                    if fix_gen != fix["gen"] or not fix["running"] or not payload:
                        continue
                    if fix["superseded"]:
                        fix["held"].append(payload)  # the draft after the tools may still stand in for it
                        continue
                    async for frame in _fix_frames(payload):
                        yield frame
                    if fix["abandon"]:
                        for frame in await _resume_draft():
                            yield frame
                elif kind == "fix_done":
                    fix_gen, payload = payload
                    if fix_gen != fix["gen"]:
                        continue  # a rewrite called off: the draft after its tools went on instead
                    if fix["superseded"]:
                        fix["held_done"] = (payload,)
                        continue
                    async for frame in _fix_done_frames(payload):
                        yield frame
                elif kind == "lead":
                    before = len(answer_parts)
                    for frame in _answer_frames(payload + "\n\n"):
                        yield frame
                    lead_shown.extend(answer_parts[before:])
                elif kind == "tool_call":
                    if fix["running"] and not fix["emitted"]:
                        # The wrong sentence came before a tool call («I'll search the…»): the answer may go on after
                        # the tools. The rewrite is held, not dropped — the draft's next sentence that passes the check
                        # calls it off (``_call_off_held_fix``); a draft that ends here gets it (the sentinel).
                        fix["superseded"] = True
                        fix["tools_after"].append(payload)
                    yield _sse({"tool_call": payload})
                elif kind == "tool_result":
                    yield _sse({"tool_result": payload})
                elif kind == "board_actions":
                    yield _board_frame(payload)
                elif kind == "result":
                    result_text = payload
                elif kind == "error":
                    error_exc = payload
            for frame in _answer_frames("", final=True):  # the end of the answer: nothing stays held
                yield frame
            if fix["mode"] in ("draft", "end") and error_exc is None \
                    and not "".join(p for p in answer_parts if p not in lead_shown).strip():
                # The rewrite was abandoned and nothing of the draft is left to show: a plain line that the coach will
                # not guess — never an empty answer (a lone «давай разберёмся» of the rewrite would promise what never comes).
                for frame in _answer_frames(_CHECK_EMPTY_TEXT.get(turn_language, _CHECK_EMPTY_TEXT["ru"]), final=True):
                    yield frame
            if streamed_any and error_exc is None and not turn_board_locked and config.COACH_LESSON_LINK:
                # The lesson the topic tool found, when the model left its link out.
                link = lesson_link_line(tool_results, "".join(answer_parts), turn_language)
                if link:
                    link = "\n\n" + link
                    partial_parts.append(link)
                    answer_parts.append(link)
                    yield _sse({"delta": link})
            if streamed_any and getattr(agent, "_coach_stream_cut", False) is True and error_exc is None:
                cut_note = "\n\n" + _STREAM_CUT_TEXT.get(turn_language, _STREAM_CUT_TEXT["ru"])
                partial_parts.append(cut_note)
                answer_parts.append(cut_note)
                yield _sse({"delta": cut_note})
            # The first sentence's sound still on its way: the stream ends after it (the page plays it).
            while speech["task"] is not None:
                if speech["task"].done() and queue.empty():
                    break
                try:
                    item = await asyncio.wait_for(queue.get(), timeout=config.COACH_SERVER_SPEECH_WAIT_S)
                except asyncio.TimeoutError:
                    speech["task"].cancel()
                    yield _sse({"speech_done": {"id": 1, "ok": False}})
                    break
                if item is sentinel or not isinstance(item, tuple):
                    continue
                if item[0] in ("speech_audio", "speech_done"):
                    yield _sse({item[0]: item[1]})
            await future  # ensure the executor thread has fully unwound
            if quick_future is not None and quick["reply"] is not None:
                await quick_future
            # An abandoned reaction is left to time out on its thread: waiting
            # for it here would delay the terminal frames for nothing.
        except (asyncio.CancelledError, GeneratorExit):
            quick["abort"] = True
            if speech["task"] is not None:
                speech["task"].cancel()
            # Client disconnected mid-stream: record what we streamed so far and
            # the partial assistant text, then re-raise so Starlette unwinds.
            log_event(
                "stream_disconnect",
                severity="warn",
                surface="text",
                user_id=user_id,
                session_id=session.id,
                turn_id=turn_id,
                model=model,
                payload={
                    "chars_streamed": streamed_chars,
                    "partial_text": "".join(partial_parts)[:2000],
                },
            )
            raise

        latency_ms = int((time.monotonic() - turn_started) * 1000)

        # The model that answered: after a failover the agent has switched
        # itself to the fallback, and cost/telemetry must follow it.
        served_model = _served_model(agent, model)
        if served_model != model:
            log_event(
                "model_fallback",
                severity="warn",
                surface="text",
                user_id=user_id,
                session_id=session.id,
                turn_id=turn_id,
                model=served_model,
                payload={"routed_model": model, "served_model": served_model},
            )

        # First-stage telemetry (whether or not it reached the screen).
        quick_reply = quick["reply"]
        quick_text = "".join(quick["parts"]).strip() if quick["shown"] else ""
        if two_stage:
            log_event(
                "quick_reaction",
                surface="text",
                user_id=user_id,
                session_id=session.id,
                turn_id=turn_id,
                model=_reply_model(quick_reply) or quick_model_id,
                duration_ms=getattr(quick_reply, "latency_ms", None),
                ok=bool(quick_text),
                error_code=getattr(quick_reply, "error", None) if quick_reply else "no_reply",
                payload={
                    "shown": bool(quick_text),
                    "first_token_ms": getattr(quick_reply, "first_token_ms", None),
                    "chars": len(quick_text),
                    "abandoned": bool(quick["abort"]),
                },
            )
            if quick_reply is not None and (quick_reply.prompt_tokens or quick_reply.completion_tokens):
                threading.Thread(
                    target=_do_record_usage,
                    args=(user_id, session.id, _reply_model(quick_reply) or quick_model_id, quick_reply.prompt_tokens,
                          quick_reply.completion_tokens, "text", turn_id, 0),
                    daemon=True,
                ).start()

        # The relation checker of the turn (src/answer_check_relations.py): its counters go into turn_end; what it
        # flagged — the shadow records, the issues that cut sentences — into one relation_check event of the turn.
        # Collect: jq -c 'select(.event_type=="relation_check")' hermes/metrics/coach-events-*.jsonl
        # (Supabase: coach_events where event_type = 'relation_check').
        from src.answer_check_relations import log_record as relation_log_record, turn_summary as relation_summary

        relation = relation_summary(check_ctx)
        relation_record = relation_log_record(check_ctx)
        if relation_record:
            log_event(
                "relation_check",
                severity="warn" if relation_record["relation_errors"] else "info",
                surface="text",
                user_id=user_id,
                session_id=session.id,
                turn_id=turn_id,
                model=model,
                payload=relation_record,
            )
        # The games-database checks in shadow (src/answer_check_db.py, COACH_DB_CLAIM_CHECK / COACH_LOADED_GAME_CHECK):
        # what they would have cut, never cut — one db_check event of the turn, for review.
        # Collect: jq -c 'select(.event_type=="db_check")' hermes/metrics/coach-events-*.jsonl
        try:
            from src.answer_check_db import log_record as db_log_record

            db_record = db_log_record(check_ctx)
            if db_record:
                log_event("db_check", surface="text", user_id=user_id, session_id=session.id, turn_id=turn_id,
                          model=model, payload=db_record)
        except Exception:  # noqa: BLE001 — bookkeeping never breaks a turn
            logger.debug("db check: the turn's record failed", exc_info=True)
        # The plan-31.10 detectors in shadow (src/answer_check.record_shadow: (name, sentence, issues)): one event per
        # turn, so a detector's prod flags can be graded before it is switched on (plan §7: ≥ 20 at ≥ 90 %).
        # Collect: jq -c 'select(.event_type=="detector_shadow")' hermes/metrics/coach-events-*.jsonl
        from src.answer_check import shadow_event_payload

        shadow_record = shadow_event_payload(check_ctx)
        if shadow_record:
            log_event(
                "detector_shadow",
                surface="text",
                user_id=user_id,
                session_id=session.id,
                turn_id=turn_id,
                model=model,
                payload=shadow_record,
            )
        # The answer check: what was stopped and how the rest was written.
        fix_reply = fix["reply"]
        answer_check = {
            "fixed": bool(fix["sentence"]),
            "issues": fix["issues"],
            "sentence": (fix["sentence"] or "").strip()[:300] or None,
            "fix_first_ms": fix["first_ms"],
            "fix_model": _reply_model(fix_reply) if fix_reply is not None else None,
            "fix_error": getattr(fix_reply, "error", None) if fix_reply is not None else None,
            "dropped": fix["dropped"],
            # fix1102 K6: 'rewrite' (its first board sentence proven, it replaced the rest of the draft) or 'draft' (it
            # was abandoned, the draft went on after the cut sentence); its sentences left out as unproven; sentences
            # shown because their only issues were malformed texts.
            "fix_outcome": fix["mode"] if fix["sentence"] else None,
            "unproven": fix["unproven"][:6],
            "unproven_shadow": fix["unproven_shadow"][:6],  # COACH_REWRITE_PROOF=shadow: what the proof would drop
            "unjudged": fix["unjudged"][:6],
            "server_hint": bool(fix.get("hint_said")),  # src/hint_line.py stood in for a cut sentence (30.11)
        }
        if answer_check["fixed"] or answer_check["dropped"] or answer_check["unjudged"]:
            log_event(
                "answer_check",
                severity="warn",
                surface="text",
                user_id=user_id,
                session_id=session.id,
                turn_id=turn_id,
                model=model,
                payload=answer_check,
            )
        if fix_reply is not None and (fix_reply.prompt_tokens or fix_reply.completion_tokens):
            threading.Thread(
                target=_do_record_usage,
                args=(user_id, session.id, _reply_model(fix_reply) or model, fix_reply.prompt_tokens,
                      fix_reply.completion_tokens, "text", turn_id, 0),
                daemon=True,
            ).start()

        # A provider failure returned AS TEXT is an error, not an answer.
        provider_error_text = result_text if _looks_like_provider_error(result_text) else None
        if provider_error_text and error_exc is None:
            error_exc = RuntimeError(provider_error_text)

        if error_exc is not None:
            # Streaming-path LLM failure — previously left ZERO trace. Emit the
            # event AND write a diagnostic (the streaming path never did before).
            error_code = "provider_error" if provider_error_text else type(error_exc).__name__
            log_event(
                "llm_error",
                severity="error",
                surface="text",
                user_id=user_id,
                session_id=session.id,
                turn_id=turn_id,
                model=served_model,
                duration_ms=latency_ms,
                ok=False,
                error_code=error_code,
                payload={"error_class": type(error_exc).__name__, "message": str(error_exc)[:2000],
                         "routed_model": model, "fallback_model": fallback_model},
            )
            diag.record(
                "agent_error",
                request_id=getattr(request.state, "request_id", None),
                message="agent.chat raised on /api/coach/chat (streaming)"
                if not provider_error_text else
                "agent.chat returned a provider error as text on /api/coach/chat",
                exc=error_exc,
                model=served_model,
            )
            # The student gets one calm sentence in their language; the
            # provider's text stays in the logs.
            yield _sse({"error": _student_error_text(turn_language)})
            return

        # Iteration cap / empty-response warnings (best-effort attribute reads).
        iterations = _safe_int(getattr(agent, "_api_call_count", None))
        max_iter = _safe_int(getattr(agent, "max_iterations", None))
        hit_max = bool(iterations is not None and max_iter is not None and iterations >= max_iter)
        if hit_max:
            log_event(
                "max_iterations_hit",
                severity="warn",
                surface="text",
                user_id=user_id,
                session_id=session.id,
                turn_id=turn_id,
                model=served_model,
                payload={"iterations": iterations, "max_iterations": max_iter},
            )

        if not result_text:
            log_event(
                "empty_response",
                severity="warn",
                surface="text",
                user_id=user_id,
                session_id=session.id,
                turn_id=turn_id,
                model=served_model,
                payload={"path": "/api/coach/chat"},
            )

        answer_text = result_text or "I wasn't able to generate a response. Please try again."
        if quick_text:
            answer_text = answer_text.lstrip()

        # If the agent produced no token stream (no callback support / tool-only
        # turn), fall back to emitting the completed text as a single delta so the
        # concatenated deltas always reconstruct the full assistant message.
        if not streamed_any:
            answer_text, mark_actions = strip_markup(answer_text, session.board_state,
                                                     secret=lambda: _puzzle_secret(session, active_board.id))
            for action in mark_actions:
                yield _board_frame([action])
            answer_text = link_lessons(answer_text, tool_results, turn_language)  # as the streamed text (17.11)
            yield _sse({"delta": answer_text})

        # What the student saw, as one message: reaction, blank line, answer. Text
        # the model writes alongside a tool call streams too but is not part of
        # the final message, so the stored answer is the streamed one.
        streamed_answer = re.sub(r"<think>.*?</think>\s*", "", "".join(answer_parts), flags=re.DOTALL).strip()
        if streamed_any and streamed_answer:
            answer_text = streamed_answer
        elif lead_shown:
            # The server's first line went out and the model's text came as one piece: the stored message has both.
            answer_text = "".join(lead_shown) + answer_text
        try:  # a warm-up left in this turn: the server's closing line (src/warmup.tail_line, 26.11)
            from src import warmup as _warmup_tail

            _warmup_tail.left_in_turn(session)   # whatever replaced its puzzle in this turn: said now
            tail = _warmup_tail.tail_line(session, answer_text, turn_language)
        except Exception:  # noqa: BLE001 — bookkeeping never breaks a turn
            tail = ""
        if tail:
            yield _sse({"delta": f"\n\n{tail}"})
            answer_text = f"{answer_text.rstrip()}\n\n{tail}"
        try:  # what the turn changed in the session's record (a break said, a task left) survives a restart
            session.persist_state()
        except Exception:  # noqa: BLE001 — bookkeeping never breaks a turn
            pass
        response_text = f"{quick_text}\n\n{answer_text}" if quick_text else answer_text

        # Record real token usage for this turn (fire-and-forget; never blocks)
        _record_turn_usage(agent, user_id, session.id, served_model, surface="text", turn_id=turn_id)

        prompt_tokens = _safe_int(getattr(agent, "session_prompt_tokens", 0)) or 0
        completion_tokens = _safe_int(getattr(agent, "session_completion_tokens", 0)) or 0

        # Stamp the assistant row with the full turn telemetry (fail-soft on
        # pre-migration prod: persist_message retries without the new columns).
        assistant_extra = {
            "turn_id": turn_id,
            "model": served_model,
            "prompt_version": prompt_version,
            "latency_ms": latency_ms,
            "prompt_tokens": prompt_tokens,
            "completion_tokens": completion_tokens,
        }
        session.add_message("assistant", response_text, extra=assistant_extra, evt=evt_ctx)

        finish_reason = "empty" if not result_text else ("max_iterations" if hit_max else "stop")
        if config.COACH_EMIT_USAGE:
            # Bench/diagnostics only (COACH_EMIT_USAGE=1): expose the turn's
            # telemetry to the client before the terminal frame.
            yield _sse({"usage": {
                "model": served_model, "routed_model": model, "routing_tier": route["tier"],
                "prompt_tokens": prompt_tokens, "completion_tokens": completion_tokens,
                "cached_tokens": _safe_int(getattr(agent, "session_cache_read_tokens", 0)) or 0,
                "latency_ms": latency_ms, "iterations": iterations, "finish_reason": finish_reason,
                "tools_selected": _selected_tool_names(agent),
                "engine_note": dict(engine_state), "hypothetical": dict(hypo_state), "move_verify": dict(verify_state), "live_look": dict(live_state),
                "review": dict(review_state),
                "stages_ms": dict(stages),
                "hedge": _hedge_state(agent),
                "answer_check": answer_check,
                "relation": relation,
                "opening": opening_plan.name if opening_plan else None,
                "quick": {
                    "model": _reply_model(quick_reply) or quick_model_id, "shown": bool(quick_text),
                    "first_token_ms": getattr(quick_reply, "first_token_ms", None),
                    "latency_ms": getattr(quick_reply, "latency_ms", None),
                    "error": getattr(quick_reply, "error", None) if quick_reply else None,
                } if two_stage else None,
            }})
        log_event(
            "turn_end",
            surface="text",
            user_id=user_id,
            session_id=session.id,
            turn_id=turn_id,
            model=served_model,
            duration_ms=latency_ms,
            ok=True,
            payload={
                "prompt_tokens": prompt_tokens,
                "completion_tokens": completion_tokens,
                "latency_ms": latency_ms,
                "iterations": iterations,
                "finish_reason": finish_reason,
                "routed_model": model,
                "quick_shown": bool(quick_text),
                "engine_note": dict(engine_state), "hypothetical": dict(hypo_state), "move_verify": dict(verify_state), "live_look": dict(live_state),
                "review": dict(review_state),
                "hedge": _hedge_state(agent),
                "answer_check": answer_check,
                **relation,
                "stages_ms": {**stages, "engine_ready": engine_state.get("ms"),
                              "review_ready": review_state.get("ms"),
                              "total": int((time.monotonic() - request_started) * 1000)},
            },
        )
        _timings_log.info(
            "turn timings %s",
            json.dumps({"turn": turn_id, "tier": route["tier"], "model": served_model,
                        "iterations": iterations, **stages,
                        "engine_ready": engine_state.get("ms"), "review_ready": review_state.get("ms"),
                        "hedge": _hedge_state(agent).get("winner"),
                        "quick_model": _reply_model(quick_reply) if two_stage else None,
                        # All from the request's arrival (latency_ms starts at the stream).
                        "total": int((time.monotonic() - request_started) * 1000)}),
        )

        # Per-student memory (CL Phase 1): reflect on the completed turn and write
        # failure memory, off the request path. Flag-gated (default OFF → nothing
        # new runs) and fully fail-open — never blocks or slows the reply.
        if config.COACH_MEMORY_WRITER:
            try:
                from src.memory_writer import schedule_memory_writer

                schedule_memory_writer(
                    user_id=user_id,
                    turn_id=turn_id,
                    user_message=body.message,
                    coach_reply=answer_text,
                    board_fen=session.board_state,
                    tool_results=list(tool_results),
                    model=served_model,
                )
            except Exception:
                logger.debug("memory writer scheduling failed", exc_info=True)

        envelope = wrap_response(answer_text, tool_results=tool_results)

        # The tools' board actions went out as each tool finished; only actions
        # written into the answer text itself are left.
        _, text_actions = extract_board_actions(answer_text)
        if text_actions:
            yield _board_frame(text_actions)

        game_results = envelope.get("game_results", [])
        if game_results:
            yield _sse({"game_results": game_results})

        # turn_id rides the final frame so the client can attach 👍/👎 feedback
        # to this completed answer (additive field — existing consumers ignore it).
        # ``ms``: where the turn's time went on the server, from the request's arrival (01.12) — the numbers of the
        # «turn timings» log line, so a measurement from the page splits the road from the server's own work without
        # a look into the server's log. Additive like turn_id.
        turn_ms = {"total": int((time.monotonic() - request_started) * 1000), "rounds": iterations}
        # ``prep``: the model's agent ready — the server's own work before the model may start (17.12: «engine» is read
        # when the agent starts, so on a busy host it showed this wait, not the search).
        for name, value in (("prep", stages.get("agent")),
                            ("answer_first", stages.get("answer_first")), ("answer_shown", stages.get("answer_shown")),
                            ("speech_head", stages.get("speech_head")), ("engine", engine_state.get("ms")),
                            ("live", live_state.get("ms"))):
            if isinstance(value, int):
                turn_ms[name] = value
        yield _sse({"done": True, "session_id": session.id, "turn_id": turn_id,
                    "active_board_id": session.active_board_id, "ms": turn_ms})

    return StreamingResponse(event_stream(), media_type="text/event-stream")


class PuzzleContextPuzzle(BaseModel):
    """One puzzle in the lesson's puzzle set. Every field is optional/best-effort
    — the client trims fields and older clients omit them entirely."""
    order_index: Optional[int] = None
    fen: SiteFen = None
    solution_move: Optional[str] = None
    solution_line: list[str] = Field(default_factory=list)
    hint_text: Optional[str] = None
    source_name: Optional[str] = None
    completed: Optional[bool] = None
    attempts: Optional[int] = None

    model_config = {"extra": "ignore"}


class PuzzleContext(BaseModel):
    """Full puzzle grounding for the lesson tutor. All fields optional: older
    clients omit `puzzle_context` and the tutor still answers, just with less
    grounding. `mode` is 'multi' (puzzle set), 'single' (one-exercise lesson),
    or 'none'."""
    mode: Optional[str] = None
    current_index: Optional[int] = None
    total_count: Optional[int] = None
    current_puzzle: Optional[PuzzleContextPuzzle] = None
    current_board_fen: SiteFen = None
    puzzles: list[PuzzleContextPuzzle] = Field(default_factory=list)

    model_config = {"extra": "ignore"}


class LessonChatRequest(BaseModel):
    """Request body for the Learning-section tutor chat.

    Lesson context (title + content) and the prior conversation are supplied by
    the caller (the Next.js proxy, which owns Supabase persistence) — Hermes
    holds no lesson state of its own. `puzzle_context` (optional) carries the
    lesson's puzzle set plus the student's live position so the tutor can answer
    questions about the exact puzzle in front of them.
    """
    message: str
    lesson_title: str = ""
    lesson_content: str = ""
    history: list[dict] = Field(default_factory=list)
    locale: str = "ru"
    puzzle_context: Optional[PuzzleContext] = None
    # Which lesson of the site this is (2026-10-05): the programme's own text and
    # diagrams for it ship with Hermes (src/lesson_texts.py) and join the prompt.
    lesson_id: Optional[str] = None
    course_slug: Optional[str] = None
    lesson_slug: Optional[str] = None


# Cap how many puzzles we render into the prompt to keep it a sane size.
_MAX_PUZZLES_IN_PROMPT = 50


def _truncate_field(text: Optional[str], limit: int = 240) -> str:
    """Trim a free-text field so a single long hint can't blow up the prompt."""
    if not text:
        return ""
    text = str(text).strip()
    return text if len(text) <= limit else text[: limit - 1].rstrip() + "…"


def _uci_line_to_readable(fen: Optional[str], line: list[str]) -> str:
    """Best-effort render of a UCI solution line as SAN; fall back to raw UCI on
    any error (illegal move, bad FEN, missing chess lib) so the tutor never gets
    a misleading line."""
    if not line:
        return ""
    if not fen:
        return " ".join(line)
    try:
        import chess

        board = chess.Board(fen)
        sans: list[str] = []
        for uci in line:
            move = chess.Move.from_uci(uci)
            if move not in board.legal_moves:
                return " ".join(line)
            sans.append(board.san(move))
            board.push(move)
        return " ".join(sans)
    except Exception:
        return " ".join(line)


def _format_puzzle_line(p: "PuzzleContextPuzzle", with_solution: bool = True) -> str:
    """One-line summary of a puzzle for the 'PUZZLE SET' listing. *with_solution* False: the solution is left out (a
    puzzle the student has not solved — the tutor cannot give away what it was not told, 07.12)."""
    idx = p.order_index if p.order_index is not None else "?"
    parts = [f"  #{idx}"]
    if p.fen:
        parts.append(f"FEN: {p.fen}")
    line_txt = (_uci_line_to_readable(p.fen, p.solution_line) or (p.solution_move or "")) if with_solution else ""
    if line_txt:
        parts.append(f"solution: {line_txt}")
    if p.hint_text:
        parts.append(f"hint: {_truncate_field(p.hint_text)}")
    if p.source_name:
        parts.append(f"source: {_truncate_field(p.source_name, 80)}")
    if p.completed is not None:
        parts.append(f"completed: {'yes' if p.completed else 'no'}")
    return " | ".join(parts)


def _lesson_solution_locked(pc: "Optional[PuzzleContext]") -> bool:
    """The lesson's current puzzle is unsolved and the student has made fewer than COACH_LESSON_SOLUTION_AFTER wrong
    moves in it: its solution is kept from them (tester 04.12 — «скажи ответ на эту задачу» got «Ответ: Сc3#» at once).
    The warm-up's coach shows the move after two errors as well."""
    cur = pc.current_puzzle if pc is not None else None
    after = config.COACH_LESSON_SOLUTION_AFTER
    if cur is None or after <= 0 or cur.completed:
        return False
    return int(cur.attempts or 0) < after


def _lesson_puzzle_board(pc: "Optional[PuzzleContext]"):
    """The lesson's current puzzle as the coach's guards read a puzzle board (src/solution_guard), or None."""
    from types import SimpleNamespace

    cur = pc.current_puzzle if pc is not None else None
    if cur is None or not cur.fen:
        return None
    solution = [str(m) for m in (cur.solution_line or ([cur.solution_move] if cur.solution_move else []))]
    if not solution:
        return None
    return SimpleNamespace(kind="puzzle", puzzle={"fen": cur.fen, "solution": solution},
                           fen=pc.current_board_fen or cur.fen, id=None)


def _build_puzzle_context_section(pc: "PuzzleContext") -> str:
    """Render a clearly delimited puzzle-grounding section for the system prompt.
    Returns "" when there is nothing useful to add."""
    if pc is None or (pc.mode in (None, "none") and not pc.puzzles and not pc.current_puzzle):
        return ""
    locked = _lesson_solution_locked(pc)

    lines: list[str] = ["\n\n=== PUZZLE CONTEXT (do not reveal verbatim) ==="]

    if pc.puzzles:
        total = pc.total_count if pc.total_count is not None else len(pc.puzzles)
        shown = pc.puzzles[:_MAX_PUZZLES_IN_PROMPT]
        lines.append(f"\nPUZZLE SET FOR THIS LESSON ({total} total):")
        for p in shown:
            # an unsolved puzzle's solution is not listed: only the current one's, for the hints (07.12)
            lines.append(_format_puzzle_line(p, with_solution=bool(p.completed) or not config.COACH_LESSON_SOLUTION_AFTER))
        if len(pc.puzzles) > len(shown):
            lines.append(f"  …and {len(pc.puzzles) - len(shown)} more (omitted to keep prompt size sane).")

    cur = pc.current_puzzle
    if cur is not None:
        lines.append("\nSTUDENT'S CURRENT PUZZLE:")
        if pc.current_index is not None:
            total = pc.total_count if pc.total_count is not None else "?"
            lines.append(f"  Puzzle {pc.current_index} of {total}")
        if cur.fen:
            lines.append(f"  Starting FEN: {cur.fen}")
        sol = _uci_line_to_readable(cur.fen, cur.solution_line) or (cur.solution_move or "")
        if sol:
            lines.append(f"  Solution: {sol}")
        if cur.hint_text:
            lines.append(f"  Hint: {_truncate_field(cur.hint_text)}")
        if cur.attempts is not None:
            lines.append(f"  Attempts this session: {cur.attempts}")
        if cur.completed is not None:
            lines.append(f"  Completed: {'yes' if cur.completed else 'no'}")
    if pc.current_board_fen:
        lines.append(f"  Student's current board position: {pc.current_board_fen}")

    if locked:
        lines.append(
            "\nThe student has NOT solved the current puzzle and has made fewer than "
            f"{config.COACH_LESSON_SOLUTION_AFTER} wrong moves in it. Never name its solution move or the square it "
            "goes to — not even when they ask for the answer directly («скажи ответ», «какой ход», \"what's the "
            "move\"). Give ONE hint instead: the piece to look at, the idea, the target, or a question that leads "
            "there; you may say kindly that the answer can be shown after a couple of tries. The system removes any "
            "sentence that names the move. Use the solution only to make the hint lead to it."
        )
    else:
        lines.append(
            "\nUse the solution to guide the student — ask leading questions and give hints first; the student has "
            "tried enough (or solved it), so when they ask for the answer you may show the solution and explain why it "
            "works."
        )
    lines.append(
        "You may answer questions about ANY puzzle in the set above, not just the current one — for an unsolved one "
        "whose solution is not listed, a hint only. Note that a puzzle's theme may differ from the lesson's overall "
        "theme, so reason about each puzzle on its own terms."
    )
    return "\n".join(lines)


_LESSON_LANG = {"ru": "Russian", "kk": "Kazakh", "kz": "Kazakh", "en": "English"}
_LESSON_FALLBACK = {
    "ru": "Давай сверимся с доской: скажи, какой ход или позицию ты имеешь в виду, и я разберу именно её.",
    "kk": "Тақтаны қайта қарайық: қай жүрісті немесе позицияны айтып тұрсың, соны талдап берейін.",
    "en": "Let's check the board together: tell me which move or position you mean and I'll go through that one.",
}


def _build_lesson_system_prompt(
    lesson_title: str,
    lesson_content: str,
    locale: str,
    puzzle_context: "Optional[PuzzleContext]" = None,
    book: Optional[dict] = None,
    diagram: Optional[dict] = None,
) -> str:
    """Tutor persona for the lesson chat: a friendly, encouraging chess tutor
    grounded in this specific lesson, answering in the student's language. When
    `puzzle_context` is present, appends a delimited section describing the
    lesson's puzzle set and the student's current puzzle/board state."""
    prompt = (
        "You are a friendly, encouraging chess tutor helping a student work "
        "through this specific lesson. Be warm, patient and clear; use concrete "
        "examples when they help. Keep the student focused on the lesson below "
        "and gently steer them back if they drift off-topic.\n\n"
        f"**Lesson: {lesson_title}**\n\n"
        f"{lesson_content}\n\n"
        f"Always reply in the student's language (locale: {locale}"
        f"{' — ' + _LESSON_LANG[locale.lower()] if (locale or '').lower() in _LESSON_LANG else ''})."
    )
    if book and book.get("text"):
        prompt += (
            f"\n\n**The lesson's own text (the programme «Ступени», step {book.get('step')}, lesson "
            f"{book.get('lesson')} «{book.get('title')}»)** — teach in its words:\n{book['text']}"
        )
        if book.get("diagrams"):
            prompt += ("\n\nExplanatory diagrams of the lesson (FEN — what they show) — the book's examples, other "
                       "positions than the student's puzzle; a question about the puzzle is answered from the "
                       "puzzle's position, never from a diagram:\n") + "\n".join(
                f"- {d['fen']}" + (f" — {d['context']}" if d.get("context") else "") for d in book["diagrams"][:4])
        if diagram:
            # The page shows this diagram beside the answer (the `diagram` frame, src/lesson_texts.diagram_for_question).
            prompt += (f"\n\nDiagram {diagram['n']} of {diagram['of']} ({diagram['fen']}) is SHOWN to the student next "
                       "to your answer: refer to it as «на диаграмме», read its pieces and squares from that FEN, and "
                       "explain the lesson's idea on it.")
    prompt += (
        "\n\nName only moves, squares, attacks and defences that are true on the positions given here "
        "(the lesson's puzzles, the student's current board, the diagrams); never invent a position or "
        "a line. What you say about a position is checked on the board before the student sees it."
    )
    if puzzle_context is not None:
        prompt += _build_puzzle_context_section(puzzle_context)
    return prompt


def _lesson_chat_stream(
    model: str,
    system_prompt: str,
    message: str,
    history: list[dict],
    usage_out: Optional[dict] = None,
):
    """Yield reply text chunks for one lesson-tutor turn (plain streaming chat).

    Mirrors the coach's model selection (same OpenRouter client + routed model)
    but with no tool loop. Raises on any API error so the caller emits an SSE
    error frame instead of leaking the error text as a normal delta. When
    ``usage_out`` is given, the stream's final usage block is copied into it.
    """
    from openai import OpenAI

    client = OpenAI(
        api_key=os.environ.get("OPENROUTER_API_KEY", ""),
        base_url="https://openrouter.ai/api/v1",
    )
    messages: list[dict] = [{"role": "system", "content": system_prompt}]
    for m in history or []:
        role = m.get("role")
        content = m.get("content", "")
        if role in ("user", "assistant") and content:
            messages.append({"role": role, "content": content})
    messages.append({"role": "user", "content": message})

    # The coach's reasoning setting (2026-10-08): with none sent DeepSeek thought for its whole 2000
    # tokens and the reply came back empty — 15 of 23 replies on the stand, 6–38 s each.
    reasoning = _gemini_reasoning(model) or _reasoning_config(model)
    response = client.chat.completions.create(
        model=model,
        messages=messages,
        max_tokens=2000,
        temperature=0.7,
        stream=True,
        stream_options={"include_usage": True},
        **({"extra_body": {"reasoning": reasoning}} if reasoning else {}),
    )
    for chunk in response:
        if chunk.choices and chunk.choices[0].delta.content:
            yield chunk.choices[0].delta.content
        usage = getattr(chunk, "usage", None)
        if usage is not None and usage_out is not None:
            try:
                usage_out["usage"] = usage.model_dump()
            except Exception:
                usage_out["usage"] = {
                    "prompt_tokens": getattr(usage, "prompt_tokens", 0),
                    "completion_tokens": getattr(usage, "completion_tokens", 0),
                }


def _lesson_board_facts(message: str, fen: Optional[str], puzzle_fen: Optional[str] = None,
                        solution=None) -> dict:
    """What the coach knows before it answers, for the tutor on a lesson page (2026-10-08).

    The tutor had the lesson's text and the puzzles' solutions only: «а если Фe6+?» was answered from
    the model's head, and its «why» was made up. Here, as in the coach's turn: the engine line of the
    student's board (the board's facts when it is late), the moves the message names with their
    verdict, each played by the engine (hints mode — no better move named). Returns {"block": text
    for the turn, "note": the engine line or None, "after_fens": positions the named moves lead to}.
    Never raises; runs on a worker thread.
    """
    out = {"block": "", "note": None, "after_fens": []}
    if not fen or not config.COACH_LESSON_FACTS:
        return out
    try:
        board = chess.Board(fen)
        if not board.is_valid() or board.is_game_over():
            return out
    except ValueError:
        return out
    from src.prompt_builder import board_facts_block, lesson_engine_block, moves_in_question_block, question_moves
    from src.tools.stockfish import engines_running

    started = time.monotonic()
    load = engines_running()
    note_ms = config.COACH_ENGINE_NOTE_MOVETIME_MS if load < 2 else max(400, config.COACH_ENGINE_NOTE_MOVETIME_MS // 3)
    idea_ms = config.COACH_HYPOTHETICAL_MOVETIME_MS if load < 2 else max(150, config.COACH_HYPOTHETICAL_MOVETIME_MS // 2)
    engine_future = _engine_pool.submit(engine_note, fen, movetime_ms=note_ms) if config.COACH_ENGINE_NOTE else None
    # The site's listed solution of the puzzle on the board, checked (21 of the site's 1896 tasks list a
    # losing, illegal or impossible one — 2026-10-08).
    solution_future = None
    if puzzle_fen and solution and repair_fen(puzzle_fen).split(" ")[:2] == fen.split(" ")[:2]:
        from src.hypothetical import site_solution_note

        solution_future = _engine_pool.submit(site_solution_note, puzzle_fen, solution)
    blocks: list[str] = []
    hypo_future = None
    try:
        named = question_moves(message, fen)
        legal = [q for q in named if q.get("legal")]
        out["after_fens"] = [q["after_fen"] for q in named if q.get("after_fen")]
        moves_note = moves_in_question_block(message, fen, named or None)
        if moves_note:
            blocks.append(moves_note)
        if legal and config.COACH_HYPOTHETICAL_NOTE:
            from src.hypothetical import hypothetical_notes

            hypo_future = _engine_pool.submit(hypothetical_notes, fen, legal, idea_ms, False)
    except Exception:  # noqa: BLE001 — the facts are a bonus, never a blocker
        logger.debug("lesson tutor: question moves failed", exc_info=True)
    state: dict = {}
    note = _await_engine_note(engine_future, started, state)
    if note and note.get("note"):
        out["note"] = note
        blocks.append(lesson_engine_block(note["note"]))
    else:
        facts = board_facts_block(fen)
        if facts:
            blocks.append(facts)
    hypo = _await_engine_note(hypo_future, started, {})
    if hypo and hypo.get("note"):
        blocks.append(hypothetical_block(hypo["note"]))
    wrong_solution = _await_engine_note(solution_future, started, {})
    if wrong_solution:
        blocks.append(f"## The lesson's listed solution — checked\n{wrong_solution}")
    out["block"] = "\n\n".join(blocks)
    return out


# The lesson tutor's facts stay exactly as main's (plan 31.10 rule: /learn untouched): the plan-31.10 providers
# (src/turn_facts: typed facts, fork vetting) are suspended for it and for the engine work it submits.
from src import turn_facts as _turn_facts  # noqa: E402

_lesson_board_facts = _turn_facts.without(_lesson_board_facts)


@app.post("/api/lesson/chat")
async def lesson_chat(body: LessonChatRequest, request: Request):
    """Lesson tutor chat — streams the tutor's reply as SSE token events.

    Emits one `{"delta": ...}` frame per streamed chunk, then a final
    `{"done": true}`. On LLM failure a single `{"error": ...}` frame is emitted
    instead — never the raw error text as a delta.
    """
    user_id = _get_user_id(request)
    await enforce_rate_limit(request)
    analytics_tracker.track_chat(user_id, "")

    model = _resolve_model(None, body.message)
    pc = body.puzzle_context
    # The position in front of the student: the live board of the lesson page, else the current puzzle.
    board_fen = (pc.current_board_fen or (pc.current_puzzle.fen if pc.current_puzzle else None)) if pc else None
    cur = pc.current_puzzle if pc else None
    facts_task = asyncio.create_task(asyncio.to_thread(
        _lesson_board_facts, body.message, board_fen, cur.fen if cur else None,
        (cur.solution_line or ([cur.solution_move] if cur.solution_move else None)) if cur else None))
    book = None
    try:
        from src.lesson_texts import lesson_text

        book = lesson_text(lesson_id=body.lesson_id, course_slug=body.course_slug, lesson_title=body.lesson_title)
    except Exception:  # noqa: BLE001 — the book is a bonus on top of the site's lesson
        logger.debug("lesson text lookup failed", exc_info=True)
    # The lesson's diagram the question is about goes to the page as a `diagram` frame, before the first
    # word, and the model is told it is shown (the team's lesson page draws it in the chat; 2026-10-20).
    diagram = None
    if book and book.get("diagrams"):
        try:
            from src.lesson_texts import diagram_for_question

            diagram = diagram_for_question(body.message, book["diagrams"])
        except Exception:  # noqa: BLE001 — a picture is a bonus
            diagram = None
    system_prompt = _build_lesson_system_prompt(
        body.lesson_title, body.lesson_content, body.locale, body.puzzle_context, book, diagram
    )
    logger.info("Lesson tutor routed model: %s for message: %s", model, body.message[:80])

    loop = asyncio.get_event_loop()
    # The tutor's sentences are checked on the lesson's positions like the coach's
    # (2026-10-05: this chat had run past every check): a wrong one is not shown.
    from src.answer_check import CheckContext, SentenceGate

    facts = await facts_task
    model_message = f"{body.message}\n\n{facts['block']}" if facts["block"] else body.message
    fens = []
    if pc is not None:
        fens += [pc.current_board_fen, pc.current_puzzle.fen if pc.current_puzzle else None]
        fens += [p.fen for p in pc.puzzles]
    fens += facts["after_fens"]  # the positions the student's named moves lead to
    if book:
        fens += [d["fen"] for d in book.get("diagrams") or []]
    check_ctx = CheckContext.from_fens([f for f in fens if f], question=body.message)
    check_ctx.relation_surface = "lesson"  # the relation checker stays out of the lesson tutor (the team's; 19.10)
    # The current puzzle's solution, kept as the coach keeps a puzzle's (src/answer_check_more._solution_told_issues):
    # a sentence that names the move still to find is not shown while the student has not earned it (tester 04.12).
    puzzle_board = _lesson_puzzle_board(pc) if _lesson_solution_locked(pc) else None
    if puzzle_board is not None:
        try:
            from src.solution_guard import solution_split

            check_ctx.puzzle_played, check_ctx.puzzle_secret = solution_split(puzzle_board, body.message)
        except Exception:  # noqa: BLE001 — the guard is best-effort; the prompt rule still stands
            logger.debug("lesson tutor: puzzle secret failed", exc_info=True)
    lang = (body.locale or "").lower()
    check_ctx.language = {"kz": "kk"}.get(lang, lang) if lang in _LESSON_LANG else None
    note = facts["note"]
    if note:
        check_ctx.engine_eval = _parse_white_eval((note.get("lines") or [{}])[0].get("eval"))
        tb = note.get("tablebase")
        if tb:
            check_ctx.engine_eval = 0.0 if tb == "draw" else (20.0 if tb.startswith("White") else -20.0)
            check_ctx.tablebase = tb
        check_ctx.engine_mate = note.get("mate_in")
    gate = SentenceGate(check_ctx, enabled=bool(config.COACH_ANSWER_CHECK))
    verify_left = [config.COACH_MOVE_VERIFY_PER_TURN if (config.COACH_MOVE_VERIFY and config.COACH_LESSON_FACTS) else 0]

    async def event_stream():
        queue: asyncio.Queue = asyncio.Queue()
        sentinel = object()
        shown: list[str] = []
        dropped: list[dict] = []

        after_drop = [0]
        hint_said = [False]

        def _hint(issues) -> list:
            """A sentence cut for naming the puzzle's move: the server's own hint stands in, once («Ищи мат слоном.»,
            src/hint_line) — «Ответ: Сc3#» alone would leave «Это мат в один ход!» and nothing else (07.12)."""
            if hint_said[0] or puzzle_board is None:
                return []
            try:
                from src import hint_line

                text = hint_line.for_board(puzzle_board, lang or "ru", "".join(shown)) if hint_line.told(issues) else None
            except Exception:  # noqa: BLE001 — the hole stays
                logger.debug("lesson tutor: the server's hint failed", exc_info=True)
                text = None
            if not text:
                return []
            hint_said[0] = True
            shown.append(text)
            return [_sse({"delta": text})]

        def _told_solution(sentence: str) -> list:
            """The one check of the coach's extra set the lesson's gate runs (the rest stay main's, 19.10): a sentence
            that names the move still to find in the current puzzle (src/answer_check_more._solution_told_issues)."""
            if not getattr(check_ctx, "puzzle_secret", None):
                return []
            try:
                from src.answer_check_more import _solution_told_issues

                return _solution_told_issues(sentence, check_ctx)
            except Exception:  # noqa: BLE001 — the guard is best-effort
                logger.debug("lesson tutor: solution check failed", exc_info=True)
                return []

        def _frames(pairs):
            frames = []
            for piece, issues, sentence in pairs:
                if not issues:
                    issues = _told_solution(sentence)
                if issues:
                    logger.info("answer check (lesson tutor): %s | %s", "; ".join(issues), sentence.strip()[:200])
                    dropped.append({"sentence": sentence.strip()[:300], "issues": issues})
                    frames.extend(_hint(issues))
                    continue
                if dropped and len(dropped) > after_drop[0]:
                    after_drop[0] = len(dropped)
                    piece = strip_leaning_start(piece)  # «Затем…» after the sentence left out
                shown.append(piece)
                frames.append(_sse({"delta": piece}))
            return frames

        async def _verified(pairs):
            """A move the tutor recommends is checked by the engine before it is shown, as the
            coach's is (src/hypothetical.verify_recommendation); a losing one is left out."""
            if verify_left[0] <= 0 or check_ctx.current is None:
                return pairs
            from src.answer_check import proposed_move, written_line_after
            from src.hypothetical import main_rules, verify_recommendation

            out = []
            for piece, issues, sentence in pairs:
                if not issues and verify_left[0] > 0:
                    found = proposed_move(sentence, check_ctx)
                    if found:
                        verify_left[0] -= 1
                        try:
                            issue = await loop.run_in_executor(
                                _engine_pool, main_rules(verify_recommendation), found[0], found[1], found[2],
                                config.COACH_MOVE_VERIFY_MOVETIME_MS, config.COACH_MOVE_VERIFY_CP, False,
                                written_line_after(sentence, found[2]))
                        except Exception:  # noqa: BLE001 — the check is best-effort
                            logger.debug("lesson tutor: move verification failed", exc_info=True)
                            issue = None
                        if issue:
                            issues = [issue]
                out.append((piece, issues, sentence))
            return out

        def _run():
            usage_out: dict = {}
            try:
                for chunk in _lesson_chat_stream(
                    model, system_prompt, model_message, body.history, usage_out
                ):
                    if chunk:
                        loop.call_soon_threadsafe(queue.put_nowait, ("delta", chunk))
            except Exception as exc:  # noqa: BLE001 — surfaced as an SSE error frame
                loop.call_soon_threadsafe(queue.put_nowait, ("error", exc))
            finally:
                record_openrouter_usage(usage_out, model=model, user_id=user_id, surface="lesson")
                loop.call_soon_threadsafe(queue.put_nowait, sentinel)

        future = loop.run_in_executor(None, _run)

        if diagram:
            yield _sse({"diagram": diagram})
        error_exc = None
        try:
            while True:
                item = await queue.get()
                if item is sentinel:
                    break
                kind, payload = item
                if kind == "delta":
                    for frame in _frames(await _verified(gate.feed(payload))):
                        yield frame
                elif kind == "error":
                    error_exc = payload
            await future
            for frame in _frames(await _verified(gate.flush())):
                yield frame
            if not shown and error_exc is None:
                # Every sentence left out, or the model said nothing at all: one short line, never silence.
                fallback = _LESSON_FALLBACK.get({"kz": "kk"}.get(lang, lang), _LESSON_FALLBACK["ru"])
                shown.append(fallback)
                yield _sse({"delta": fallback})
                if not dropped:
                    log_event("lesson_empty_reply", severity="warn", surface="lesson", user_id=user_id, model=model,
                              payload={"path": "lesson/chat"})
            if dropped:
                log_event("answer_check", surface="lesson", user_id=user_id, model=model,
                          payload={"path": "lesson/chat", "dropped": dropped[:3]})
        except (asyncio.CancelledError, GeneratorExit):
            raise

        if error_exc is not None:
            logger.error("lesson chat LLM error: %s", error_exc, exc_info=True)
            diag.record(
                "lesson_chat_error",
                request_id=getattr(request.state, "request_id", None),
                message="lesson tutor LLM call failed on /api/lesson/chat",
                exc=error_exc,
                model=model,
            )
            yield _sse({"error": f"Tutor error: {error_exc}"})
            return

        yield _sse({"done": True})

    return StreamingResponse(event_stream(), media_type="text/event-stream")


class VoicePromptRequest(CoachRequest):
    fen: SiteFen = None
    locale: Optional[str] = None
    tools_available: bool = True
    session_id: Optional[str] = None   # the chat session the voice continues: its language holds


class VoiceEngineNoteRequest(CoachRequest):
    fen: Annotated[str, AfterValidator(repair_fen)]
    session_id: Optional[str] = None  # the game or the puzzle on the board come from the session


class VoiceTtsRequest(CoachRequest):
    text: str                      # one chunk of the coach's answer, to read aloud
    locale: Optional[str] = None   # ru | kk | en — the model and voice are chosen by it


class VoiceCheckRequest(CoachRequest):
    text: str                      # what the coach just said (its output transcription)
    fen: SiteFen = None            # the board at the time
    pgn: Optional[str] = None      # the moves on the board, if a game is loaded
    question: Optional[str] = None  # the student's words (moves it quoted are not claims)
    session_id: Optional[str] = None  # the coach session: in a game, «я пойду d3» must be the engine's move (25.10)
    # What the coach said before this sentence in the same answer: «Больше ничего не висит» is read against what
    # that named (src/answer_check_facts.seed_facts_state; 30.10). Older sites send none: the claim is skipped.
    previous: Optional[str] = None
    # The engine and the tablebase may be asked (False: the board check alone). The site spends its few engine checks
    # of an answer on the sentences that use one — reported back as "engine" — and has every other claim of the
    # answer checked on the board (review 30.10: «Больше ничего не висит» as the third sentence was never sent).
    engine: Optional[bool] = True


class VoiceIdeaRequest(CoachRequest):
    text: str                      # the student's words (input transcription)
    fen: Annotated[str, AfterValidator(repair_fen)]  # the board at the time
    live_game: Optional[bool] = False
    pgn: Optional[str] = None      # the game on the board, for «на 8-м ходу» (src/past_move.py)


class VoiceIntentRequest(CoachRequest):
    text: str                      # the student's words (input transcription)
    session_id: Optional[str] = None
    fen: Optional[str] = None      # the board at the time
    pgn: Optional[str] = None      # the game on the board (a review needs one)
    # What the page shows as the words are heard — its mode, the puzzle on the panel (CoachChatRequest.screen, 29.11).
    screen: Optional[dict] = None


class VoiceHeartbeatRequest(BaseModel):
    user_id: str
    session_id: str
    seconds_delta: int = 0


# Short-lived cache for the voice profile fetch (the one Supabase round-trip in
# the mint path). Keyed by user, TTL'd so a burst of mints doesn't re-fetch the
# same profile. The prompt itself is rebuilt every call (cheap, in-memory) and
# the mint rate limit is enforced BEFORE the cache lookup — so caching never lets
# an extra session spawn through.
_VOICE_PROFILE_TTL = 300  # seconds (5 min): after that the copy is refreshed in the background
_VOICE_PROFILE_MAX_AGE = 3600  # seconds: older than this it is reloaded on the path
_voice_profile_cache: dict[str, tuple[float, UserProfile]] = {}
_voice_profile_lock = threading.Lock()
_voice_profile_refreshing: set = set()


def _get_voice_profile(user_id: str) -> UserProfile:
    """Return the user's profile, cached to spare a Supabase hit.

    The text turn uses it too (2026-09-29): every chat turn loaded the profile
    from Supabase on the event loop, freezing every other student's stream for
    the round trip. Callers in async handlers run it in a thread.

    A copy older than the TTL is handed out at once and refreshed in the
    background (a roundtrip to Supabase from the production host is 250–500
    ms; it used to land on one turn of every student every 5 minutes); only a
    copy older than an hour, or none, is loaded on the path. A load that
    failed is not cached: the next turn tries again.
    """
    now = time.monotonic()
    with _voice_profile_lock:
        entry = _voice_profile_cache.get(user_id)
    if entry:
        loaded_at, profile = entry
        age = now - loaded_at
        if age < _VOICE_PROFILE_TTL:
            return profile
        if age < _VOICE_PROFILE_MAX_AGE:
            _refresh_profile_in_background(user_id)
            return profile
    profile = load_user_profile(user_id)
    if not getattr(profile, "load_failed", False):
        with _voice_profile_lock:
            _voice_profile_cache[user_id] = (now, profile)
    return profile


def _cached_profile_rating(user_id: str) -> Optional[int]:
    """The student's rating from the profile the turn already holds (no Supabase round trip on the way to a
    puzzle), or None when the profile cannot be read now."""
    profile = _get_voice_profile(user_id)
    return None if getattr(profile, "load_failed", False) else profile.rating


# The warm-up's puzzles are picked around this rating (src/tools/puzzles.student_rating, 17.11).
import src.tools.puzzles as _puzzle_tools  # noqa: E402

_puzzle_tools.profile_rating = _cached_profile_rating


def _refresh_profile_in_background(user_id: str) -> None:
    with _voice_profile_lock:
        if user_id in _voice_profile_refreshing:
            return
        _voice_profile_refreshing.add(user_id)

    def _refresh():
        try:
            profile = load_user_profile(user_id)
            if not getattr(profile, "load_failed", False):
                with _voice_profile_lock:
                    _voice_profile_cache[user_id] = (time.monotonic(), profile)
        finally:
            with _voice_profile_lock:
                _voice_profile_refreshing.discard(user_id)

    threading.Thread(target=_refresh, name="profile-refresh", daemon=True).start()


def clear_voice_profile_cache() -> None:
    """Empty the voice profile cache (used by tests)."""
    with _voice_profile_lock:
        _voice_profile_cache.clear()


def _forget_profile(user_id: str) -> None:
    """Drop one user's cached profile after it changes."""
    with _voice_profile_lock:
        _voice_profile_cache.pop(user_id, None)


@app.post("/api/coach/voice/prompt")
async def coach_voice_prompt(body: VoicePromptRequest, request: Request):
    """Render the single-source spoken system prompt + profile context for voice.

    The live-token route calls this at mint time so the voice prompt renders from
    the same SOUL persona + profile the text coach uses (no hand-written drift).
    Also enforces the voice token-mint rate limit — a 429 here tells the route to
    refuse to mint. The route fails soft on any *other* error (falls back to its
    hardcoded prompt), so this endpoint only needs to be correct, not defensive.
    """
    user_id = _get_user_id(request)

    # Cap voice-session spawns per user/hour (same mechanism as text, own limiter).
    # Enforced before the profile cache so a cache hit can never bypass the limit.
    await enforce_rate_limit(request, limiter=voice_token_rate_limiter)

    profile = await asyncio.to_thread(_get_voice_profile, user_id)
    profile_context = profile.to_prompt_context()
    # The language the session already speaks (asked for in text or aloud, or
    # written in): the spoken coach starts in it instead of the interface one.
    language = None
    if body.session_id:
        try:
            session = await asyncio.to_thread(session_store.get, body.session_id, user_id)
            if session is not None:
                language = _session_language(session, body.locale)
        except Exception:  # noqa: BLE001 — the mint must never wait on this
            logger.debug("voice prompt: session language failed", exc_info=True)
    # Memory blocks may hit Supabase — keep them off the event loop.
    system_prompt = await asyncio.to_thread(
        build_voice_prompt,
        soul_content=_soul_content,
        user_profile=profile,
        board_fen=body.fen,
        locale=body.locale,
        tools_available=body.tools_available,
        language=language,
    )
    return {"system_prompt": system_prompt, "profile_context": profile_context}


@app.post("/api/coach/voice/engine-note")
async def coach_voice_engine_note(body: VoiceEngineNoteRequest, request: Request):
    """Stockfish's top moves for a board position, as one line for the live voice session.

    The browser calls this whenever the board changes during a voice session and
    passes the note into Gemini Live, so questions about the current position
    are answered without a tool round trip (see src/voice_engine_note.py).
    Same per-user limiter as voice tool calls. 422 when the FEN is not a legal
    position or the engine fails — the client simply sends no note.
    """
    user_id = _get_user_id(request)
    await enforce_rate_limit(request, limiter=voice_tool_rate_limiter)
    note = await asyncio.to_thread(_voice_board_note, body.fen, body.session_id, user_id)
    if note is None:
        raise HTTPException(status_code=422, detail="position cannot be analysed")
    return note


def _voice_game_rules(fen: str) -> str:
    """The rule facts of the game's position for the voice coach's [Game] note: castling with the squares that
    decide it, en passant, the side to move's pawn and queen moves, the pawn structure (src/board_rules.rule_facts,
    explicit; no tablebase — it names moves). The text coach's game turn has them in its board facts; the voice
    game note had the evaluation and the threat only (voice 02.11: «пешкой с d2 на d3» with a black bishop on d3,
    castling «impossible because of f2»). '' when there are none or the switch is off."""
    if not getattr(config, "COACH_EXPLICIT_RULES", True):
        return ""
    try:
        from src.board_rules import rule_facts

        facts = rule_facts(chess.Board(fen), with_tablebase=False, explicit=True, game=True)
    except Exception:  # noqa: BLE001 — a bonus on top of the game's line
        return ""
    return (" Rules of the position (verified on the board): " + "; ".join(facts) + ".") if facts else ""


def _voice_board_note(fen: str, session_id: Optional[str], user_id: str) -> Optional[dict]:
    """What the text coach's turn gets about the board, for the voice coach (parity, 2026-10-15): in a live
    game the evaluation and the opponent's threat with no best move (src/hypothetical.live_game_note), on a
    puzzle its solution (_puzzle_block), on any other board the engine line with a forced mate said first
    (prompt_builder._mate_headline). The voice coach had the bare engine line only."""
    from src.prompt_builder import _mate_headline
    from src.tools.game_play import live_game_board

    session = session_store.get(session_id, user_id) if session_id else None
    board_rec = session.get_board(session.active_board_id) if session and session.active_board_id else None
    game = live_game_board(session) if session else None
    if game is not None:
        from src.game_mode import shown_game

        game = shown_game(session)  # another board shown (a master game, a puzzle): not the game's position
    if game is not None and game.fen.split()[0] != fen.split()[0]:
        from src.game_mode import belongs_to_game

        # Another position of the game itself (a past ply, a side line, the student's move before the engine's
        # reply, or a request that the game has overtaken): no engine line — it names the best move, and the
        # voice coach told it as its own move (Alexander 27.10). The game's [Game] lines tell those positions.
        if belongs_to_game(game.game_state or {}, fen):
            return {"fen": fen, "note": None, "kind": "game"}
    if game is not None and game.fen.split()[0] == fen.split()[0]:
        from src.hypothetical import live_game_note

        live = live_game_note(fen)
        if not live:
            return {"fen": fen, "note": None, "kind": "game"}
        return {"fen": fen, "kind": "game", "eval": live.get("eval"), "threat": live.get("threat"),
                "note": ("[Game] Engine facts for the game (no best move for the student): " + live["note"].replace("\n", " ")
                         + _voice_game_rules(fen)
                         + " Say who stands better in words only, warn about the threat when it matters, and never name "
                           "the best move unless the student insists twice — hint. Never claim a threat that is not here.")}
    note = engine_note(fen, explicit_rules=True)
    if note is None:
        return None
    head = _mate_headline(note.get("mate_in"), fen).replace("\n", " ").strip()
    if head:
        note["note"] = f"{head} {note['note']}"
    if board_rec is not None and board_rec.kind == "puzzle" and board_rec.fen.split()[0] == fen.split()[0]:
        puzzle = _puzzle_block(board_rec)
        if puzzle:
            note["note"] = note["note"] + " " + puzzle.replace("\n", " ")
            note["kind"] = "puzzle"
    return note


@app.post("/api/coach/voice/tts")
async def coach_voice_tts(body: VoiceTtsRequest, request: Request):
    """One chunk of the coach's answer read aloud for the site's voice pipeline (src/voice_tts.py): raw
    16-bit PCM streamed back, the sample rate in X-Sample-Rate. The site proxies here with the student's
    id; the OpenRouter key stays on this server (25.10)."""
    _get_user_id(request)
    await enforce_rate_limit(request, limiter=voice_tts_rate_limiter)
    from src.voice_tts import speak

    return await speak(body.text, body.locale)


@app.get("/api/coach/voice/mode")
async def coach_voice_mode(request: Request):
    """Which voice the site turns on for a student who has not chosen one: `pipeline` (words → the text coach →
    its answer read aloud by src/voice_tts.py; the default since 08.12) or `live` (Gemini Live — only when
    COACH_VOICE_MODE in this server's .env says so). The server that holds the coach's model and voice says it, so
    the mode changes with this server's settings, without a site release (17.11)."""
    _get_user_id(request)
    from src import voice_http
    from src.voice_stt import stt_ready
    from src.voice_tts import voice_mode

    # The page asks this as the voice starts: the connections to OpenRouter and ElevenLabs are opened now, so the
    # first phrase heard and the first read aloud skip the handshake (src/voice_http.py, 20.11).
    voice_http.warm_soon()

    # `stt`: who turns the student's words into text in the pipeline — "server" (the page sends each utterance
    # to POST /api/coach/voice/stt, src/voice_stt.py, 18.11) or "google" (the page streams to Google's
    # transcription with a token of the site, as before; an older page reads no `stt` and does the same).
    # `turn`: the page may ask its question by the phrase's token while the phrase is still being heard
    # (src/voice_turns.py, 10.12). COACH_VOICE_TURN=off takes it back without a deploy: the page then waits for
    # the words and sends them, as before.
    answer = {"mode": voice_mode(), "stt": "server" if stt_ready() else "google"}
    if stt_ready() and (os.environ.get("COACH_VOICE_TURN") or "").strip().lower() not in ("off", "0", "false"):
        answer["turn"] = "token"
    # `stream`: the page may hear a phrase while it is being said, through a streaming recogniser it connects to
    # with a ticket from POST /api/coach/voice/stt-stream (src/voice_stream.py, 10.12); the recording's road above
    # stays the fallback of every phrase. COACH_VOICE_STT_STREAM=off takes it back without a deploy.
    from src import voice_stream

    if voice_stream.stream_ready():
        answer["stream"] = voice_stream.PROVIDER
    return answer


class VoiceStreamRequest(CoachRequest):
    locale: Optional[str] = Field(default=None, max_length=16)


@app.post("/api/coach/voice/stt-stream")
async def coach_voice_stt_stream(body: VoiceStreamRequest, request: Request):
    """A ticket for one connection of the page to the streaming recogniser (src/voice_stream.py): a temporary key
    and the connection's first message. The provider's own key stays on this server. A voice conversation asks
    once as it opens and again only when the connection drops — counted with the voice's other calls."""
    _get_user_id(request)
    await enforce_rate_limit(request, limiter=voice_tts_rate_limiter)
    from src import voice_stream

    return await voice_stream.ticket(body.locale)


@app.post("/api/coach/voice/stt")
async def coach_voice_stt(request: Request):
    """One utterance of the student for the site's voice pipeline (src/voice_stt.py): the body is the audio the
    page recorded (WAV, 16 kHz mono), `X-Voice-Locale` the language to expect. Answers {"text", "model", "ms"}.
    The OpenRouter key stays on this server; a spoken minute is a dozen calls, counted with the reading's (18.11)."""
    _get_user_id(request)
    await enforce_rate_limit(request, limiter=voice_tts_rate_limiter)
    from src.voice_stt import MAX_BYTES, transcribe

    declared = request.headers.get("content-length")
    if declared and declared.isdigit() and int(declared) > MAX_BYTES:
        raise HTTPException(status_code=413, detail="Audio too long")
    audio = await request.body()
    # The phrase's token, when the page will ask its question by it (src/voice_turns.py): the words are kept here
    # for that question as well as sent back.
    from src import voice_turns

    token = (request.headers.get("x-voice-turn") or "").strip()
    if not voice_turns.valid(token):
        return await transcribe(audio, request.headers.get("content-type"), request.headers.get("x-voice-locale"))
    user_id = _get_user_id(request)
    voice_turns.arrived(user_id, token)
    status, text, ms = 502, "", None
    try:
        response = await transcribe(audio, request.headers.get("content-type"), request.headers.get("x-voice-locale"))
        status = response.status_code
        try:
            payload = json.loads(response.body or b"{}")
            text, ms = str(payload.get("text") or ""), payload.get("ms")
        except Exception:  # noqa: BLE001 — an answer that is not JSON is no words
            text = ""
        return response
    finally:
        voice_turns.settle(user_id, token, status, text, ms if isinstance(ms, int) else None)


@app.post("/api/coach/voice/check")
async def coach_voice_check(body: VoiceCheckRequest, request: Request):
    """Check a sentence the voice coach said against the board (src/answer_check.py).

    The text coach's answers are checked before the student sees them; a
    spoken sentence has been heard by the time its transcription arrives, so
    the browser sends it here and, when it is wrong on the board, tells the
    model to correct itself aloud. Returns {"issues": [...]} — empty when
    nothing checkable is wrong.
    """
    # The site waits CHECK_TIMEOUT_MS (4 s) for this answer, then drops it: the engine part ends by then (verify 06.11-2).
    until = time.monotonic() + config.COACH_VOICE_CHECK_BUDGET_MS / 1000.0
    user_id = _get_user_id(request)
    await enforce_rate_limit(request, limiter=voice_tool_rate_limiter)
    from src.answer_check import CheckContext, check_sentence

    def _check() -> list:
        # What was said — the coach's sentence, its sentences before, the student's question — as every stage of this
        # check reads it, the board check and the engine stage alike: squares said in words written as squares
        # («слоном на эф четыре» → «слоном на f4»; src/game_intent.spoken_squares, Alexander's phone 24.10). Read once
        # here, never raw below: the engine stage read the raw sentence and never saw a move said aloud, so «сыграй
        # слоном на эф четыре» went unjudged while «сыграй слоном на f4» was (voice 03.11); the question read raw
        # quoted no move, so the move the student asked about aloud was judged as the coach's advice.
        heard = _voice_heard(body)
        # The positions the student's idea leads to («Стоит ли брать пешку f4?» → after exf4), as the text coach's
        # check has them: a move or an ECO code said after the capture is about that position (prod check 29.10).
        named = []
        if body.fen and heard.question:
            try:
                from src.prompt_builder import question_moves

                named = question_moves(heard.question, body.fen)
            except Exception:  # noqa: BLE001 — the check still runs on the board alone
                named = []
        ideas = [q["after_fen"] for q in named if q.get("after_fen")]
        ctx = CheckContext.from_fens([body.fen] + ideas, [body.pgn] if body.pgn else [], question=heard.question)
        ctx.voice = True  # heard already: an issue corrects the coach (src/unshown_board's voice switch)
        # The student's side as the text turn decides it (src/student_side.py): «они сыграли f5» said aloud makes the
        # student the other side, «я играю чёрными» Black; a game on the board decides it below.
        # COACH_STUDENT_SIDE=shadow (default): the 04.11 voice check pinned no side, so it is only logged.
        # A database game on the session's board is nobody's, as on the text turn: «почему они сыграли Bxf7?» about
        # Carlsen's game is no opponent's move (review 06.11). Without the session it cannot be known, so a move told
        # as the opponent's decides nothing then.
        # COACH_STUDENT_SIDE=shadow (default): only logged — the session is not read for it and the check gets no side,
        # as on 04.11.
        from src import student_side as _side

        voice_side_on = _side.mode() == "on"
        master_game: Optional[bool] = None
        if body.session_id and voice_side_on:
            try:
                voice_session = session_store.get(body.session_id, user_id)
                voice_board = (voice_session.get_board(voice_session.active_board_id)
                               if voice_session is not None else None)
                master_game = bool(voice_board is not None and (voice_board.source or {}).get("twic_game_id"))
            except SessionLoadError:
                raise  # the session is unknown, not absent: 503, never a check without it (28.10)
            except Exception:  # noqa: BLE001 — unknown: a move told as the opponent's decides nothing
                master_game = None
        try:
            decided = _side.decide(heard.question or "", body.fen, pgn=body.pgn, master_game=bool(master_game))
            if master_game is None and decided.source == "their_move":
                decided = _side.StudentSide(None, "none", decided.evidence)
            side = _side.applied(decided, None)
            if voice_side_on:
                ctx.student_color = _side.check_color(side)
                ctx.student_side_why = side.why() if ctx.student_color is not None else ""
            if decided.exact:
                log_event("student_side", surface="voice", user_id=user_id,
                          payload=_side.log_payload(decided, side, None))
        except Exception:  # noqa: BLE001 — the check reads «ты» as the side to move then
            logger.debug("voice student side failed", exc_info=True)
        # The moves the student asked about are quoted, not advised, however the question names them: a question said
        # aloud names its move in words («а если ферзь жэ четыре?»), which the notation reader of CheckContext does not
        # read — the engine stage then judged the student's own idea as the coach's recommendation (voice 03.11).
        ctx.quoted |= {q["san"] for q in named if q.get("legal") and q.get("san")}
        # An ending of ≤ 7 pieces: the tablebase result judges «это выигрыш» /
        # «ничья» (src/answer_check_rules.py) — the voice coach called a dead
        # draw a win on 2026-10-06.
        if ctx.current is not None:
            try:
                from src.board_rules import tablebase, tablebase_white_result

                tb = tablebase(ctx.current)
                if tb:
                    ctx.tablebase = tablebase_white_result(ctx.current, tb)
                    ctx.engine_eval = 0.0 if ctx.tablebase == "draw" else (20.0 if ctx.tablebase.startswith("White") else -20.0)
            except Exception:  # noqa: BLE001
                pass
        spoken = _spoken_language(body.question)
        if spoken in ("ru", "kk"):
            ctx.language = spoken  # an answer in Latin letters to a Russian question is read back
        if body.session_id:
            # The game on the board: the coach's moves are the engine's — «я пойду d3» with no such move is read
            # back (Alexander's phone, 25.10: the model narrated moves the engine never made).
            try:
                from src.tools.game_play import live_game_board

                game_session = session_store.get(body.session_id, user_id)
                live = live_game_board(game_session) if game_session is not None else None
                if live is not None and live.game_state and not live.game_state.get("start_fen"):
                    ctx.game_engine_moves = _engine_moves(live.game_state)
                    ctx.game_moves = list(live.game_state.get("moves") or [])
                    if live.pgn:
                        ctx.add_line(live.pgn)  # the game's history: «пешка h6 взяла слона» was true a move ago (26.10)
                    ctx.student_color = chess.WHITE if live.game_state.get("student_color") == "white" else chess.BLACK
                    if voice_side_on:
                        ctx.student_side_why = "the game against the coach on the board"
            except SessionLoadError:
                raise  # the game is unknown, not absent: 503, never a check without it (28.10)
            except Exception:  # noqa: BLE001 — the check still runs without the game
                pass
        # A game is loaded — on the board (the page sends its moves) or in a tab of the session: the coach may be
        # telling the game while the board shows its first position, so the start position is not «nobody's» for
        # src/unshown_board (it judges only a bare board with nothing loaded).
        ctx.games_loaded = bool((body.pgn or "").strip())
        if body.session_id and not ctx.games_loaded:
            try:
                loaded = session_store.get(body.session_id, user_id)
                ctx.games_loaded = bool(loaded is not None and any(
                    (getattr(b, "pgn", None) or "").strip() or getattr(b, "game_state", None)
                    for b in (getattr(loaded, "boards", None) or [])))
            except SessionLoadError:
                raise  # the session is unknown, not absent (28.10)
            except Exception:  # noqa: BLE001 — unknown: judged as loaded (the unshown check stays out)
                ctx.games_loaded = True
        if heard.previous:
            _replay_previous(ctx, heard.previous)
        spoken_text = heard.text
        issues = check_sentence(spoken_text, ctx)
        # What the relation checker flagged in this sentence (shadow: recorded, not returned) — for review, as the
        # text turn's relation_check event (src/answer_check_relations.py).
        relation_record[0] = _relation_voice_record(ctx)
        # …and what the plan-31.10 detectors in shadow found in it (src/answer_check.record_shadow), as the text turn's
        # detector_shadow event: a shadow detector is graded on every surface it would cut on.
        shadow_record[0] = _shadow_voice_record(ctx)
        if not body.engine:
            return issues  # the board check alone: the site's engine checks of this answer are spent
        # The engine part holds the sentence as the text coach's engine stage does: its searches at the front of the
        # pool's queue, its shadow records on this check (review-wiring 01.11).
        try:
            return _held_check(ctx, spoken_text)(_engine_part, ctx, spoken_text, issues)
        finally:
            shadow_record[0] = _shadow_voice_record(ctx)

    def _engine_part(ctx, spoken_text: str, issues: list) -> list:
        if not issues and config.COACH_TABLEBASE_LINE_CHECKS > 0:
            # An outcome claim at the end of a line the coach said («после Kd5 a6 Kc6 — ничья»): the tablebase is
            # asked here, as in the text coach's engine stage (src/endgame_claims.py, 30.10).
            from src.endgame_claims import judge_pending, pop_pending

            pending = pop_pending(ctx, spoken_text)
            if pending:
                used[0] = True
            issue = judge_pending(pending) if pending else None
            if issue:
                return [issue]
        if issues or not body.fen or not config.COACH_MOVE_VERIFY:
            return issues
        # Every engine stage below within *until* (what the site waits for): to_thread work is never cancelled when
        # the site gives up, so the search itself must end by then; one the time does not cover says nothing.
        # A reply claimed forced («чёрные обязаны ответить dxe5»), against the engine's best replies, as in the
        # text coach (src/hypothetical.verify_forced_reply, prod 29.10); the engine's own move stays out.
        claim = ctx.forced_claims.get(spoken_text)
        if claim:
            from src.hypothetical import verify_forced_reply

            used[0] = True
            forced = verify_forced_reply(claim, config.COACH_MOVE_VERIFY_MOVETIME_MS, reveal_best=False, until=until)
            if forced:
                return [forced]
        # The coach's recommendation («сыграй Rg1») against the engine, as in the
        # text coach (src/hypothetical.verify_recommendation); the engine's own
        # move is kept out — the voice coach may be in a game, and it hints.
        from src.answer_check import proposed_move
        from src.hypothetical import verify_recommendation

        found = proposed_move(spoken_text, ctx)
        if found and time.monotonic() < until:
            used[0] = True
            why = verify_recommendation(found[0], found[1], found[2], config.COACH_MOVE_VERIFY_MOVETIME_MS,
                                        config.COACH_MOVE_VERIFY_CP, reveal_best=False, deadline=until)
            if why:
                return [why]
        # A line with the outcome it promises, as in the text coach (src/line_verdict.py, prod 29.10): the
        # engine's continuation kept out here too.
        claims = ctx.line_claims.get(spoken_text)
        if claims and config.COACH_LINE_VERDICT and time.monotonic() < until:
            from src.line_verdict import verify_claims

            used[0] = True
            why = verify_claims(claims, config.COACH_MOVE_VERIFY_MOVETIME_MS, reveal=False, deadline=until)
            if why:
                return [why]
        return issues

    used = [False]  # the engine or the tablebase was asked: the site counts it against the answer's engine checks
    relation_record = [None]
    shadow_record = [None]
    issues = await asyncio.to_thread(_check)
    if relation_record[0]:
        log_event("relation_check", severity="warn" if relation_record[0]["relation_errors"] else "info",
                  surface="voice", user_id=user_id, session_id=body.session_id, payload=relation_record[0])
    if shadow_record[0]:
        log_event("detector_shadow", surface="voice", user_id=user_id, session_id=body.session_id,
                  payload=shadow_record[0])
    out = {"issues": issues, "engine": used[0]}
    from src import unshown_board

    if unshown_board.is_unshown(issues):
        # The coach is describing a position the student cannot see: the site cuts the turn now instead of letting
        # the whole explanation of it be heard, and tells the coach (useGeminiLive, 11.11).
        out["unshown"] = True
        log_event("unshown_board", severity="warn", surface="voice", user_id=user_id, session_id=body.session_id,
                  payload={"sentence": " ".join(body.text.split())[:300], "fen": body.fen})
    return out


class _VoiceHeard(NamedTuple):
    text: str
    previous: str
    question: str


def _voice_heard(body: "VoiceCheckRequest") -> _VoiceHeard:
    """What /voice/check reads of a request — the sentence, the answer before it, the student's question — with squares
    said in words written as squares (src/game_intent.spoken_squares), each once. Every stage of the check reads these
    and none reads the request's raw text: a stage that did saw no move said aloud (voice 03.11). The language of the
    student's words is still read from the raw question (_spoken_language): the squares written in Latin are not words."""
    from src.game_intent import spoken_squares

    return _VoiceHeard(text=spoken_squares(body.text[:1000]),
                       previous=spoken_squares(body.previous[-1500:]) if body.previous else "",
                       question=spoken_squares(body.question or ""))


def _shadow_voice_record(ctx) -> Optional[dict]:
    """The detector_shadow payload of one voice sentence, or None (no shadow detector flagged it). Never raises."""
    try:
        from src.answer_check import shadow_event_payload

        return shadow_event_payload(ctx)
    except Exception:  # noqa: BLE001
        return None


def _relation_voice_record(ctx) -> Optional[dict]:
    """The relation_check payload of one voice sentence, or None (nothing flagged). Never raises."""
    try:
        from src.answer_check_relations import log_record

        return log_record(ctx)
    except Exception:  # noqa: BLE001
        return None


def _replay_previous(ctx, said: str) -> None:
    """The coach's earlier sentences of the answer, read sentence by sentence on the voice check's context as the text
    coach's gate reads them (one context across the answer): the line a sentence before wrote is the scene this one is
    about («…после Ke5 белые играют a6, и ты обязан идти Kd6» → «пешка на a7, ты на d6»), the move a reply is
    claimed forced after («Qxd5+.» → «Король вынужден уйти с e6»), what «больше ничего не висит» excludes (review
    30.10, voice). Their own issues are not this sentence's: a sentence with issues leaves the line state as it was
    (check_sentence) — but not the relation checker's antecedents: the sentence was heard, so «он» in the next one
    means what it named — and the claims they recorded for the engine are dropped. Never raises."""
    from src.answer_check import _split_sentences, check_sentence
    from src.answer_check_facts import seed_facts_state

    try:
        done, rest = _split_sentences(said.strip() + " ")
        for sentence in (done + [rest])[-12:]:
            if sentence.strip():
                # spoken: what a flagged sentence named is still what the listener's «он» refers to (review 30.10)
                check_sentence(sentence, ctx, spoken=True)
    except Exception:  # noqa: BLE001 — the sentence is still checked on the board alone
        logger.debug("voice check: replaying the answer so far failed", exc_info=True)
    ctx.forced_claims.clear()
    ctx.line_claims.clear()
    if getattr(ctx, "outcome_pending", None):
        ctx.outcome_pending.clear()
    # The relation checker keeps what they set up for this sentence (ctx.relation_state: «он» → the knight they
    # named, the end of the line they told) — and not their verdicts: each was checked when it was said.
    ctx.relation_shadow.clear()
    ctx.relation_stats.clear()
    # …nor what a shadow detector noted in them: each was logged when it was checked (its own voice check).
    if getattr(ctx, "detector_shadow", None):
        ctx.detector_shadow.clear()
    # …and the side the earlier sentences spoke of («Под ударом у тебя слон c4» → «больше ничего» is about you).
    seed_facts_state(ctx, said)


def _student_just_played(game) -> Optional[tuple[str, str]]:
    """(the position before it, the SAN) of the student's last move in a live game, or None."""
    from src import game_mode

    state = game.game_state or {}
    moves = state.get("moves") or []
    student_white = (state.get("student_color") or "white") == "white"
    for ply in (len(moves), len(moves) - 1):  # the engine may or may not have answered yet
        if ply >= 1 and ((ply % 2 == 1) == student_white):
            return game_mode.position_at(state, ply - 1).fen(), moves[ply - 1]
    return None


@app.post("/api/coach/voice/intent")
async def coach_voice_intent(body: VoiceIntentRequest, request: Request):
    """What the student's words ask for (src/intent.py), for the voice coach's browser — which kept its own
    copies of these rules and saw «Дай мне тактическую задачу» as nothing (inventory 2026-10-15). The game,
    the puzzle on the board and the position come from the session when there is one."""
    user_id = _get_user_id(request)
    await enforce_rate_limit(request, limiter=voice_tool_rate_limiter)
    from src.intent import read_intent
    from src.tools.game_play import live_game_board

    def _read() -> dict:
        fen, pgn, live, finished, puzzle = body.fen, body.pgn, False, False, False
        just_played = None
        session = session_store.get(body.session_id, user_id) if body.session_id else None
        if session is not None:
            board = session.get_board(session.active_board_id) if session.active_board_id else None
            try:  # the screen's own word on what it shows, as in a typed turn (src/tasks.reconcile)
                from src import tasks as _tasks

                _tasks.reconcile(session, board, body.screen)
            except Exception:  # noqa: BLE001 — bookkeeping never breaks the reading of the words
                logger.debug("screen reconcile failed (voice intent)", exc_info=True)
            game = live_game_board(session)
            live = game is not None
            if live:
                fen = game.fen
                just_played = _student_just_played(game)
            elif board is not None:
                finished = board.kind == "game" and bool(board.game_state)
            if not live and not finished:
                # The panel was closed after a game: «давай ещё раз» still means the same game again (audit 26.10).
                from src.tools.game_play import last_game_board

                finished = last_game_board(session) is not None
                # A session with no board (made by /messages or /v1/chat) answered 500 here (28.10).
                if board is not None:
                    puzzle = board.kind == "puzzle"
                    fen = fen or board.fen
                    pgn = pgn or board.pgn
        return read_intent(body.text[:600], fen=fen, pgn=pgn, live_game=live, finished_game=finished,
                           puzzle_on_board=puzzle, puzzle_queue=bool(session is not None and session.next_puzzle_due),
                           just_played=just_played)

    return await asyncio.to_thread(_read)


@app.post("/api/coach/voice/idea")
async def coach_voice_idea(body: VoiceIdeaRequest, request: Request):
    """The student's idea in a voice session: the move they named, played on the
    board and judged by the engine (src/hypothetical.py), as one «[Idea] …»
    line the browser feeds into Gemini Live before the coach answers — the
    voice twin of the text coach's block. {"note": null} when the words name
    no move; same per-user limiter as the other voice calls.
    """
    _get_user_id(request)
    await enforce_rate_limit(request, limiter=voice_tool_rate_limiter)
    from src.prompt_builder import question_moves, voice_idea_note

    def _idea() -> dict:
        # «А что если бы на 8-м ходу я взял на g5?» — the moment of the game on the board, as the
        # text coach finds it; the voice coach judged the idea on the final position (2026-10-12).
        fen, past = body.fen, None
        if body.pgn and not body.live_game:
            try:
                from src.past_move import past_position

                past = past_position(body.text[:600], body.pgn)
            except Exception:  # noqa: BLE001
                past = None
            if past:
                fen = past["fen"]
        moves = question_moves(body.text[:600], fen)
        if past:
            played = past["played"].rstrip("+#")
            moves = [q for q in moves if q["san"].rstrip("+#") != played]  # the game's own move
        if not moves:
            return {"note": None, "moves": [], "fens": []}
        legal = [q for q in moves if q.get("legal")]
        hypo = None
        if legal and config.COACH_HYPOTHETICAL_NOTE:
            from src.hypothetical import hypothetical_notes

            hypo = hypothetical_notes(fen, legal, config.COACH_VOICE_IDEA_MOVETIME_MS, not body.live_game,
                                      past["played"] if past and not body.live_game else None)
        return {
            "note": voice_idea_note(moves, hypo, bool(body.live_game), language=_spoken_language(body.text),
                                    where=past["label"] if past else None),
            "moves": [{"san": q["san"], "legal": q["legal"], "verdict": q["verdict"]} for q in moves],
            "fens": [q["after_fen"] for q in legal if q.get("after_fen")],
            # The point the student must hear (a blunder, a trapped piece, stalemate):
            # the browser checks the coach's answer for it and, when the line came too
            # late to be used, has the coach say it after the turn (useGeminiLive).
            "verdict": _idea_verdict(hypo),
        }

    try:
        return await asyncio.to_thread(_idea)
    except Exception:  # noqa: BLE001 — no line this time; the coach can still call the engine
        logger.debug("voice idea failed", exc_info=True)
        return {"note": None, "moves": [], "fens": []}


def _session_summary(s) -> dict:
    last = s.messages[-1] if s.messages else None
    # The session's label on the site (the list, the phone's context bar): the first thing the student said in their
    # own words, a game against the coach by its game — never a service text, a pasted position or a button's request
    # (src/session_label.py, tester 25.11; before that Alexander's screenshot 23.10 and the tester's 20.11).
    from src.session_label import label

    preview = label(s)
    return {
        "id": s.id,
        "title": s.title,
        "created_at": s.created_at,
        "updated_at": last.timestamp if last else s.created_at,
        "message_count": len(s.messages),
        "board_state": s.board_state,
        "active_board_id": s.active_board_id,
        "board_count": len(s.boards),
        "preview": preview,
    }


def _session_game_label(s) -> str:
    """«1.e4 e5 2.Nf3 Nc6 … 1-0» of the session's latest game against the coach, or ""."""
    from src.session_label import game_label

    return game_label(s)


SESSIONS_PAGE = 30
SESSIONS_PAGE_MAX = 100


def _query_int(request: Request, name: str, default: int, low: int, high: int) -> int:
    try:
        return max(low, min(high, int(request.query_params.get(name, default))))
    except (TypeError, ValueError):
        return default


@app.get("/api/coach/sessions")
async def coach_list_sessions(request: Request):
    """A page of the user's coaching sessions, newest activity first (``?limit=``, default 30, and ``?offset=``).

    Every client asks for pages: the whole list of the test account (1001 sessions) took 7–11 s after a restart and
    twice ran past the site proxy's 10 s (tester 17.11). A full page means there may be more (the site's and the
    app's «Показать ещё» asks for the next offset)."""
    user_id = _get_user_id(request)
    limit = _query_int(request, "limit", SESSIONS_PAGE, 1, SESSIONS_PAGE_MAX)
    offset = _query_int(request, "offset", 0, 0, 1_000_000)
    # Off the event loop: a cold page loads its sessions from Supabase (dozens of roundtrips).
    sessions = await asyncio.to_thread(session_store.list, user_id, limit, offset)
    summaries = [_session_summary(s) for s in sessions]
    summaries.sort(key=lambda x: x["updated_at"], reverse=True)
    return summaries


@app.post("/api/coach/sessions")
async def coach_create_session(request: Request, body: CoachSessionCreateRequest = None):
    """Create a new coaching session (with its default study board)."""
    user_id = _get_user_id(request)
    session = await asyncio.to_thread(session_store.create, user_id=user_id)
    if body and body.title:
        session.set_title(body.title)
    session.ensure_board()
    return _session_summary(session)


@app.patch("/api/coach/sessions/{session_id}")
async def coach_update_session(session_id: str, body: CoachSessionUpdateRequest, request: Request):
    """Rename a session or switch its active board."""
    user_id = _get_user_id(request)
    session = await asyncio.to_thread(session_store.get, session_id, user_id)
    if session is None:
        raise HTTPException(status_code=404, detail="Session not found")
    if body.title is not None:
        session.set_title(body.title)
    if body.active_board_id is not None:
        try:
            session.set_active_board(body.active_board_id)
        except KeyError:
            raise HTTPException(status_code=404, detail="Board not found")
    return _session_summary(session)


@app.delete("/api/coach/sessions/{session_id}")
async def coach_delete_session(session_id: str, request: Request):
    user_id = _get_user_id(request)
    if not session_store.delete(session_id, user_id):
        raise HTTPException(status_code=404, detail="Session not found")
    # Also drop the agent's on-disk transcript (UUID ids only; best effort).
    await asyncio.to_thread(delete_session_files, session_id)
    return {"deleted": session_id}


# ── Boards (tabs) of a session ────────────────────────────────────────


async def _get_session_or_404(session_id: str, request: Request):
    user_id = _get_user_id(request)
    # A session not in memory is loaded from Supabase — in a thread.
    session = await asyncio.to_thread(session_store.get, session_id, user_id)
    if session is None:
        raise HTTPException(status_code=404, detail="Session not found")
    return session


@app.get("/api/coach/sessions/{session_id}/boards")
async def coach_list_boards(session_id: str, request: Request):
    session = await _get_session_or_404(session_id, request)
    session.ensure_board()
    return {"active_board_id": session.active_board_id,
            "boards": [b.to_public() for b in session.boards]}


@app.post("/api/coach/sessions/{session_id}/boards")
async def coach_create_board(session_id: str, body: CoachBoardCreateRequest, request: Request):
    session = await _get_session_or_404(session_id, request)
    try:
        board = session.add_board(
            activate=body.activate, kind=body.kind, title=body.title or "", pgn=body.pgn or "",
            fen=body.fen, orientation=body.orientation, source=body.source, ply=body.ply,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return board.to_public()


@app.patch("/api/coach/sessions/{session_id}/boards/{board_id}")
async def coach_update_board(session_id: str, board_id: str, body: CoachBoardUpdateRequest, request: Request):
    session = await _get_session_or_404(session_id, request)
    board = session.get_board(board_id)
    if board is None:
        raise HTTPException(status_code=404, detail="Board not found")
    try:
        if body.pgn is not None:
            board.load_pgn(body.pgn, ply=body.ply)
        elif body.fen is not None:
            board.set_fen(body.fen)
        elif body.position is not None:
            from src import tasks as _tasks

            # a save of the previous puzzle's position that arrives after the next puzzle went up is late, not a
            # new position (src/tasks.late_save)
            if not _tasks.late_save(session, board, body.position):
                board.set_position(body.position)
        elif body.ply is not None:
            fens_ply = body.ply
            board.navigate("first")
            board.ply = 0
            for _ in range(max(0, fens_ply)):
                before = board.ply
                board.navigate("next")
                if board.ply == before:
                    break
        if body.title is not None:
            board.title = body.title.strip()[:120]
        if body.orientation is not None:
            if body.orientation not in ("white", "black"):
                raise ValueError("orientation must be 'white' or 'black'")
            board.orientation = body.orientation
        if body.annotations is not None:
            board.annotations = body.annotations
        if body.game_state is not None:
            board.game_state = body.game_state
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    session.save_board(board)
    if body.active:
        session.set_active_board(board.id)
    return board.to_public()


@app.delete("/api/coach/sessions/{session_id}/boards/{board_id}")
async def coach_delete_board(session_id: str, board_id: str, request: Request):
    session = await _get_session_or_404(session_id, request)
    if not session.remove_board(board_id):
        raise HTTPException(status_code=404, detail="Board not found")
    return {"deleted": board_id, "active_board_id": session.active_board_id}


@app.get("/api/coach/sessions/{session_id}/messages")
async def coach_get_messages(
    session_id: str, request: Request, limit: Optional[int] = None
):
    """Return a session's message list. Optional ?limit=N returns the last N.

    Scoped to the requesting user; 404 if the session is unknown to them.
    """
    user_id = _get_user_id(request)
    session = await asyncio.to_thread(session_store.get, session_id, user_id)
    if session is None:
        raise HTTPException(status_code=404, detail="Session not found")

    messages = session.messages
    if limit is not None and limit >= 0:
        messages = messages[-limit:] if limit > 0 else []

    return {
        "messages": [
            {
                "role": m.role,
                "content": m.content,
                "timestamp": m.timestamp,
                "source": getattr(m, "source", "text"),
            }
            for m in messages
        ]
    }


@app.post("/api/coach/sessions/{session_id}/messages")
async def coach_append_message(
    session_id: str, body: CoachMessageRequest, request: Request
):
    """Append a message to a session WITHOUT running an agent turn.

    Used for cross-modality memory (e.g. persisting voice transcripts). Creates
    the session if it doesn't exist, scoped to the requesting user.
    """
    user_id = _get_user_id(request)

    if body.role not in ("user", "assistant"):
        raise HTTPException(
            status_code=400, detail="role must be 'user' or 'assistant'"
        )

    session = await asyncio.to_thread(session_store.get, session_id, user_id)
    if session is None:
        # Never clobber a session owned by another user (the store is keyed by
        # id alone, so create() would overwrite it). Only create when the id is
        # genuinely free.
        if await asyncio.to_thread(session_store.get, session_id) is not None:
            raise HTTPException(status_code=404, detail="Session not found")
        session = await asyncio.to_thread(session_store.create, user_id=user_id, session_id=session_id)

    # Stamp the utterance time + turn id onto the row (migration 008 columns).
    # Fail-soft: persist_message drops these if the columns don't exist yet.
    extra = {"client_ts": body.client_ts, "turn_id": body.turn_id}
    extra = {k: v for k, v in extra.items() if v}
    session.add_message(
        body.role, body.content, source=body.source or "text", extra=extra or None
    )

    return {
        "ok": True,
        "session_id": session.id,
        "message_count": len(session.messages),
    }


# ── Game mode: the student plays against the coach ────────────────────────


def _get_game_board_or_404(session, board_id: str):
    board = session.get_board(board_id)
    if board is None or board.kind != "game" or not board.game_state:
        raise HTTPException(status_code=404, detail="Game not found")
    return board


@app.post("/api/coach/sessions/{session_id}/game")
async def coach_game_start(session_id: str, body: CoachGameStartRequest, request: Request):
    """Start a game against the coach on a new, active board of kind ``game``."""
    from src import game_mode

    session = await _get_session_or_404(session_id, request)
    loop = asyncio.get_event_loop()
    try:
        _, payload = await loop.run_in_executor(
            None, lambda: game_mode.start_game(session, body.color, body.elo, body.comment_mode, in_turn=False,
                                               start_fen=(body.start_fen or "").strip() or None))
    except game_mode.GameError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:  # noqa: BLE001 — engine failure
        logger.exception("game start failed")
        raise HTTPException(status_code=503, detail=f"The engine is unavailable: {exc}")
    return payload


@app.post("/api/coach/sessions/{session_id}/game/{board_id}/move")
async def coach_game_move(session_id: str, board_id: str, body: CoachGameMoveRequest, request: Request):
    """The student's move: verdict + the engine's reply, or the game's end."""
    from src import game_mode

    session = await _get_session_or_404(session_id, request)
    board = _get_game_board_or_404(session, board_id)
    loop = asyncio.get_event_loop()
    try:
        return await loop.run_in_executor(None, lambda: game_mode.play_move(session, board, body.move))
    except game_mode.GameError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:  # noqa: BLE001
        logger.exception("game move failed")
        raise HTTPException(status_code=503, detail=f"The engine is unavailable: {exc}")


@app.post("/api/coach/sessions/{session_id}/game/{board_id}/resign")
async def coach_game_resign(session_id: str, board_id: str, request: Request):
    from src import game_mode

    session = await _get_session_or_404(session_id, request)
    board = _get_game_board_or_404(session, board_id)
    try:
        return game_mode.resign(session, board)
    except game_mode.GameError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/api/coach/sessions/{session_id}/game/{board_id}/takeback")
async def coach_game_takeback(session_id: str, board_id: str, request: Request):
    from src import game_mode

    session = await _get_session_or_404(session_id, request)
    board = _get_game_board_or_404(session, board_id)
    try:
        return game_mode.takeback(session, board)
    except game_mode.GameError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


class CoachGameContinueRequest(CoachRequest):
    ply: int = 0   # the game goes on from the position after this many plies (the move panel's «continue from here»)
    line: Optional[list[str]] = None  # …or from a side line on the board: its moves from the start (26.10)


@app.post("/api/coach/sessions/{session_id}/game/{board_id}/continue")
async def coach_game_continue(session_id: str, board_id: str, body: CoachGameContinueRequest, request: Request):
    """The game cut back to an earlier position of its own record and continued from there (26.10): the
    later moves are undone; if the engine is then to move, it moves."""
    from src import game_mode

    session = await _get_session_or_404(session_id, request)
    board = _get_game_board_or_404(session, board_id)
    try:
        if body.line:
            return game_mode.continue_from_line(session, board, body.line)
        return game_mode.truncate(session, board, body.ply)
    except game_mode.GameError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/api/coach/sessions/{session_id}/game/{board_id}/comment")
async def coach_game_comment(session_id: str, board_id: str, body: CoachGameCommentRequest, request: Request):
    """The coach's short remark after a move or at the end — streamed like a
    chat answer (``delta`` frames, then ``done``), tool-free and fast, stored
    in the session as an assistant message so the conversation keeps it."""
    from src import game_mode
    from src.quick_reply import stream_completion

    user_id = _get_user_id(request)
    session = await _get_session_or_404(session_id, request)
    board = _get_game_board_or_404(session, board_id)
    comment_language = _session_language(session, body.locale)[0]
    messages = game_mode.comment_prompt(board, comment_language, body.event, spoken=bool(body.speech))
    model = quick_model()
    loop = asyncio.get_event_loop()
    # The comment is checked on the board like a chat answer (2026-10-05; the
    # client's complaint came from this mode): a wrong sentence is not shown — a
    # comment is two sentences, a rewrite would double its time — and a comment
    # lost whole becomes the plain facts of the move (game_mode.fallback_comment).
    from src.answer_check import CheckContext, SentenceGate

    state = board.game_state or {}
    student = chess.WHITE if state.get("student_color") == "white" else chess.BLACK
    check_ctx = CheckContext.from_fens([board.fen], [board.pgn] if board.pgn else [], student_color=student)
    check_ctx.language = comment_language
    # The relation checker records here (shadow); a flag cuts only when the sentence is false on the board as it
    # stands too — the second context, with no record to pick a moment from (answer_check_relations._false_now_too).
    check_ctx.relation_surface = "game"
    try:
        check_ctx.comment_now = CheckContext.from_fens([board.fen], [], student_color=student)
        check_ctx.comment_now.language = comment_language
    except Exception:  # noqa: BLE001 — the surface is then recorded only, as before
        check_ctx.comment_now = None
    # The game's own record, as the chat path gives it (fix 01.11): the game-record detectors (who took what, what
    # was given up, the material by the record) judge a comment against the moves of this game — without them every
    # one of them was silent here. Only a record that leads to the board's position: a comment is about that board.
    moves = list(state.get("moves") or []) if not state.get("start_fen") else []  # a set position: no record to read
    # its own switch (review-wiring2 01.11): off, a comment's context is main's — no game record, so main's own checks
    # that read one (the opening identity) stay off on comments too
    if moves and _record_leads_to(moves, board.fen) and config.detector_mode("comment_record") != "off":
        check_ctx.game_moves = moves
        check_ctx.game_engine_moves = _engine_moves(state)
    gate = SentenceGate(check_ctx, enabled=bool(config.COACH_ANSWER_CHECK))

    def _eval_now() -> Optional[float]:
        """The engine's evaluation of the board the comment is about, in pawns from White's side: «ты сохранил
        преимущество» was told with the student two pawns down (tester 25.11) and no check had the number. The game
        asks for the same evaluation on the student's next move, so the search is not spent twice."""
        try:
            if state.get("status") != "playing" or not board.fen:
                return None
            cp, _ = game_mode._evaluate(board.fen, student)
            return (cp if student == chess.WHITE else -cp) / 100.0
        except Exception:  # noqa: BLE001 — the comment is then checked without the evaluation
            logger.debug("game comment: the evaluation failed", exc_info=True)
            return None

    async def event_stream():
        queue: asyncio.Queue = asyncio.Queue()
        sentinel = object()
        eval_future = loop.run_in_executor(None, _eval_now)

        def _on_delta(text):
            if text:
                loop.call_soon_threadsafe(queue.put_nowait, text)

        def _run():
            try:
                return stream_completion(
                    model=model, api_key=os.environ.get("OPENROUTER_API_KEY", ""),
                    messages=messages, on_delta=_on_delta, timeout_s=12.0, max_tokens=160,
                    temperature=0.5,
                )
            finally:
                loop.call_soon_threadsafe(queue.put_nowait, sentinel)

        shown: list[str] = []
        dropped: list[dict] = []

        after_drop = [0]

        def _frames(pairs):
            frames = []
            for piece, issues, sentence in pairs:
                if issues:
                    logger.info("answer check (game comment): %s | %s", "; ".join(issues), sentence.strip()[:200])
                    dropped.append({"sentence": sentence.strip()[:300], "issues": issues})
                    continue
                if dropped and len(dropped) > after_drop[0]:
                    after_drop[0] = len(dropped)
                    piece = strip_leaning_start(piece)  # «Затем…» after the sentence left out
                shown.append(piece)
                frames.append(_sse({"delta": piece}))
            return frames

        future = loop.run_in_executor(None, _run)
        parts: list[str] = []
        while True:
            item = await queue.get()
            if item is sentinel:
                break
            if not parts:
                # The first words are here: the evaluation is usually ready (it began with the model's call); a
                # second for it at most, then the comment is checked without it.
                try:
                    check_ctx.engine_eval = await asyncio.wait_for(asyncio.shield(eval_future), timeout=1.0)
                except Exception:  # noqa: BLE001
                    check_ctx.engine_eval = None
            parts.append(item)
            for frame in _frames(gate.feed(item)):
                yield frame
        for frame in _frames(gate.flush()):
            yield frame
        reply = await future
        text = "".join(shown).strip()
        if not text and dropped:
            text = game_mode.fallback_comment(board, comment_language, body.event)
            yield _sse({"delta": text})
        if dropped:
            log_event("answer_check", surface="game", user_id=user_id, session_id=session.id, model=model,
                      payload={"path": "game/comment", "dropped": dropped[:3], "fallback": not shown})
        try:  # what the relation checker recorded in the comment (shadow) — for review, as the text turn's event
            from src.answer_check_relations import log_record as relation_log_record

            relation_record = relation_log_record(check_ctx)
            if relation_record:
                log_event("relation_check", severity="warn" if relation_record["relation_errors"] else "info",
                          surface="game", user_id=user_id, session_id=session.id, model=model,
                          payload={"path": "game/comment", **relation_record})
        except Exception:  # noqa: BLE001 — bookkeeping never breaks a comment
            logger.debug("relation check: the game comment's record failed", exc_info=True)
        try:  # the shadow detectors' records of the comment (review-wiring2 01.11: they were lost on this surface)
            from src.answer_check import shadow_event_payload

            shadow_record = shadow_event_payload(check_ctx)
            if shadow_record:
                log_event("detector_shadow", surface="game", user_id=user_id, session_id=session.id, model=model,
                          payload={"path": "game/comment", **shadow_record})
        except Exception:  # noqa: BLE001
            logger.debug("detector shadow: the game comment's record failed", exc_info=True)
        if reply is not None and reply.error and not text:
            log_event("llm_error", severity="warn", surface="game", user_id=user_id, session_id=session.id,
                      model=model, ok=False, error_code=str(reply.error)[:80],
                      payload={"path": "game/comment"})
            yield _sse({"error": _student_error_text(comment_language)})
            return
        if reply is not None and (reply.prompt_tokens or reply.completion_tokens):
            threading.Thread(
                target=_do_record_usage,
                args=(user_id, session.id, model, reply.prompt_tokens, reply.completion_tokens, "game", None, 0),
                daemon=True,
            ).start()
        if text:
            session.add_message("assistant", text, source="game")
        yield _sse({"done": True, "session_id": session.id, "board_id": board.id})

    return StreamingResponse(event_stream(), media_type="text/event-stream")


@app.post("/api/coach/import-url")
async def coach_import_url(body: CoachImportUrlRequest, request: Request):
    """A game by its Lichess / Chess.com link — for the web page's paste path.

    The page loads the returned PGN on the board itself (no model turn), the
    same way a pasted PGN is handled. 400 for a link that is not a game or a
    game that cannot be fetched, 502 when the site is unreachable.
    """
    _get_user_id(request)
    from src.tools.game_url import GameUrlError, fetch_game_by_url

    url = (body.url or "").strip()
    loop = asyncio.get_event_loop()
    try:
        import functools

        username = (body.username or "").strip() or None
        return await loop.run_in_executor(None, functools.partial(fetch_game_by_url, url, username=username))
    except GameUrlError as exc:
        # The detail is the code the page says in the student's language (src/tools/game_url.GameUrlError, 28.11).
        raise HTTPException(status_code=502 if exc.code.startswith("unreachable:") else 400, detail=exc.code)
    except Exception as exc:  # noqa: BLE001 — network / upstream failure
        logger.warning("import-url failed for %s: %s", url[:120], exc)
        raise HTTPException(status_code=502, detail="unreachable:")


@app.post("/api/coach/feedback")
async def coach_feedback(body: CoachFeedbackRequest, request: Request):
    """Record an explicit 👍/👎 on a coach answer — **LOG-ONLY** signal.

    Stored for later analysis; never read in the serving path and never alters
    prompts, routing, memory, or rewards. Fail-open: a Supabase outage still
    returns 200 ``{persisted: false}`` after spooling the feedback event, and
    the endpoint never 500s on a sink failure (it must not block or slow a turn).

    ``rating 1|-1`` UPSERTs the verdict on ``(user_id, turn_id)``; ``rating 0``
    is a retraction that DELETEs the row.
    """
    user_id = _get_user_id(request)

    # Light abuse guard: cap the overall body (comment is the only growable field).
    content_length = request.headers.get("content-length")
    if content_length is not None:
        try:
            if int(content_length) > 8192:
                raise HTTPException(status_code=400, detail="body too large")
        except ValueError:
            pass

    turn_id = (body.turn_id or "").strip()
    if not turn_id or len(turn_id) > 64:
        raise HTTPException(status_code=400, detail="turn_id required (<=64 chars)")
    if body.rating not in (-1, 0, 1):
        raise HTTPException(status_code=400, detail="rating must be 1, -1, or 0")

    surface = body.surface or "text"
    if surface not in ("text", "voice", "review"):
        raise HTTPException(status_code=400, detail="invalid surface")

    comment = body.comment
    if comment is not None:
        # Abuse guard: reject absurdly long comments pre-truncation, then cap the
        # rest to the persisted length (see coach_feedback.COMMENT_MAX).
        if len(comment) > 2000:
            raise HTTPException(status_code=400, detail="comment too long")
        comment = comment[:500]

    # rating 0 = retraction (DELETE); 1|-1 = UPSERT the verdict. Both best-effort.
    if body.rating == 0:
        persisted = delete_feedback(user_id, turn_id)
    else:
        persisted = upsert_feedback(
            user_id,
            turn_id,
            body.rating,
            session_id=body.session_id,
            comment=comment,
            surface=surface,
            client_ts=body.client_ts,
        )

    # Dual-sink event (spool + coach_events). No comment text in the payload —
    # only whether one was present (sycophancy guard: thumbs are a signal, never
    # a training reward, and free-text must not leak into the event stream).
    log_event(
        "feedback",
        surface=surface,
        user_id=user_id,
        session_id=body.session_id,
        turn_id=turn_id,
        payload={
            "rating": body.rating,
            "surface": surface,
            "has_comment": bool(comment),
        },
    )

    return {"ok": True, "persisted": persisted}


# ── /api/coach/analysis* routes ────────────────────────────────────────
#
# These mirror the Flask /api/chat/analysis contract (backend/api/chat.py) so
# the frontend can swap its base path drop-in. A Hermes "session" IS the
# conversation, so `conversation_id` maps 1:1 onto a session id. They reuse the
# existing agentic loop, session persistence, rate limiter, and board-analysis
# injection — no parallel LLM path.


# The page's grounding for a click-analysis (master stats, ChessDB candidates,
# engine lines) travels apart from ``query``: glued onto it, it passed the
# 2000-character query cap and every click got 400 (2026-10-28).
ANALYSIS_CONTEXT_MAX = 12000


_ANALYSIS_FIELDS = frozenset({"fen", "query", "conversation_id", "context_type", "context_note"})


def _validate_analysis_body(data: Optional[dict]):
    """Validate an analysis request body against the Flask contract.

    Returns (fen, query, conversation_id, context_type, context_note) on
    success, or a JSONResponse (400) to return directly on failure.
    """
    if not data or "fen" not in data or "query" not in data:
        return JSONResponse(
            status_code=400,
            content={"success": False, "error": "Missing required fields: fen, query"},
        )
    # Read as raw JSON, so no body model logs what this Hermes does not read (src/request_skew.py).
    unknown = [k for k in data if k not in _ANALYSIS_FIELDS] if isinstance(data, dict) else []
    if unknown:
        note_unknown_fields(unknown, model="the analysis request")
    fen = data["fen"]
    query = (data.get("query") or "").strip()
    conversation_id = data.get("conversation_id")
    context_type = data.get("context_type", "analysis")

    if not query:
        return JSONResponse(
            status_code=400,
            content={"success": False, "error": "Query cannot be empty"},
        )
    if len(query) > 2000:
        return JSONResponse(
            status_code=400,
            content={"success": False, "error": "Query too long (max 2000 characters)"},
        )
    context_note = data.get("context_note")
    if context_note is not None and not isinstance(context_note, str):
        return JSONResponse(
            status_code=400,
            content={"success": False, "error": "context_note must be a string"},
        )
    context_note = (context_note or "").strip() or None
    if context_note and len(context_note) > ANALYSIS_CONTEXT_MAX:
        return JSONResponse(
            status_code=400,
            content={
                "success": False,
                "error": f"Context too long (max {ANALYSIS_CONTEXT_MAX} characters)",
            },
        )
    return fen, query, conversation_id, context_type, context_note


def _check_analysis_rate_limit(request: Request, user_id: str):
    """Enforce the per-user rate limit for analysis calls.

    Returns the limiter info dict when allowed, or a JSONResponse (429) matching
    the Flask contract ({"success": false, "error": ..., "rate_limited": true}).
    """
    tier = get_user_tier(request)
    allowed, info = rate_limiter.check(user_id, tier)
    if not allowed:
        return JSONResponse(
            status_code=429,
            content={
                "success": False,
                "error": (
                    f"Rate limit exceeded for {tier} tier. "
                    f"Limit: {info['limit']} requests per minute."
                ),
                "rate_limited": True,
            },
        )
    return info


def _resolve_analysis_session(user_id: str, conversation_id: Optional[str]):
    """Reuse an owned conversation or create a new one.

    Returns the session, or a JSONResponse (404) if a conversation_id was given
    that the user does not own.
    """
    if conversation_id:
        session = session_store.get(conversation_id, user_id)
        if session is None:
            return JSONResponse(
                status_code=404,
                content={
                    "success": False,
                    "error": "Conversation not found or access denied",
                },
            )
        return session
    return session_store.create(user_id=user_id)


def _prepare_analysis_turn(session, fen: str, query: str, context_note: Optional[str] = None):
    """Set the board, record the user message, and build the agent inputs.

    Returns (agent, augmented_message). The system prompt is built with the FEN
    so the <board_analysis> tactical context is auto-injected. ``context_note``
    reaches the model for this turn only — history keeps the request itself.
    """
    if fen:
        try:
            session.set_board_state(fen)
        except ValueError:
            pass  # ignore invalid FEN, keep existing board state

    session.add_message("user", query)

    profile = load_user_profile(session.user_id)
    system_prompt = build_system_prompt(
        soul_content=_soul_content,
        user_profile=profile,
        board_fen=session.board_state,
    )
    model = _resolve_model(None, query)

    # Prepend recent conversation history (excluding the just-added user message)
    # so multi-turn analysis threads keep context — mirrors coach_chat.
    history_messages = session.messages[:-1]
    # The game review's own request names a move's label in English only: the model is told how the student's
    # screen shows the labels (src/review_request.py, tester 10.12: «получил оценку «excellent»»).
    from src.review_request import labels_note

    context_note = "\n\n".join(part for part in (context_note, labels_note(query)) if part) or None
    current = f"{context_note}\n\n{query}" if context_note else query
    if history_messages:
        recent = history_messages[-20:]
        history_text = "\n".join(f"[{m.role}]: {m.content}" for m in recent)
        augmented = (
            f"Previous conversation:\n{history_text}\n\nCurrent message:\n{current}"
        )
    else:
        augmented = current

    agent = _create_agent(
        model=model, system_prompt=system_prompt, session_id=session.id,
        user_query=query, fallback_model=_turn_fallback_model(model),
    )
    return agent, augmented


async def _stream_agent_tokens(agent, message: str):
    """Run agent.chat in an executor, bridging its token callback to the loop.

    Yields ("delta", text) as tokens arrive, then a terminal ("result", text)
    or ("error", message). Reuses the same queue-bridge pattern as coach_chat.
    """
    loop = asyncio.get_event_loop()
    queue: asyncio.Queue = asyncio.Queue()
    sentinel = object()

    def _on_delta(text):
        if text:
            loop.call_soon_threadsafe(queue.put_nowait, ("delta", text))

    def _run():
        try:
            result = agent.chat(message, stream_callback=_on_delta)
            loop.call_soon_threadsafe(queue.put_nowait, ("result", result))
        except Exception as exc:  # noqa: BLE001 — surfaced as a terminal item
            loop.call_soon_threadsafe(queue.put_nowait, ("error", str(exc)))
        finally:
            loop.call_soon_threadsafe(queue.put_nowait, sentinel)

    future = loop.run_in_executor(None, _run)
    while True:
        item = await queue.get()
        if item is sentinel:
            break
        yield item
    await future  # ensure the executor thread has fully unwound


@app.post("/api/coach/analysis")
async def coach_analysis(request: Request):
    """Non-streaming position/game analysis — mirrors Flask /api/chat/analysis."""
    user_id = _get_user_id(request)

    try:
        data = await request.json()
    except Exception:
        data = None

    validated = _validate_analysis_body(data)
    if isinstance(validated, JSONResponse):
        return validated
    fen, query, conversation_id, _context_type, context_note = validated

    limited = _check_analysis_rate_limit(request, user_id)
    if isinstance(limited, JSONResponse):
        return limited
    usage_info = limited

    session = await asyncio.to_thread(_resolve_analysis_session, user_id, conversation_id)
    if isinstance(session, JSONResponse):
        return session

    agent, augmented = await asyncio.to_thread(
        _prepare_analysis_turn, session, fen, query, context_note
    )

    loop = asyncio.get_event_loop()
    try:
        response_text = await loop.run_in_executor(None, agent.chat, augmented)
    except Exception as exc:
        logger.error("Analysis agent error: %s", exc, exc_info=True)
        diag.record(
            "agent_error",
            request_id=getattr(request.state, "request_id", None),
            message="analysis agent.chat raised",
            exc=exc,
            path="/api/coach/analysis",
        )
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": f"Agent error: {exc}"},
        )

    if not response_text:
        diag.record(
            "empty_response",
            request_id=getattr(request.state, "request_id", None),
            level="warning",
            message="analysis agent returned empty text; served fallback",
            path="/api/coach/analysis",
        )
        response_text = "I wasn't able to generate a response. Please try again."

    # The same marks the stream turns into board_actions; here they reached
    # the /position, /game, /puzzle click-analysis text raw (2026-10-28).
    response_text, board_actions = strip_markup(response_text, fen)

    # Record real token usage for this turn (fire-and-forget; never blocks/raises)
    _record_turn_usage(
        agent, user_id, session.id, getattr(agent, "model", "unknown"),
        surface=_context_type,
    )

    session.add_message("assistant", response_text)
    tokens_used = len(response_text) // 4

    return {
        "success": True,
        "response": response_text,
        "board_actions": board_actions,
        "conversation_id": session.id,
        "tokens_used": tokens_used,
        "usage": {
            "hourly_remaining": usage_info["remaining"],
            "daily_remaining": usage_info["remaining"],
            "tier": usage_info["tier"],
        },
    }


@app.post("/api/coach/analysis/stream")
async def coach_analysis_stream(request: Request):
    """Streaming position/game analysis — mirrors Flask /api/chat/analysis/stream.

    Emits `{"delta": ...}` per token, then a final
    `{"done": true, "conversation_id": ..., "tokens_used": ...}`. On failure a
    single `{"error": ...}` frame is emitted instead of the trailing done event.
    """
    user_id = _get_user_id(request)

    try:
        data = await request.json()
    except Exception:
        data = None

    validated = _validate_analysis_body(data)
    if isinstance(validated, JSONResponse):
        return validated
    fen, query, conversation_id, _context_type, context_note = validated

    limited = _check_analysis_rate_limit(request, user_id)
    if isinstance(limited, JSONResponse):
        return limited

    session = await asyncio.to_thread(_resolve_analysis_session, user_id, conversation_id)
    if isinstance(session, JSONResponse):
        return session

    agent, augmented = await asyncio.to_thread(
        _prepare_analysis_turn, session, fen, query, context_note
    )

    async def event_stream():
        streamed_any = False
        result_text = None
        error_msg = None
        # Inline [[arrows: …]] / [[squares: …]] marks become board_actions frames
        # and never reach the text — the Review "Explain" bubble showed them raw
        # (production, 2026-10-21).
        markup = MarkupFilter(fen)

        async for kind, payload in _stream_agent_tokens(agent, augmented):
            if kind == "delta":
                streamed_any = True
                text, mark_actions = markup.feed(payload)
                for action in mark_actions:
                    yield _sse({"board_actions": [action]})
                if text:
                    yield _sse({"delta": text})
            elif kind == "result":
                result_text = payload
            elif kind == "error":
                error_msg = payload

        if error_msg is not None:
            yield _sse({"error": f"Agent error: {error_msg}"})
            return

        response_text = (
            result_text or "I wasn't able to generate a response. Please try again."
        )

        if streamed_any:
            tail = markup.flush()
            if tail:
                yield _sse({"delta": tail})
            response_text, _ = strip_markup(response_text, fen)
        else:
            # No tokens streamed (tool-only turn / no callback support): emit the
            # full text once so concatenated deltas reconstruct the whole message.
            response_text, mark_actions = strip_markup(response_text, fen)
            for action in mark_actions:
                yield _sse({"board_actions": [action]})
            yield _sse({"delta": response_text})

        # Record real token usage for this turn (fire-and-forget; never blocks)
        _record_turn_usage(
            agent, user_id, session.id, getattr(agent, "model", "unknown"),
            surface=_context_type,
        )

        session.add_message("assistant", response_text)
        tokens_used = len(response_text) // 4

        yield _sse(
            {
                "done": True,
                "conversation_id": session.id,
                "tokens_used": tokens_used,
            }
        )

    return StreamingResponse(event_stream(), media_type="text/event-stream")


@app.get("/api/coach/history/{conversation_id}")
async def coach_history(conversation_id: str, request: Request):
    """Return a conversation's messages — mirrors Flask /api/chat/history/<id>.

    Thin wrapper over the same session persistence used by
    /api/coach/sessions/{id}/messages; 404 if the user does not own it.
    """
    user_id = _get_user_id(request)
    session = await asyncio.to_thread(session_store.get, conversation_id, user_id)
    if session is None:
        return JSONResponse(
            status_code=404,
            content={
                "success": False,
                "error": "Conversation not found or access denied",
            },
        )

    updated_at = (
        session.messages[-1].timestamp if session.messages else session.created_at
    )
    return {
        "success": True,
        "conversation": {
            "id": session.id,
            "type": "analysis",
            "created_at": session.created_at,
            "updated_at": updated_at,
        },
        "messages": [
            {"role": m.role, "content": m.content, "timestamp": m.timestamp}
            for m in session.messages
        ],
    }


@app.get("/api/coach/profile")
async def coach_get_profile(request: Request):
    """Get the user's coaching profile."""
    user_id = _get_user_id(request)
    profile = await asyncio.to_thread(_get_voice_profile, user_id)
    return profile.model_dump()


@app.get("/api/coach/daily-plan")
async def coach_daily_plan(request: Request):
    """Today's plan for the coach's home screen (src/daily_plan.py): stored data only, no model
    call; a source that is not read within the budget is left out."""
    from src.daily_plan import load_daily_plan

    user_id = _get_user_id(request)
    return await asyncio.to_thread(load_daily_plan, user_id)


@app.put("/api/coach/profile")
async def coach_update_profile(request: Request):
    """Update the user's coaching profile."""
    user_id = _get_user_id(request)
    body = await request.json()
    profile = UserProfile(
        user_id=user_id,
        rating=body.get("rating", 1200),
        goals=body.get("goals", []),
        preferred_openings=body.get("preferred_openings", []),
        weaknesses=body.get("weaknesses", []),
        style=body.get("style", "unknown"),
    )
    save_user_profile(profile)
    _forget_profile(user_id)
    return profile.model_dump()


# ── Cost monitoring endpoint ───────────────────────────────────────────


@app.get("/api/coach/usage")
async def coach_usage(request: Request):
    """Get LLM token usage breakdown for the current user."""
    user_id = _get_user_id(request)
    return cost_monitor.get_user_usage(user_id)


# ── Voice latency metrics ingest ───────────────────────────────────────


@app.post("/api/coach/metrics")
async def coach_metrics(request: Request):
    """Ingest a voice-latency beacon from the coach client.

    Best-effort: bad fields are clamped or dropped and the endpoint always
    returns 204 (never a 5xx), so a broken beacon never disrupts the client.
    """
    user_id = _get_user_id(request)  # match the other /api/coach/* endpoints

    raw = await request.body()
    if raw and len(raw) <= MAX_BODY_BYTES:
        try:
            payload = json.loads(raw)
        except (json.JSONDecodeError, ValueError):
            payload = None
        record_metric(payload)  # JSONL telemetry (unchanged)

        # Session-lifecycle metering: on the `end` beacon, record one voice
        # session row (with duration) into token_usage. Uses the sanitized
        # record so the sessionId/session_ms are already validated & clamped.
        record = sanitize_metric(payload)
        if record is not None and record.get("event") == "end":
            record_voice_event(
                user_id,
                record.get("sessionId"),
                duration_ms=record.get("session_ms"),
            )
        elif record is not None and record.get("event") == "usage":
            record_voice_usage(
                user_id,
                record.get("sessionId"),
                prompt_tokens=int(record.get("prompt_tokens") or 0),
                completion_tokens=int(record.get("completion_tokens") or 0),
                cached_tokens=int(record.get("cached_tokens") or 0),
                model=record.get("model"),
                turn_id=record.get("turn_id"),
            )

        # Phase 2: also persist the beacon to coach_events (same taxonomy as the
        # text loop). Fail-open — an event-log error must never 500 the endpoint,
        # and each request maps at most one beacon so nothing is double-logged.
        try:
            evt = beacon_to_event(payload, user_id)
            if evt is not None:
                log_event(**evt)
        except Exception:  # pragma: no cover - defensive: telemetry never 5xx
            logger.debug("coach_events beacon mapping failed", exc_info=True)

    return Response(status_code=204)


# ── Voice minutes quota ledger ─────────────────────────────────────────
# Internal routes (called only by the Next.js coach proxies, which resolve the
# user server-side). Voice Mode is metered by minutes per calendar month; text
# chat is unlimited. Auth mirrors the rest of Hermes: the shared API key when
# one is configured (no-op otherwise), plus a required user identity.


@app.post("/internal/voice/heartbeat")
async def voice_heartbeat(body: VoiceHeartbeatRequest, request: Request):
    """Accumulate a live session's spoken seconds into the voice ledger.

    Idempotent-ish: a single heartbeat delta is capped at 120s server-side so a
    replayed/bad beacon can't inflate usage. Never raises on a storage failure —
    the ledger falls back to its in-memory store and logs a warning.
    """
    _verify_api_key(request)
    voice_quota_ledger.record_heartbeat(
        body.user_id, body.session_id, body.seconds_delta
    )
    return {"ok": True}


@app.get("/internal/voice/quota")
async def voice_quota(
    request: Request, user_id: str, tier: str = DEFAULT_TIER, enforce: bool = False
):
    """Return the user's monthly voice quota state for ``tier``.

    ``{limit_seconds, used_seconds, remaining_seconds, month_key, unlimited}``.
    ``limit_seconds``/``remaining_seconds`` are ``None`` when the tier is
    unlimited. Reads degrade to the in-memory fallback on a Supabase error.

    ``enforce=true`` marks this as the mint enforcement check: when the user is
    out of minutes a ``quota_exhausted`` coach event is emitted (Phase 2). Plain
    display reads (``enforce`` absent) never emit, so the event isn't spammed.
    """
    _verify_api_key(request)
    quota = voice_quota_ledger.get_quota(user_id, tier)
    if enforce:
        voice_quota_ledger.check_exhausted(user_id, tier, quota=quota)
    return quota


# ── Analytics endpoint ─────────────────────────────────────────────────


@app.get("/api/coach/analytics")
async def coach_analytics(request: Request):
    """Get usage analytics (admin: all users, user: own data).

    Aggregated from Supabase (coach_events / token_usage / voice_usage) rather
    than process memory, so a Hermes restart no longer resets the numbers. The
    admin result is memoised for 60s to survive dashboard refresh loops. Fetches
    run off the event loop; a Supabase hiccup yields empty aggregates, never a
    5xx.
    """
    user_id = _get_user_id(request)
    if request.headers.get("x-admin") == "true":
        if not _is_admin_request(request):
            raise HTTPException(status_code=403, detail="Admin scope requires a valid admin token")
        return await asyncio.to_thread(get_admin_analytics_cached)
    return await asyncio.to_thread(compute_user_analytics, user_id)


# ── Billing endpoints ─────────────────────────────────────────────────


@app.post("/api/coach/create-checkout-session")
async def coach_create_checkout(body: CheckoutRequest, request: Request):
    """Create a Whop checkout URL for subscription."""
    user_id = _get_user_id(request)
    await enforce_rate_limit(request)

    kwargs = {"user_id": user_id, "tier": body.tier}
    if body.redirect_url:
        kwargs["redirect_url"] = body.redirect_url

    result = create_checkout_session(**kwargs)
    if "error" in result:
        raise HTTPException(status_code=400, detail=result["error"])
    return result


@app.get("/api/coach/subscription-status")
async def coach_subscription_status(request: Request):
    """Get current subscription status for the user."""
    user_id = _get_user_id(request)
    info = get_subscription_status(user_id)
    return info.model_dump()


@app.post("/api/coach/whop-webhook")
async def whop_webhook(request: Request):
    """Handle Whop webhook events (signature-verified, like the Next.js webhook)."""
    payload = await request.body()
    verdict = verify_whop_signature(
        payload,
        request.headers.get("x-whop-signature"),
        os.environ.get("WHOP_WEBHOOK_SECRET", ""),
    )
    if verdict == "no_secret":
        logger.error("whop webhook rejected: WHOP_WEBHOOK_SECRET is not configured")
        raise HTTPException(status_code=500, detail="Webhook secret not configured")
    if verdict != "ok":
        raise HTTPException(status_code=401, detail=f"Invalid webhook signature ({verdict})")
    result = handle_webhook_event(payload)
    if "error" in result:
        raise HTTPException(status_code=400, detail=result["error"])
    return result


def main():
    """Entry point for running the server."""
    port = get_port(_config)
    uvicorn.run(
        "src.server:app",
        host="0.0.0.0",
        port=port,
        log_level="info",
        workers=1,
    )


if __name__ == "__main__":
    main()
