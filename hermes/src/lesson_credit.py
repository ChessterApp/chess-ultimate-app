"""A lesson's task solved at the coach is a task solved in the lesson — both ways (30.11).

Tester 28.11: «решил у тренера первое задание урока "Слон", тренер сам пишет, что это задание из урока. Но в
Обучении в уроке "Слон" прогресс 0/12. Ребёнок решит задачу с тренером, а потом в уроке её придётся решать заново».
The lesson page keeps a task's completion in ``user_puzzle_progress`` (one row per student and task — the site's
backend, ``backend/api/puzzles.py`` ``complete_puzzle``); the coach read the programme and never wrote there.

* ``solved(user, lesson, n)`` — the coach's task ``site:<lesson>:<n>`` was solved on the board (the session's record
  of tasks says so, src/tasks.py): the same row the lesson page writes — ``user_id``, ``puzzle_id``, ``completed_at``.
  Nothing else: the lesson is not marked complete from here and no XP is given — finishing the lesson stays the
  lesson page's own («Завершить урок»), which sees every task done and offers it.
* ``done(user, lesson)`` — the numbers of the lesson's tasks the student has completed, wherever they did: the coach
  does not hand out a task of the lesson that is already solved there.

Fail-open both ways (no Supabase, a table missing, a timeout: nothing is written, nothing is hidden) and switched off
by ``COACH_LESSON_CREDIT=0``. A solution the system showed is not a task solved (the record's ``shown``), so it is
never written.
"""

from __future__ import annotations

import logging
import os
import re
import threading
import time
from datetime import datetime, timezone
from typing import Optional

import httpx

from src import supabase_http as _supabase_http

logger = logging.getLogger(__name__)

TIMEOUT = 8
# The student's completed tasks of a lesson are read at most once in this many seconds (a turn asks more than once).
DONE_TTL_S = 20.0
_TASK_ID = re.compile(r"^site:(?P<lesson>[^:]+):(?P<n>\d+)$")
_done_cache: dict = {}
_lock = threading.Lock()


def _sb():
    return _supabase_http.client() or httpx


def enabled() -> bool:
    from src import config

    return bool(getattr(config, "COACH_LESSON_CREDIT", True)
                and os.environ.get("SUPABASE_URL") and os.environ.get("SUPABASE_SERVICE_KEY"))


def _headers() -> dict:
    key = os.environ.get("SUPABASE_SERVICE_KEY", "")
    return {"apikey": key, "Authorization": f"Bearer {key}", "Content-Type": "application/json"}


def task_of(puzzle_id) -> Optional[tuple]:
    """(lesson id, the task's number in the lesson) of the coach's id of a lesson's task, or None for any other."""
    m = _TASK_ID.match(str(puzzle_id or ""))
    return (m.group("lesson"), int(m.group("n"))) if m else None


def _rows(lesson_id: str) -> Optional[list]:
    """The lesson's tasks in their order — the ids of their rows; the coach numbers them 1, 2, 3… in this order
    (src/tools/learning_path.get_lesson). None when the read failed."""
    try:
        resp = _sb().get(
            f"{os.environ.get('SUPABASE_URL', '')}/rest/v1/lesson_puzzles",
            params={"lesson_id": f"eq.{lesson_id}", "select": "id,order_index", "order": "order_index.asc"},
            headers=_headers(), timeout=TIMEOUT)
        resp.raise_for_status()
        rows = sorted(resp.json() or [], key=lambda r: r.get("order_index") or 0)
        return [r["id"] for r in rows if r.get("id")]
    except Exception:  # noqa: BLE001
        logger.debug("lesson credit: the tasks of lesson %s were not read", lesson_id, exc_info=True)
        return None


def solved(user_id: Optional[str], lesson_id: str, n: int) -> bool:
    """Write that *user_id* completed task *n* of *lesson_id* — the row the lesson page writes. True when written."""
    if not enabled() or not user_id or n < 1:
        return False
    rows = _rows(lesson_id)
    if not rows or n > len(rows):
        return False
    now = datetime.now(timezone.utc).isoformat()
    try:
        resp = _sb().post(
            f"{os.environ.get('SUPABASE_URL', '')}/rest/v1/user_puzzle_progress",
            params={"on_conflict": "user_id,puzzle_id"},
            json={"user_id": user_id, "puzzle_id": rows[n - 1], "completed_at": now, "updated_at": now, "attempts": 1},
            headers={**_headers(), "Prefer": "resolution=merge-duplicates,return=minimal"}, timeout=TIMEOUT)
        resp.raise_for_status()
    except Exception as exc:  # noqa: BLE001 — the task stays solved at the coach; the lesson page shows it unsolved
        logger.warning("lesson credit: task %s of lesson %s was not written for %s: %s", n, lesson_id, user_id, exc)
        return False
    with _lock:
        _done_cache.pop((user_id, lesson_id), None)
    logger.info("lesson credit: task %s of lesson %s solved at the coach (%s)", n, lesson_id, user_id)
    return True


def solved_in_background(user_id: Optional[str], puzzle_id) -> bool:
    """The coach's task *puzzle_id* was solved on the board: credited to its lesson off the turn's thread. False
    when it is not a lesson's task or the credit is off."""
    task = task_of(puzzle_id)
    if task is None or not user_id or not enabled():
        return False
    threading.Thread(target=solved, args=(user_id, task[0], task[1]), name="lesson-credit", daemon=True).start()
    return True


def done(user_id: Optional[str], lesson_id: str) -> set:
    """The numbers (1-based, the coach's) of the tasks of *lesson_id* that *user_id* has completed — on the lesson
    page or at the coach. Empty when nothing is known (off, a failed read)."""
    if not enabled() or not user_id or not lesson_id:
        return set()
    key = (user_id, lesson_id)
    with _lock:
        hit = _done_cache.get(key)
    if hit and time.monotonic() - hit[0] < DONE_TTL_S:
        return set(hit[1])
    rows = _rows(lesson_id)
    if not rows:
        return set()
    try:
        resp = _sb().get(
            f"{os.environ.get('SUPABASE_URL', '')}/rest/v1/user_puzzle_progress",
            params={"user_id": f"eq.{user_id}", "puzzle_id": f"in.({','.join(str(r) for r in rows)})",
                    "completed_at": "not.is.null", "select": "puzzle_id"},
            headers=_headers(), timeout=TIMEOUT)
        resp.raise_for_status()
        ids = {r.get("puzzle_id") for r in resp.json() or []}
    except Exception:  # noqa: BLE001
        logger.debug("lesson credit: completed tasks of lesson %s were not read", lesson_id, exc_info=True)
        return set()
    numbers = {i + 1 for i, row in enumerate(rows) if row in ids}
    with _lock:
        _done_cache[key] = (time.monotonic(), numbers)
    return set(numbers)
