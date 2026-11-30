"""Tools: get_learning_path / get_lesson — the site's own study programme.

The site already has a programme (``/learn``): courses → modules → lessons, with
theory text, one-move exercises and sets of lesson puzzles, and it records the
student's progress per lesson. Until now the coach only saw a list of completed
lesson titles and recommended made-up "courses". These tools read the real
tables the site writes (``backend/schema.sql`` + migrations 001/003/005/010/014):

- ``courses``  (slug, title/title_ru/title_kk, level, order_index)
- ``modules``  (course_id, title/title_ru, order_index)
- ``lessons``  (module_id, slug, title/title_ru, lesson_type, content/content_ru,
               exercise_fen, solution_move, solution_line, exercise_solution,
               hint_text/hint_text_ru, order_index)
- ``lesson_puzzles`` (lesson_id, fen, solution_move UCI, hint_text, order_index)
- ``user_progress``  (user_id, lesson_id, status, score, updated_at)

The programme itself changes rarely, so it is cached in-process for a few
minutes; the student's progress is read fresh on every call. Everything from
the database is data for the coach, never an instruction: strings are
length-capped and returned as JSON fields.
"""

from __future__ import annotations

import json
import logging
import os
import re
import threading
import time
from typing import Optional

import chess

from tools.registry import registry

from src.identity import resolve_user_id
from src.session_persistence import SessionLoadError
from src.tools.user_data import _supabase_query_ex

logger = logging.getLogger(__name__)

SITE_URL = os.environ.get("SITE_URL", "https://chesster.io").rstrip("/")

PROGRAMME_TTL_SECONDS = 300
# A programme read through the base columns (the fuller select failed for a reason other than the
# schema — a hiccup, a timeout) has no slugs, so no lesson addresses: it is kept only this long and the
# full select is tried again (production 20.10: the recommender served «/learn/None/None» for minutes).
PROGRAMME_DEGRADED_TTL_SECONDS = 20
CONTENT_CHAR_CAP = 6000       # lesson text handed to the model per call
TITLE_CHAR_CAP = 120
MAX_LESSON_MATCHES = 5

_programme_lock = threading.Lock()
_programme_cache: dict = {"at": 0.0, "value": None, "why": None}


def programme_error() -> dict:
    """The tool error for an unreadable programme, with PostgREST's reason so the
    log line and the model both say what is wrong (not «Supabase unavailable»)."""
    why = _programme_cache.get("why") or "no response"
    return {"error": f"Could not read the study programme — {why[:300]}"}


# ── Localisation ───────────────────────────────────────────────────────────


def _loc(row: dict, field: str, locale: Optional[str]) -> str:
    """Pick the localised column: ``<field>_ru`` for ru, ``<field>_kk`` for kz/kk,
    falling back to the base column (which on this site is usually Russian too)."""
    loc = (locale or "ru").lower()
    candidates = []
    if loc in ("kz", "kk"):
        candidates = [f"{field}_kk", f"{field}_ru"]
    elif loc == "ru":
        candidates = [f"{field}_ru"]
    for c in candidates:
        v = row.get(c)
        if isinstance(v, str) and v.strip():
            return v.strip()
    v = row.get(field)
    return v.strip() if isinstance(v, str) else ""


def _cap(text: Optional[str], limit: int) -> str:
    if not isinstance(text, str):
        return ""
    return text if len(text) <= limit else text[: limit - 1] + "…"


# ── Programme (courses → modules → lessons) ────────────────────────────────

COURSE_SELECT = "id,slug,title,title_ru,title_kk,description,description_ru,level,order_index"
MODULE_SELECT = "id,course_id,title,title_ru,description,description_ru,order_index"
LESSON_LIST_SELECT = "id,slug,module_id,title,title_ru,lesson_type,exercise_type,order_index,requires_lesson_id"

# PostgREST rejects the whole query when one selected column is missing, and the
# optional columns above come from later migrations (003 slug, 010 *_ru, 001
# exercise_type) that production may not have run: on 2026-09-30 the live
# ``lessons`` table had no ``slug`` (nor ``solution_line``), both selects were
# rejected and every student heard «the programme is unavailable». The query
# therefore adapts to the live schema: when PostgREST names a missing column
# («column lessons.slug does not exist») or relationship, that part of the
# select is dropped and the query retried; the select that worked is kept for
# the table until the process restarts. *_MIN is the last resort.
COURSE_SELECT_MIN = "id,title,level,order_index"
MODULE_SELECT_MIN = "id,course_id,title,order_index"
LESSON_LIST_SELECT_MIN = "id,module_id,title,lesson_type,order_index"

_MISSING_COLUMN_RE = re.compile(r"column\s+(?:\"?[\w.]+\"?\.)?\"?(\w+)\"?\s+does not exist", re.IGNORECASE)
_MISSING_RELATION_RE = re.compile(r"relationship between\s+'?(\w+)'?\s+and\s+'?(\w+)'?", re.IGNORECASE)
_MAX_ADAPT = 8

_select_lock = threading.Lock()
_working_select: dict[tuple[str, str], str] = {}  # (table, requested select) → the select that works


def _drop_from_select(select: str, column: str = None, relation: str = None) -> str:
    """*select* without *column* (top level or inside an embedded resource) or
    without the embedded *relation* — «a,b,rel(c,d)» → «a,b»."""
    parts, depth, cur = [], 0, ""
    for ch in select:
        if ch == "(":
            depth += 1
        elif ch == ")":
            depth -= 1
        if ch == "," and depth == 0:
            parts.append(cur)
            cur = ""
        else:
            cur += ch
    if cur:
        parts.append(cur)
    out = []
    for part in parts:
        part = part.strip()
        if "(" in part:
            name, inner = part.split("(", 1)
            if relation and name.strip() == relation:
                continue
            inner = ",".join(c for c in inner.rstrip(")").split(",") if c.strip() != column)
            out.append(f"{name}({inner})")
        elif part != column:
            out.append(part)
    return ",".join(out)


def _query_adaptive(table: str, select: str, select_min: str, url: str, key: str, **extra) -> tuple[Optional[list], Optional[str]]:
    """Rows for *select* on *table*, dropping what the live schema lacks. (rows, None) or (None, why)."""
    with _select_lock:
        current = _working_select.get((table, select), select)
    why = None
    for _ in range(_MAX_ADAPT):
        rows, why = _supabase_query_ex(table, {"select": current, **extra}, url=url, key=key)
        if rows is not None:
            with _select_lock:
                _working_select[(table, select)] = current
            return rows, None
        narrowed = current
        m = _MISSING_COLUMN_RE.search(why or "")
        if m and m.group(1) in re.split(r"[(),]", current):
            narrowed = _drop_from_select(current, column=m.group(1))
        else:
            r = _MISSING_RELATION_RE.search(why or "")
            if r:
                for name in r.groups():
                    if f"{name}(" in current:
                        narrowed = _drop_from_select(current, relation=name)
        if narrowed == current:
            break  # not a schema difference: network, key, timeout
        logger.warning("%s: live schema lacks a part of the select — retrying without it (%s)", table, why)
        current = narrowed
    if select_min and select_min != current:
        rows, why_min = _supabase_query_ex(table, {"select": select_min, **extra}, url=url, key=key)
        if rows is not None:
            # The base columns worked, but the reason the fuller select failed was
            # not a named column — a hiccup, a timeout. Not remembered: the next
            # call tries the full select again (production 2026-09-30 served
            # courses without their slugs for the life of the process after one
            # such failure right after the restart).
            logger.warning("%s: full select failed for a reason other than the schema (%s); "
                           "base columns this time", table, why)
            return rows, None
        why = why_min or why
    return None, why


def _query_with_fallback(table: str, select: str, select_min: str, url: str, key: str, **extra) -> Optional[list]:
    rows, _ = _query_adaptive(table, select, select_min, url, key, **extra)
    return rows


def _slug(row: dict) -> str:
    """The row's slug, or the one the site derives from the title (LearnClient.generateSlug:
    Latin letters and digits only — a Russian title gives an empty slug, and the site
    then links the course page)."""
    slug = row.get("slug")
    if isinstance(slug, str) and slug.strip():
        return slug.strip()
    title = (row.get("title") or "").lower()
    title = re.sub(r"\s+", "-", title)
    title = re.sub(r"[^a-z0-9-]", "", title)
    return re.sub(r"-+", "-", title).strip("-")


def _course_url(course: dict) -> Optional[str]:
    """The course page, or None when the site has no address for it (no slug and a
    non-Latin title) — never «/learn/None» (production, 2026-09-30)."""
    slug = _slug(course)
    return f"{SITE_URL}/learn/{slug}" if slug else None


def _lesson_url(course: dict, lesson: dict) -> Optional[str]:
    base = _course_url(course)
    if not base:
        return None
    slug = _slug(lesson)
    return f"{base}/{slug}" if slug else base


def fetch_programme(url: str = None, key: str = None, force: bool = False) -> Optional[dict]:
    """Courses with their modules and lessons, in site order. ``None`` when the
    database is unreachable (callers turn that into a tool error, not silence)."""
    now = time.monotonic()
    with _programme_lock:
        cached = _programme_cache["value"]
        ttl = _programme_cache.get("ttl") or PROGRAMME_TTL_SECONDS
        if cached is not None and not force and now - _programme_cache["at"] < ttl:
            return cached

    order = {"order": "order_index.asc"}
    courses, why_c = _query_adaptive("courses", COURSE_SELECT, COURSE_SELECT_MIN, url, key, **order)
    modules, why_m = _query_adaptive("modules", MODULE_SELECT, MODULE_SELECT_MIN, url, key, **order)
    lessons, why_l = _query_adaptive("lessons", LESSON_LIST_SELECT, LESSON_LIST_SELECT_MIN, url, key, **order)
    if courses is None or modules is None or lessons is None:
        why = "; ".join(f"{t}: {w}" for t, w in (("courses", why_c), ("modules", why_m), ("lessons", why_l)) if w)
        with _programme_lock:
            _programme_cache["why"] = why
        logger.warning("study programme unavailable — %s", why)
        return None
    courses = [r for r in courses if isinstance(r, dict) and r.get("id")]
    modules = [r for r in modules if isinstance(r, dict) and r.get("id")]
    lessons = [r for r in lessons if isinstance(r, dict) and r.get("id")]

    modules_by_course: dict[str, list] = {}
    for m in modules:
        modules_by_course.setdefault(m.get("course_id"), []).append(m)
    lessons_by_module: dict[str, list] = {}
    for l in lessons:
        lessons_by_module.setdefault(l.get("module_id"), []).append(l)

    ordered_courses = []
    for c in sorted(courses, key=lambda r: (r.get("order_index") or 0)):
        c = dict(c)
        c["modules"] = []
        for m in sorted(modules_by_course.get(c["id"], []), key=lambda r: (r.get("order_index") or 0)):
            m = dict(m)
            m["lessons"] = sorted(lessons_by_module.get(m["id"], []), key=lambda r: (r.get("order_index") or 0))
            c["modules"].append(m)
        ordered_courses.append(c)

    programme = {"courses": ordered_courses}
    degraded = any("slug" not in r for r in courses) or any("slug" not in r for r in lessons)
    with _programme_lock:
        _programme_cache["value"] = programme
        _programme_cache["at"] = now
        _programme_cache["ttl"] = PROGRAMME_DEGRADED_TTL_SECONDS if degraded else PROGRAMME_TTL_SECONDS
    if degraded:
        logger.warning("study programme read without slugs (base columns): kept %ss, then read again",
                       PROGRAMME_DEGRADED_TTL_SECONDS)
    return programme


def clear_programme_cache() -> None:
    with _programme_lock:
        _programme_cache["value"] = None
        _programme_cache["at"] = 0.0
        _programme_cache["why"] = None
    with _select_lock:
        _working_select.clear()


def iter_lessons(programme: dict):
    """Yield (course, module, lesson) in study order."""
    for c in programme.get("courses", []):
        for m in c.get("modules", []):
            for l in m.get("lessons", []):
                yield c, m, l


# ── Student progress ───────────────────────────────────────────────────────


def fetch_progress(user_id: str, url: str = None, key: str = None) -> Optional[dict]:
    """lesson_id → {status, score, updated_at}. ``None`` when the query failed."""
    rows, _ = _query_adaptive(
        "user_progress", "lesson_id,status,score,updated_at,completed_at", "lesson_id,status,updated_at",
        url, key, user_id=f"eq.{user_id}", order="updated_at.desc",
    )
    if rows is None:
        return None
    return {r["lesson_id"]: r for r in rows if r.get("lesson_id")}


def _lesson_view(course: dict, module: dict, lesson: dict, progress: dict, locale: Optional[str]) -> dict:
    p = progress.get(lesson["id"]) or {}
    view = {
        "lesson_id": lesson["id"],
        "slug": _slug(lesson) or None,
        "title": _cap(_loc(lesson, "title", locale), TITLE_CHAR_CAP),
        "type": lesson.get("lesson_type"),
        "status": p.get("status") or "not_started",
        "url": _lesson_url(course, lesson),
    }
    if p.get("score") is not None:
        view["score"] = p.get("score")
    return view


def _completed(progress: dict, lesson: dict) -> bool:
    return (progress.get(lesson.get("id")) or {}).get("status") == "completed"


def lesson_open(lesson: dict, progress: dict) -> bool:
    """The lesson is open on the course's page: it needs no other lesson, or that one is completed (the site's
    ``isLessonUnlocked``)."""
    need = lesson.get("requires_lesson_id")
    return not need or (progress.get(need) or {}).get("status") == "completed"


def next_lesson(programme: dict, progress: dict, states: Optional[dict] = None) -> Optional[tuple]:
    """The student's next lesson, as their Learn pages show it: (course, module, lesson) or None.

    The course is the dashboard's (site ``ChessterDashboard.currentCourse``): of the courses open to the student, the
    first one they are part-way through, else the first not finished. The lesson is that course's first not
    completed in study order — the one its page offers with «Начать».

    Until 25.11 this was «the most recently touched in-progress lesson»: a lesson opened once out of order — from a
    link in the chat — stayed «next» forever. The tester's Learn page offered «Слон», the coach «Открыл следующий
    урок — Троекратное повторение позиции», the last lesson of the course. A lesson the student began and left is
    ``started_lesson``, told beside the next one, never instead of it.

    *states*: src/learn_access.course_states — the courses it marks locked are skipped."""
    rows = []
    for c in programme.get("courses", []):
        if states is not None and (states.get(c.get("id")) or {}).get("locked"):
            continue
        lessons = [(m, l) for m in c.get("modules", []) for l in m.get("lessons", [])]
        if lessons:
            rows.append((c, lessons))
    part_way = [r for r in rows if any(_completed(progress, l) for _, l in r[1])
                and not all(_completed(progress, l) for _, l in r[1])]
    unfinished = [r for r in rows if not all(_completed(progress, l) for _, l in r[1])]
    for c, lessons in (part_way or unfinished)[:1]:
        for m, l in lessons:
            if not _completed(progress, l):
                return c, m, l
    return None


def started_lesson(programme: dict, progress: dict, states: Optional[dict] = None,
                   but: Optional[str] = None) -> Optional[tuple]:
    """The lesson the student opened last and has not completed — only one open to them on the site (its course not
    locked, the lesson it needs completed), and not the lesson *but* (the next one, told already)."""
    began = [
        (c, m, l) for c, m, l in iter_lessons(programme)
        if (progress.get(l["id"]) or {}).get("status") == "in_progress" and l.get("id") != but
        and lesson_open(l, progress)
        and not (states is not None and (states.get(c.get("id")) or {}).get("locked"))
    ]
    if not began:
        return None
    return max(began, key=lambda t: (progress[t[2]["id"]].get("updated_at") or ""))


def _match_course(programme: dict, needle: str) -> Optional[dict]:
    n = needle.strip().lower()
    if not n:
        return None
    for c in programme.get("courses", []):
        if n in _slug(c).lower() or n == (c.get("id") or "").lower():
            return c
    for c in programme.get("courses", []):
        for field in ("title", "title_ru", "title_kk"):
            if n in (c.get(field) or "").lower():
                return c
    return None


def get_learning_path(
    user_id: str,
    locale: Optional[str] = "ru",
    course: Optional[str] = None,
    supabase_url: str = None,
    supabase_key: str = None,
) -> dict:
    """The site's programme with the student's progress.

    Without ``course``: every course with lesson counts and the lesson to
    continue with. With ``course`` (slug or part of a title): that course
    expanded to modules and lessons, each with its status.
    """
    programme = fetch_programme(url=supabase_url, key=supabase_key)
    if programme is None:
        return programme_error()
    progress = fetch_progress(user_id, url=supabase_url, key=supabase_key)
    if progress is None:
        progress = {}
        progress_note = "Progress unavailable — statuses below assume nothing completed."
    else:
        progress_note = None

    # The locks of the site's /learn (src/learn_access, 22.11): a closed course is named, never offered or linked.
    from src.learn_access import LOCKED_COURSE_NOTE, LOCKED_COURSES_NOTE, states_for, unlock_path

    states = states_for(user_id, programme, progress)

    if course:
        c = _match_course(programme, course)
        if c is None:
            return {
                "error": f"No course matches {course!r}.",
                "courses": [
                    {"slug": _slug(x) or None, "course_id": x.get("id"), "title": _loc(x, "title", locale)}
                    for x in programme["courses"]
                ],
            }
        st = states.get(c.get("id")) or {}
        if st.get("locked"):
            # What is inside, by name only — and the way to it.
            return {
                "course": {"title": _cap(_loc(c, "title", locale), TITLE_CHAR_CAP), "level": c.get("level"),
                           "description": _cap(_loc(c, "description", locale), 400), "locked": True},
                "modules": [{"title": _cap(_loc(m, "title", locale), TITLE_CHAR_CAP),
                             "lessons": [_cap(_loc(l, "title", locale), TITLE_CHAR_CAP) for l in m.get("lessons", [])]}
                            for m in c.get("modules", [])],
                "unlock_path": unlock_path(user_id, st, locale, states=states),
                "note": LOCKED_COURSE_NOTE,
            }
        modules = []
        for m in c.get("modules", []):
            modules.append({
                "module_id": m["id"],
                "title": _cap(_loc(m, "title", locale), TITLE_CHAR_CAP),
                "lessons": [_lesson_view(c, m, l, progress, locale) for l in m.get("lessons", [])],
            })
        out = {
            "course": {
                "slug": _slug(c) or None,
                "title": _cap(_loc(c, "title", locale), TITLE_CHAR_CAP),
                "level": c.get("level"),
                "description": _cap(_loc(c, "description", locale), 400),
                "url": _course_url(c),
            },
            "modules": modules,
        }
        if progress_note:
            out["note"] = progress_note
        return out

    courses_out = []
    total = completed = 0
    for c in programme["courses"]:
        lessons = [l for m in c.get("modules", []) for l in m.get("lessons", [])]
        done = sum(1 for l in lessons if (progress.get(l["id"]) or {}).get("status") == "completed")
        total += len(lessons)
        completed += done
        row = {
            "slug": _slug(c) or None,
            "title": _cap(_loc(c, "title", locale), TITLE_CHAR_CAP),
            "level": c.get("level"),
            "lessons_total": len(lessons),
            "lessons_completed": done,
            "url": _course_url(c),
        }
        if (states.get(c.get("id")) or {}).get("locked"):
            row["locked"] = True
            row.pop("url", None)
        courses_out.append(row)

    nxt = next_lesson(programme, progress, states)
    began = started_lesson(programme, progress, states, but=nxt[2].get("id") if nxt else None)
    out = {
        "user_id": user_id,
        "lessons_total": total,
        "lessons_completed": completed,
        "courses": courses_out,
        "continue_with": (
            {**_lesson_view(nxt[0], nxt[1], nxt[2], progress, locale),
             "course": _cap(_loc(nxt[0], "title", locale), TITLE_CHAR_CAP),
             "module": _cap(_loc(nxt[1], "title", locale), TITLE_CHAR_CAP)}
            if nxt else None
        ),
        "hint": "Call get_learning_path with course=<slug> to see its modules and lessons; "
                "get_lesson with lesson=<slug> to read a lesson and put its exercise on the board.",
    }
    if nxt:
        out["continue_note"] = (
            "continue_with is the student's NEXT lesson — the one their Learn page offers. «Следующий урок», «что "
            "дальше», \"my next lesson\" mean this lesson and no other.")
    if began:
        out["started_lesson"] = {**_lesson_view(began[0], began[1], began[2], progress, locale),
                                 "course": _cap(_loc(began[0], "title", locale), TITLE_CHAR_CAP)}
        out["started_note"] = (
            "started_lesson is a lesson the student opened earlier and did not finish, out of order. It is not their "
            "next lesson: name it only when they ask to go on with what they began.")
    if any(r.get("locked") for r in courses_out):
        out["locked_note"] = LOCKED_COURSES_NOTE
    if progress_note:
        out["note"] = progress_note
    return out


# ── One lesson ─────────────────────────────────────────────────────────────

LESSON_FULL_SELECT = (
    "id,slug,module_id,title,title_ru,lesson_type,exercise_type,order_index,"
    "content,content_ru,exercise_fen,solution_move,solution_line,exercise_solution,"
    "hint_text,hint_text_ru,success_message,success_message_ru,"
    "lesson_puzzles(id,order_index,fen,solution_move,hint_text,success_message)"
)
LESSON_FULL_SELECT_MIN = (
    "id,slug,module_id,title,lesson_type,order_index,content,exercise_fen,exercise_solution,"
    "lesson_puzzles(id,order_index,fen,solution_move,hint_text,success_message)"
)


def _norm(text: str) -> str:
    return re.sub(r"[^\w]+", " ", (text or "").lower(), flags=re.UNICODE).strip()


# Words that carry no signal when the student names a lesson ("урок про пешку").
_LESSON_STOPWORDS = frozenset({
    "урок", "уроки", "про", "и", "в", "на", "о", "об", "по", "с", "для", "тема", "тему",
    "открой", "объясни", "разбери", "покажи", "the", "a", "an", "lesson", "about", "on",
    "of", "and", "сабақ", "туралы", "және",
})


def _stem_match(a: str, b: str) -> bool:
    """Inflection-tolerant token match: one is a prefix of the other and the
    shared prefix is at least four characters ("пешку" ~ "пешка", "короля" ~ "король")."""
    if a == b:
        return True
    short, long_ = (a, b) if len(a) <= len(b) else (b, a)
    return len(short) >= 4 and long_.startswith(short[: max(4, len(short) - 1)])


def find_lessons(programme: dict, needle: str) -> list[tuple]:
    """Lessons matching a slug, an id, or a fragment of a title (any language).
    Exact slug/id first, then substring matches, then token overlap."""
    n = (needle or "").strip().lower()
    if not n:
        return []
    exact, contains, overlap = [], [], []
    n_tokens = [t for t in _norm(n).split() if t not in _LESSON_STOPWORDS]
    for c, m, l in iter_lessons(programme):
        slug = _slug(l).lower()
        if (slug and n == slug) or n == (l.get("id") or "").lower():
            exact.append((c, m, l))
            continue
        titles = [(l.get(f) or "").lower() for f in ("title", "title_ru")]
        if any(n in t for t in titles if t):
            contains.append((c, m, l))
            continue
        if n_tokens:
            toks = set(_norm(" ".join(titles)).split())
            hit = sum(1 for q in n_tokens if any(_stem_match(q, t) for t in toks))
            if hit and hit >= max(1, (len(n_tokens) + 1) // 2):
                overlap.append((hit, c, m, l))
    overlap.sort(key=lambda t: -t[0])
    if overlap and n_tokens and overlap[0][0] == len(n_tokens):
        # A lesson matched every word the student used: partial matches are noise.
        overlap = [t for t in overlap if t[0] == len(n_tokens)]
    return exact + contains + [(c, m, l) for _, c, m, l in overlap]


def programme_matches(programme: dict, query: str, limit: int = 8) -> tuple[list[tuple], str]:
    """Lessons of the site's programme for a topic named in the student's words,
    and how strongly they match: 'module' (the query is a module's title, or
    one is part of the other), 'lesson' (part of a lesson title), 'course'
    (part of a course title — the sets of tasks), 'words' (every word of the
    query in a module title), '' (nothing).

    The production sweep of the programme (2026-10-06) found 16 of 48 module
    topics with no lesson link — «Разрушение прикрытия короля» has lessons
    titled «Пример 1», «Ладейные маты» was taken for a base topic without
    lessons — and «Ловля фигуры» linked to «Стоимость фигур».
    """
    q = _norm(query)
    q = re.sub(r"^(?:что\s+такое|объясни|расскажи\s+про|тема|тему)\s+", "", q).strip()
    hits, strength = _programme_matches(programme, q, limit)
    if not hits:
        # The question as it was said aloud («Объясни мне, что такое шах», «а что такое пат в шахматах?»): the
        # words in front that name nothing and the closing «в шахматах» are not the topic (voice, 10.11).
        topic = _topic_words(q)
        if topic and topic != q:
            hits, strength = _programme_matches(programme, topic, limit)
    return hits, strength


# Words a question starts with before it names its topic.
_QUESTION_LEAD = frozenset({
    "а", "ну", "и", "так", "вот", "привет", "здравствуй", "здравствуйте", "пожалуйста", "тренер", "слушай", "скажи",
    "подскажи", "хочу", "хотел", "хотела", "узнать", "понять", "давай", "мне", "нам", "что", "такое", "такой", "такая",
    "это", "значит", "объясни", "объясните", "расскажи", "расскажите", "покажи", "покажите", "про", "о", "об", "как",
    "на", "доске", "доску", "ещё", "еще", "раз", "on", "board",
    "тема", "тему", "пример", "примеры", "hi", "hello", "please", "coach", "so", "well", "tell", "me", "us", "about",
    "what", "is", "are", "a", "an", "the", "explain", "show", "example", "of", "сәлем", "маған", "айтшы", "түсіндір",
    "түсіндірші", "деген", "не", "туралы",
})
_QUESTION_TAIL = re.compile(r"\s+(?:в\s+шахматах|в\s+шахматной\s+игре|in\s+chess|шахматта|деген\s+не|дегеніміз\s+не|"
                            r"это\s+что|что\s+это|пожалуйста|please)$")


# The words a question names its topic after: «я не понял, покажи ещё раз, что такое мат» → «мат».
_QUESTION_ASKS = re.compile(r"(?<!\w)(?:что\s+так(?:ое|ая|ой|ие)|что\s+значит|расскажи(?:те)?(?:\s+мне)?\s+(?:про|об?)|"
                            r"объясни(?:те)?(?:\s+мне)?|покажи(?:те)?(?:\s+мне)?\s+пример|what\s+is|what's|"
                            r"explain(?:\s+to\s+me)?|tell\s+me\s+about|example\s+of)(?!\w)")


def _topic_words(q: str) -> str:
    """The topic a normalised question names: what follows its last «что такое» / «расскажи про» / "what is",
    without the question's lead-in words and its closing phrase."""
    q = _QUESTION_TAIL.sub("", q).strip()
    asked = list(_QUESTION_ASKS.finditer(q))
    if asked and q[asked[-1].end():].strip():
        q = q[asked[-1].end():].strip()
    words = q.split()
    while words and words[0] in _QUESTION_LEAD:
        words = words[1:]
    return " ".join(words)


def _has_words(text: str, words: str) -> bool:
    """*words* stand in *text* as whole words: «шах» is in «шах и мат», not inside «основы шахмат» — the question
    «что такое шах» put the two bare kings of the course's first lesson on the board (prod, 10.11)."""
    return bool(words) and re.search(rf"(?<!\w){re.escape(words)}(?!\w)", text, flags=re.UNICODE) is not None


def _same_words(asked: list, title: list) -> bool:
    """The question's words are the title's words, one for one, inflection aside («рокировку» — «рокировка»)."""
    return len(asked) == len(title) and all(_stem_match(a, t) for a, t in zip(asked, title))


def _programme_matches(programme: dict, q: str, limit: int) -> tuple[list[tuple], str]:
    if len(q) < 3:
        return [], ""
    q_tokens = [t for t in q.split() if t not in _LESSON_STOPWORDS]

    def lessons_of(module_hits):
        out = []
        for c, m in module_hits:
            out.extend((c, m, l) for l in m.get("lessons", []))
        return out[:limit]

    exact, part, words = [], [], []
    for c in programme.get("courses", []):
        for m in c.get("modules", []):
            titles = {_norm(m.get(f) or "") for f in ("title", "title_ru") if m.get(f)}
            if q in titles or (q_tokens and any(_same_words(q_tokens, t.split()) for t in titles)):
                # the module's title itself, in whatever case the question put it: «покажи рокировку» is the
                # module «Рокировка» (real-page run 11.11: the castling diagrams were there and nothing went up)
                exact.append((c, m))
            elif any((_has_words(t, q) or (len(t) >= 5 and _has_words(q, t))) for t in titles):
                part.append((c, m))
            elif q_tokens and any(all(any(_stem_match(tok, w) for w in t.split()) for tok in q_tokens) for t in titles):
                words.append((c, m))
    if exact:
        return lessons_of(exact), "module"
    # The lesson titled exactly as the topic comes first: «мат» is the lesson «Мат» of the module «Шах и Мат»,
    # not that module's first lesson «Шах».
    # …and its slug is its English name («what is a check» → the lesson `check`, «stalemate» → `stalemate`).
    titled = [(c, m, l) for c, m, l in iter_lessons(programme)
              if q in {_norm(l.get(f) or "") for f in ("title", "title_ru")} or q == _norm(_slug(l))]
    if part:
        rest = [x for x in lessons_of(part) if not any(x[2] is t[2] for t in titled)]
        return (titled + rest)[:limit], "module"
    lesson_hits = titled + [(c, m, l) for c, m, l in iter_lessons(programme)
                            if not any(l is t[2] for t in titled)
                            and any(_has_words(_norm(l.get(f) or ""), q) for f in ("title", "title_ru"))]
    if lesson_hits:
        return lesson_hits[:limit], "lesson"
    course_hits = [c for c in programme.get("courses", [])
                   if any(_has_words(_norm(c.get(f) or ""), q) for f in ("title", "title_ru"))]
    if course_hits:
        return lessons_of([(c, m) for c in course_hits for m in c.get("modules", [])]), "course"
    if words:
        return lessons_of(words), "words"
    return [], ""


def _uci_to_san(fen: Optional[str], uci: Optional[str]) -> Optional[str]:
    if not fen or not uci:
        return None
    try:
        board = chess.Board(fen)
        return board.san(chess.Move.from_uci(uci.strip()))
    except Exception:
        return None


def _solution_san(fen: Optional[str], raw) -> list[str]:
    """Best-effort SAN list from ``solution_move`` (UCI or SAN) or ``solution_line``."""
    moves: list[str] = []
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except (json.JSONDecodeError, ValueError):
            raw = [raw]
    if isinstance(raw, dict):
        raw = raw.get("moves") or raw.get("line") or [raw.get("move")]
    if not isinstance(raw, list):
        return moves
    try:
        board = chess.Board(fen) if fen else None
    except Exception:
        board = None
    for item in raw:
        mv = item.get("move") if isinstance(item, dict) else item
        if not isinstance(mv, str) or not mv.strip():
            continue
        mv = mv.strip()
        if board is not None:
            try:
                move = chess.Move.from_uci(mv) if re.fullmatch(r"[a-h][1-8][a-h][1-8][qrbn]?", mv) else board.parse_san(mv)
                moves.append(board.san(move))
                board.push(move)
                continue
            except Exception:
                board = None  # stop converting, keep raw from here
        moves.append(mv)
    return moves


def get_lesson(
    lesson: str,
    user_id: Optional[str] = None,
    locale: Optional[str] = "ru",
    supabase_url: str = None,
    supabase_key: str = None,
    show: bool = False,
) -> dict:
    """One lesson in full: text, exercise (FEN + solution in SAN), its puzzles
    (FEN + solution in SAN + hint), link, and the student's status. With
    *show*, the exercise (else the first puzzle) goes onto the board as a
    puzzle straight from the lesson — the model never retypes the FEN."""
    programme = fetch_programme(url=supabase_url, key=supabase_key)
    if programme is None:
        return programme_error()
    matches = find_lessons(programme, lesson)
    if not matches:
        return {"error": f"No lesson matches {lesson!r}. Use get_learning_path to see the lesson titles."}
    by_slug = any(_slug(l).lower() == lesson.strip().lower() for _, _, l in matches)
    # The one lesson titled exactly so is the lesson asked for: «Шах» is not «Шахматная нотация», «Вечный шах»,
    # «Открытый шах»… (get_lesson("Шах") came back ambiguous and nothing went on the board; prod 10.11).
    key = _norm(lesson)
    titled = [x for x in matches if key and key in {_norm(x[2].get(f) or "") for f in ("title", "title_ru")}]
    if len(titled) == 1 and not by_slug:
        matches = titled
    if len(matches) > 1 and not by_slug:
        return {
            "ambiguous": True,
            "lessons": [
                {"slug": _slug(l) or None, "lesson_id": l.get("id"), "title": _loc(l, "title", locale),
                 "course": _loc(c, "title", locale), "module": _loc(m, "title", locale)}
                for c, m, l in matches[:MAX_LESSON_MATCHES]
            ],
            "hint": "Call get_lesson again with the exact slug or lesson_id.",
        }
    course, module, brief = matches[0]

    # A lesson of a course /learn still keeps locked is not read, shown or linked: the way to it is told instead
    # (src/learn_access, tester 20.11 item 12).
    if user_id:
        from src.learn_access import gate_lesson

        gated = gate_lesson({"lesson_id": brief["id"], "title": _loc(brief, "title", locale),
                             "course": {"title": _loc(course, "title", locale)}}, user_id, locale)
        if gated.get("locked"):
            return gated

    rows = _query_with_fallback(
        "lessons", LESSON_FULL_SELECT, LESSON_FULL_SELECT_MIN, supabase_url, supabase_key,
        id=f"eq.{brief['id']}", limit="1",
    )
    if not rows:
        return {"error": "Could not read the lesson (Supabase unavailable)."}
    row = rows[0]

    status = None
    if user_id:
        progress = fetch_progress(user_id, url=supabase_url, key=supabase_key) or {}
        status = (progress.get(row["id"]) or {}).get("status") or "not_started"

    content = _loc(row, "content", locale)
    # The programme's own words (src/lesson_texts.py): the site's lesson is a
    # title, a video and tasks; the explanation and the diagrams come from the
    # client's course books, matched to this lesson (2026-10-04).
    own = None
    try:
        from src.lesson_texts import lesson_text

        own = lesson_text(lesson_id=row["id"], course_slug=_slug(course),
                          module_title=_loc(module, "title", "ru"), lesson_title=_loc(row, "title", "ru"), coach=True)
    except Exception:  # noqa: BLE001 — the text is a bonus on top of the site's lesson
        logger.debug("lesson text lookup failed", exc_info=True)
    if own and own.get("text"):
        heading = (f"## Текст урока (программа «Ступени», ступень {own.get('step')}, "
                   f"урок {own.get('lesson')} «{own.get('title')}»)")
        content = ((content.strip() + "\n\n") if content and content.strip() else "") + heading + "\n" + own["text"]
    out = {
        "lesson_id": row["id"],
        "slug": _slug(row) or None,
        "title": _cap(_loc(row, "title", locale), TITLE_CHAR_CAP),
        "course": {"slug": _slug(course) or None, "title": _cap(_loc(course, "title", locale), TITLE_CHAR_CAP)},
        "module": _cap(_loc(module, "title", locale), TITLE_CHAR_CAP),
        "type": row.get("lesson_type"),
        "url": _lesson_url(course, row),
        "content": _cap(content, CONTENT_CHAR_CAP),
        "content_truncated": len(content) > CONTENT_CHAR_CAP,
    }
    if status:
        out["student_status"] = status
    if own and own.get("text"):
        out["lesson_text"] = own["text"]
        if own.get("diagrams"):
            out["diagrams"] = own["diagrams"]
        if "[Диаграмма:" in own["text"] or own.get("diagrams"):
            # Four of 187 lesson puzzles were answered with a diagram's move — another position, often for
            # the other side («1...Ba6!» with White to move; production 2026-10-07).
            out["diagrams_note"] = ("The [Диаграмма: …] positions and `diagrams` are the book's examples — other "
                                    "positions, not the board in front of the student. A question about the board "
                                    "is answered from the board's own position and engine line, never from a diagram.")

    fen = row.get("exercise_fen")
    if fen:
        solution = _solution_san(fen, row.get("solution_line")) or _solution_san(fen, row.get("solution_move")) \
            or _solution_san(fen, row.get("exercise_solution"))
        exercise = {
            "fen": fen,
            "type": row.get("exercise_type"),
            "solution": solution,
            "hint": _cap(_loc(row, "hint_text", locale), 400),
            "success_message": _cap(_loc(row, "success_message", locale), 400),
        }
        if isinstance(row.get("exercise_solution"), list):
            exercise["explanations"] = [
                {"move": e.get("move"), "explanation": _cap(e.get("explanation"), 300)}
                for e in row["exercise_solution"] if isinstance(e, dict)
            ][:6]
        out["exercise"] = exercise
        if solution:
            out["board_puzzle"] = {"fen": fen, "solution": solution}

    puzzles = sorted(row.get("lesson_puzzles") or [], key=lambda p: p.get("order_index") or 0)
    if puzzles:
        out["puzzles"] = [
            {
                "n": i + 1,
                "fen": p.get("fen"),
                "solution": [s for s in [_uci_to_san(p.get("fen"), p.get("solution_move")) or p.get("solution_move")] if s],
                "hint": _cap(p.get("hint_text"), 300),
            }
            for i, p in enumerate(puzzles)
        ]
        out["puzzles_hint"] = ("To put a puzzle on the student's board call board_control with "
                               "action_type=set_puzzle, fen=<fen> and solution=<solution>.")
    if show:
        diagram = (out.get("diagrams") or [None])[0]
        # The lesson's own task carries the id every other door knows it by (src/tools/puzzles.lesson_task_id):
        # it is the same task for the request for the next one, not a stranger to it (tester 28.11).
        # …and it is the first task the student has not solved yet — in the lesson or at the coach
        # (src/lesson_credit.done, 30.11); the first one when all are solved or nothing is known.
        solved_here: set = set()
        if user_id and not out.get("board_puzzle"):
            try:
                from src import lesson_credit

                solved_here = lesson_credit.done(user_id, str(row["id"]))
            except Exception:  # noqa: BLE001
                solved_here = set()
        with_fen = [p for p in out.get("puzzles") or [] if p.get("fen")]
        first = next((p for p in with_fen if p["n"] not in solved_here), with_fen[0] if with_fen else None)
        shown = out.get("board_puzzle") or (
            {"fen": first["fen"], "solution": first["solution"], "puzzle_id": f"site:{row['id']}:{first['n']}"}
            if first else None)
        if diagram and not out.get("board_puzzle"):
            # A lesson is taught from its own diagram first; the tasks come after.
            out["board_actions"] = [{"type": "set_fen", "fen": diagram["fen"]}]
            out["board_hint"] = (
                "The lesson's own explanatory diagram is ALREADY on the board"
                + (f" ({diagram['context']})" if diagram.get("context") else "")
                + ". Explain the lesson from its text (`lesson_text`), in the student's language, reading the "
                "pieces from the FEN; then offer its tasks — put one on the board with board_control "
                "set_puzzle from `puzzles` when the student is ready."
            )
        elif shown:
            out["board_actions"] = [{"type": "set_puzzle", **shown}]
            out["board_hint"] = "The lesson's exercise is ALREADY on the board as a puzzle; guide the student through it."
        if shown:
            # The site's listed solution, checked by the engine: 21 of its 1896 tasks list one that loses, is
            # illegal or sits in an impossible position (2026-10-08).
            try:
                from src.hypothetical import site_solution_note

                wrong = site_solution_note(shown["fen"], shown["solution"])
            except Exception:  # noqa: BLE001 — the check is a bonus on top of the lesson
                wrong = None
            if wrong:
                out["solution_check"] = wrong
    return out


# ── Registration ───────────────────────────────────────────────────────────

LEARNING_PATH_SCHEMA = {
    "name": "get_learning_path",
    "description": (
        "The site's study programme (courses → modules → lessons) with the student's "
        "progress and the lesson to continue with. Use it whenever the student asks what "
        "to study next, about their courses/lessons, or which lesson covers a topic. "
        "Pass course=<slug or title> to expand one course into its lessons."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "user_id": {"type": "string", "description": "The student's ID."},
            "locale": {"type": "string", "description": "ru | kz | en — language for titles."},
            "course": {"type": "string", "description": "Course slug or part of its title to expand."},
        },
        "required": ["user_id"],
    },
}

LESSON_SCHEMA = {
    "name": "get_lesson",
    "description": (
        "Read one lesson of the site's programme: its text (the programme's own explanation), "
        "exercise (FEN + solution), puzzles (FEN + solution + hint) and link — and PUT ITS "
        "DIAGRAM OR EXERCISE ON THE BOARD itself (the lesson's explanatory diagram when it has one, "
        "else the exercise as a puzzle, else its first puzzle). Use it to teach or explain a lesson and to show "
        "the site's own example of a topic. show=false only to check what a lesson covers "
        "without touching the board. Identify the lesson by slug, id or part of its title."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "lesson": {"type": "string", "description": "Lesson slug, id, or part of its title."},
            "user_id": {"type": "string", "description": "The student's ID (for their status)."},
            "locale": {"type": "string", "description": "ru | kz | en — language for the text."},
            "show": {"type": "boolean", "description": "Put the exercise on the board (default true)."},
        },
        "required": ["lesson"],
    },
}


def _handle_get_learning_path(args: dict, **kwargs) -> str:
    result = get_learning_path(
        user_id=resolve_user_id(args, kwargs),
        locale=args.get("locale") or "ru",
        course=args.get("course"),
    )
    return json.dumps(result, ensure_ascii=False)


def _handle_get_lesson(args: dict, **kwargs) -> str:
    try:
        user_id = resolve_user_id(args, kwargs)
    except SessionLoadError:
        raise  # the session is unknown, not absent (28.10)
    except Exception:
        user_id = None
    from src.sessions import BOARD_KEPT_NOTE, HIDDEN_BOARD_NOTE, board_lock_for, board_lock_reason_for

    locked = board_lock_for(kwargs)
    hidden = bool(locked) and board_lock_reason_for(kwargs) == "owned"  # the student's own position stays (2026-10-20)
    result = get_lesson(
        lesson=str(args.get("lesson") or ""),
        user_id=user_id,
        locale=args.get("locale") or "ru",
        show=args.get("show") is not False and (not locked or hidden),
    )
    if isinstance(result, dict) and result.get("locked"):
        # The lesson is closed; the rule it teaches is still the coach's to explain and show, with its own example
        # (src/rule_examples; tester 25.11: «показать пример на доске сейчас не получилось» for en passant).
        from src import rule_examples
        from src.learn_access import LOCKED_RULE_NOTE

        rule = rule_examples.for_words(str(result.get("title") or "")) or rule_examples.for_words(str(args.get("lesson") or ""))
        if rule:
            own = rule_examples.topic(rule, args.get("locale") or "ru", args.get("show") is not False and (not locked or hidden))
            result.update({k: own[k] for k in ("example", "board_actions", "board_hint") if k in own})
            result["note"] = LOCKED_RULE_NOTE
    try:  # a question about a rule is answered on a board that shows the rule (src/rule_examples.over, 26.11)
        from src import rule_examples as _rules

        result = _rules.over(result, str(kwargs.get("student_message") or kwargs.get("utterance") or ""),
                             args.get("locale") or "ru", args.get("show") is not False and (not locked or hidden))
    except Exception:  # noqa: BLE001 — the lesson is told as it was
        pass
    if locked and isinstance(result, dict):
        result.pop("board_actions", None)
        result["board_hint"] = HIDDEN_BOARD_NOTE if hidden else BOARD_KEPT_NOTE
    try:  # an example put over a warm-up's puzzle: the break is said in this very answer (src/warmup.left_for)
        from src import warmup
        from src.sessions import _tool_session

        warmup.left_for(_tool_session(kwargs), result)
    except Exception:  # noqa: BLE001 — the warm-up's bookkeeping never breaks a tool
        pass
    try:  # the lesson is on the board: «Дальше» goes on with ITS tasks (src/tools/puzzles.line_up_lesson, 29.11)
        from src.sessions import _tool_session
        from src.tools.puzzles import line_up_lesson

        lined = line_up_lesson(_tool_session(kwargs), result)
        if lined and isinstance(result, dict):
            result["tasks_lined_up"] = lined
            result["tasks_hint"] = (f"The system has lined up the lesson's other {lined} task{'s' if lined != 1 else ''}: "
                                    "when the student solves the one on the board, gives up, or asks for a task, they "
                                    "say «дальше» and the system puts the next one up — do not set one up yourself.")
    except Exception:  # noqa: BLE001 — the lesson is told as it was
        pass
    return json.dumps(result, ensure_ascii=False)


registry.register(
    name="get_learning_path",
    toolset="chess",
    schema=LEARNING_PATH_SCHEMA,
    handler=_handle_get_learning_path,
    description="The site's study programme with the student's progress.",
    emoji="🗺️",
)

registry.register(
    name="get_lesson",
    toolset="chess",
    schema=LESSON_SCHEMA,
    handler=_handle_get_lesson,
    description="Read one lesson: text, exercise, puzzles, link.",
    emoji="📖",
)
