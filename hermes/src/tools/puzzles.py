"""Tool: get_puzzle — a verified tactical puzzle from the Lichess puzzle set.

Before this tool the coach had no puzzle source: ``set_puzzle`` took a FEN and
a solution the model made up, and the student could not solve them. Now the
coach asks for a puzzle by theme and rating and gets a real position with a
verified solution. The first puzzle goes on the board with the result itself
(2026-09-30): the model used to spend a second step — about 1.5 s — calling
``board_control set_puzzle`` for it.
"""

import json
import re
import logging
import random
from typing import Optional

from tools.registry import registry

from src.board_protocol import SetPuzzle
from src.puzzle_db import THEME_ALIASES, db_available, find_puzzles, resolve_theme, stats

logger = logging.getLogger(__name__)

_THEME_LIST = ", ".join(sorted(THEME_ALIASES))

GET_PUZZLE_SCHEMA = {
    "name": "get_puzzle",
    "description": (
        "Get a verified tactical puzzle by theme and rating — from the site's own sets of tasks on the "
        "theme first (the student's programme, with the set's address), else the Lichess puzzle set. "
        "Returns the position the student must solve (FEN, side to move), the "
        "solution in SAN, rating and themes. ALWAYS use this instead of inventing "
        "a puzzle. The first returned puzzle is put on the student's board "
        "automatically — do not call board_control for it. "
        f"Themes (English tags, RU/KK phrases like «вилка», «связка», «мат в 2» are accepted): {_THEME_LIST}."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "theme": {
                "type": "string",
                "description": "Theme tag or phrase, e.g. 'fork', 'pin', 'mateIn2', 'endgame', «связка». Omit for any theme.",
            },
            "rating": {
                "type": "integer",
                "description": "Target puzzle rating (Lichess scale, ~600–2800). Use the student's rating; omit for any.",
            },
            "opening": {
                "type": "string",
                "description": "Optional opening tag filter, e.g. 'Sicilian_Defense', 'Italian_Game'.",
            },
            "count": {
                "type": "integer",
                "description": "How many puzzles to return (1–10, default 1): «дай три задачи», «несколько задач» → 3; "
                               "the first goes on the board, the rest are lined up in the result.",
            },
            "any": {
                "type": "boolean",
                "description": "True when the student asked for any puzzle («любую задачу», «случайную»), not the next set of their programme.",
            },
            "exclude_ids": {
                "type": "array",
                "items": {"type": "string"},
                "description": "Puzzle ids already shown in this session, to avoid repeats.",
            },
        },
    },
}


# The site's sets of tasks by the theme's words: «Связка — Набор 1», «Двойной удар —
# Набор 3», «Мат в 3 хода — Набор 2», «Эндшпиль — Набор 6» (course titles, 2026-10-04).
_SITE_STEMS = {
    "fork": ("двойной удар", "вилк"), "pin": ("связк",), "skewer": ("сквозн",), "mate": ("мат",),
    "mateIn1": ("мат в 1",), "mateIn2": ("мат в 2",), "mateIn3": ("мат в 3",), "mateIn4": ("мат в 4",),
    "backRankMate": ("ладейн", "мат"), "deflection": ("отвлеч",), "attraction": ("завлеч",),
    "capturingDefender": ("уничтожение защит",), "xRayAttack": ("рентген",), "endgame": ("эндшпил",),
    "discoveredAttack": ("открыт",), "hangingPiece": ("выигрыш",), "sacrifice": ("жертв",),
}


MAX_COUNT = 10
_COUNT_WORDS = {"два": 2, "две": 2, "пару": 2, "пара": 2, "три": 3, "четыре": 4, "пять": 5, "шесть": 6, "несколько": 3,
                "нескольк": 3, "two": 2, "couple": 2, "three": 3, "four": 4, "five": 5, "several": 3, "a few": 3,
                "екі": 2, "үш": 3, "төрт": 4, "бес": 5, "бірнеше": 3}
_COUNT_RE = re.compile(
    r"(?<![\w-])(?P<n>\d{1,2}|два|две|пару|пара|три|четыре|пять|шесть|несколько|нескольк\w*|two|couple(?:\s+of)?|three|four|"
    r"five|several|a\s+few|екі|үш|төрт|бес|бірнеше)\s+(?:[\w-]+\s+){0,2}?(?:задач\w*|задани\w*|упражнени\w*|пазл\w*|"
    r"головоломк\w*|puzzles?|tasks?|exercises?|есеп\w*|жаттығу\w*)(?![\w-])", re.IGNORECASE)


def count_in_words(text: str) -> Optional[int]:
    """The number of puzzles the student's words ask for — «дай три задачи», «пару задач на вилку»,
    "two puzzles" — or None (one, or no number)."""
    m = _COUNT_RE.search((text or "").replace("ё", "е"))
    if not m:
        return None
    raw = m.group("n").lower()
    if raw.isdigit():
        n = int(raw)
    else:
        n = next((v for k, v in _COUNT_WORDS.items() if raw.startswith(k.split()[0])), None)
        if n is None:
            return None
    return max(1, min(n, MAX_COUNT)) if n > 1 else None


# «Ещё», «другую», «следующую» without a theme: the student goes on with what they asked for last.
_MORE = re.compile(r"(?<![\w-])(?:ещ[её]|еще|друг\w+|следующ\w+|дальше|another|next|more|тағы|келесі)(?![\w-])", re.IGNORECASE)
# «Дальше», «следующую», «сдаюсь, давай следующую»: the next task of the queue (no noun needed).
NEXT_IN_QUEUE = re.compile(r"(?<![\w-])(?:следующ\w*|дальше|далее|next|келесі)(?![\w-])", re.IGNORECASE)


def _set_link_hint(puzzle: dict, lead: str = "give the set") -> str:
    """How the model gives the address of the site's set a task is from: as a markdown link the site and the app
    open — the bare address was printed as text (tester, 16.11; src/lesson_links.py rewrites what still comes
    bare). "" without an address."""
    if not puzzle.get("url"):
        return ""
    from src.lesson_links import lesson_md

    return (f"; {lead} as a markdown link, exactly {lesson_md(puzzle.get('lesson') or '', puzzle['url'])} — never "
            "the bare address (spoken aloud: the set's name only)")


def _with_place(action: dict, place: Optional[dict]) -> dict:
    """A warm-up puzzle's command to the board carries its place in the set («Задача 2 из 5»): the clients show it on
    the puzzle panel, where the coach's words are hidden while the puzzle is on (tester, 18.11: «номер задачи нигде
    не видно»). Absent outside a warm-up — the command is as before."""
    if place and place.get("n") and place.get("of"):
        action["place"] = {"n": int(place["n"]), "of": int(place["of"])}
    return action


def queued_puzzle_result(puzzle: dict, left: int, place: Optional[dict] = None) -> dict:
    """A get_puzzle-shaped result for the next task of the student's queue («дай три задачи» → «дальше»). *place*:
    {"n", "of"} when the queue is a warm-up's (src/warmup.py, 18.11) — the server's count, said with the puzzle."""
    from src import warmup

    shown = SetPuzzle(fen=puzzle["fen"], solution=puzzle.get("solution") or [], puzzle_id=puzzle.get("puzzle_id"))
    where = (f"the site's set «{puzzle.get('lesson')}»" + (f" (course «{puzzle.get('course')}»)" if puzzle.get("course") else "")
             if puzzle.get("lesson") else "the puzzles asked for")
    return {
        "theme": (puzzle.get("themes") or [None])[0],
        "rating": puzzle.get("rating"),
        "count": 1,
        "source": puzzle.get("source") or "queue",
        "from_queue": True,
        "left_in_queue": left,
        "puzzles": [puzzle],
        "on_board": puzzle.get("puzzle_id"),
        "how_to_show": (
            f"The next task of what the student asked for is already on the board — do not call board_control for it. "
            + (warmup.place_note(place) + " " if place else "")
            + (f"It is task {puzzle.get('n')} of {puzzle.get('of')} of {where}. " if puzzle.get("n") else "")
            + f"{left} more {'is' if left == 1 else 'are'} lined up after it. Say whose move it is and what to look for, "
            "never the solution" + _set_link_hint(puzzle) + "."
        ),
        **({"place": place, "say_place": warmup.say_place(place)} if place else {}),
        "board_actions": [_with_place(shown.model_dump(by_alias=True), place)],
    }


def _seen(pid: str, fen: Optional[str], excluded: set, keys) -> bool:
    """The task has been on a board of the session: by its id, or — put up by a door that names no id (the model's
    own set_puzzle from a lesson's list) — by its position (src/tasks.py, 29.11). *keys*: position → the id the task
    there came with, or None. A task that came WITH an id is that task only: another task of the set on the very
    same position (a second solution asked for) is not it."""
    if pid in excluded:
        return True
    if not keys or not fen:
        return False
    from src.boards import line_key

    key = line_key(fen)
    return key in keys and keys[key] in (None, pid)


def lesson_task_id(lesson_id, n) -> str:
    """The id of task *n* of a site's lesson — the same whichever door puts the task up."""
    return f"site:{lesson_id}:{n}"


def lesson_tasks(full: dict, themes: Optional[list] = None, **extra) -> list:
    """The tasks of a lesson read in full (``learning_path.get_lesson``), shaped like puzzles of the set — id, side to
    move, solution, the lesson's title and address, the task's place in it. Tasks with no position or no solution,
    or a position that cannot be read, are left out."""
    import chess

    tasks = [p for p in full.get("puzzles") or [] if p.get("fen") and p.get("solution")]
    course = full.get("course") or {}
    out = []
    for p in tasks:
        try:
            side = "white" if chess.Board(p["fen"]).turn else "black"
        except Exception:  # noqa: BLE001
            continue
        out.append({
            "puzzle_id": lesson_task_id(full.get("lesson_id"), p.get("n")), "fen": p["fen"], "side_to_move": side,
            "solution": list(p["solution"]), "rating": None, "themes": list(themes or []), "hint": p.get("hint") or "",
            "source": "site_lesson", **extra, "lesson": full.get("title"),
            "course": course.get("title") if isinstance(course, dict) else course,
            "url": full.get("url"), "n": p.get("n"), "of": len(tasks),
        })
    return out


def line_up_lesson(session, lesson: dict) -> int:
    """A lesson went on the student's board (its diagram, or its first task): the rest of ITS tasks are what «Дальше»
    brings — the lesson is what the student is doing now. Until 29.11 the lesson's task was a stranger to the
    request for the next one: it came from the programme's next set, which was this lesson's first task again when
    the lesson was the student's next (tester 28.11), and another lesson's when it was not.

    Not over a warm-up that is on: its «дальше» is kept (src/warmup.left_for has said the break). Returns how many
    tasks were lined up."""
    if session is None or not isinstance(lesson, dict) or lesson.get("error") or lesson.get("locked"):
        return 0
    actions = [a for a in lesson.get("board_actions") or [] if isinstance(a, dict)]
    if not any(a.get("type") in ("set_puzzle", "set_fen") for a in actions):
        return 0
    state = session.warmup
    if state and not state.get("over"):
        return 0
    up = {a.get("puzzle_id") for a in actions if a.get("type") == "set_puzzle"}
    keys = session.puzzle_keys_shown
    solved = _solved_in_lesson(getattr(session, "user_id", None), lesson)
    rest = [t for t in lesson_tasks(lesson) if t["puzzle_id"] not in up and t["n"] not in solved
            and not _seen(t["puzzle_id"], t["fen"], session.puzzles_shown, keys)]
    if not rest and not session.puzzle_queue:
        return 0
    session.set_puzzle_queue(rest, theme="")
    return len(rest)


def _solved_in_lesson(user_id: Optional[str], full: dict) -> set:
    """The numbers of the lesson's tasks the student has completed — on the lesson page or at the coach
    (src/lesson_credit.done): they are not handed out again."""
    try:
        from src import lesson_credit

        return lesson_credit.done(user_id, str(full.get("lesson_id") or ""))
    except Exception:  # noqa: BLE001 — nothing known: nothing hidden
        return set()


def site_puzzle(theme: Optional[str], resolved: Optional[str], user_id: Optional[str] = None,
                locale: Optional[str] = "ru", exclude_ids: Optional[list] = None) -> Optional[dict]:
    """A task from the site's own sets on the theme — the student's programme —
    shaped like a Lichess puzzle, with the set's title and address. The first
    not-completed set whose title matches, its first task not shown yet. None
    when the site has no set for the theme (fail-open: Lichess then)."""
    found = site_puzzles(theme, resolved, user_id=user_id, locale=locale, exclude_ids=exclude_ids, count=1)
    return found[0] if found else None


def site_puzzles(theme: Optional[str], resolved: Optional[str], user_id: Optional[str] = None,
                 locale: Optional[str] = "ru", exclude_ids: Optional[list] = None, count: int = 1,
                 exclude_keys=None) -> list:
    """Up to *count* tasks from the site's sets on the theme, in the programme's order — the rest of the
    set the student is on, then the next matching set («дай три задачи на связку», 20.10)."""
    out: list = []
    try:
        from src.tools.learning_path import _loc, fetch_programme, fetch_progress, get_lesson
        from src.tools.training_recommender import match_lessons

        stems = tuple(_SITE_STEMS.get(resolved or "", ())) + tuple(
            THEME_ALIASES.get(resolved, ()) if resolved else ()) + ((theme.strip().lower(),) if theme else ())
        stems = tuple(dict.fromkeys(s for s in stems if s and len(s) >= 3))
        if not stems:
            return out
        programme = fetch_programme()
        if not programme:
            return out
        progress = (fetch_progress(user_id) or {}) if user_id else {}
        excluded = set(exclude_ids or [])
        for c, m, l in match_lessons(programme, stems, progress, limit=6):
            if len(out) >= count:
                break
            if (l.get("lesson_type") or "") not in ("", "exercise", "puzzle", "practice"):
                continue
            full = get_lesson(l.get("id") or "", user_id=user_id, locale=locale, show=False)
            if "error" in full or full.get("ambiguous"):
                continue
            solved = _solved_in_lesson(user_id, full)
            for task in lesson_tasks(full, themes=[resolved or theme]):
                if task["n"] in solved or _seen(task["puzzle_id"], task["fen"], excluded, exclude_keys):
                    continue
                out.append(task)
                if len(out) >= count:
                    break
        return out
    except Exception:  # noqa: BLE001
        logger.debug("site puzzle lookup failed", exc_info=True)
        return out


def site_next_puzzle(user_id: Optional[str], locale: Optional[str] = "ru",
                     exclude_ids: Optional[list] = None) -> Optional[dict]:
    """«Дай задачу» with no theme: the next task of the student's own programme — the set they are on
    (or the first not completed), its first task not shown yet; the sets after it when that one has
    none (2026-10-16: a themeless request went to Lichess, past the programme). None when the
    programme is unavailable or every set is done (fail-open: Lichess then)."""
    found = site_next_puzzles(user_id, locale=locale, exclude_ids=exclude_ids, count=1)
    return found[0] if found else None


def site_next_puzzles(user_id: Optional[str], locale: Optional[str] = "ru",
                      exclude_ids: Optional[list] = None, count: int = 1, exclude_keys=None) -> list:
    """Up to *count* next tasks of the student's programme, in order (the rest of the set, then the next sets)."""
    out: list = []
    try:
        from src.tools.learning_path import fetch_programme, fetch_progress, get_lesson, iter_lessons, next_lesson

        programme = fetch_programme()
        if not programme:
            return out
        progress = (fetch_progress(user_id) or {}) if user_id else {}
        lessons = list(iter_lessons(programme))
        start = next_lesson(programme, progress)
        idx = next((i for i, t in enumerate(lessons) if start and t[2].get("id") == start[2].get("id")), 0)
        excluded = set(exclude_ids or [])
        for c, m, l in lessons[idx: idx + 12]:
            if len(out) >= count:
                break
            if (progress.get(l.get("id")) or {}).get("status") == "completed":
                continue
            full = get_lesson(l.get("id") or "", user_id=user_id, locale=locale, show=False)
            if "error" in full or full.get("ambiguous"):
                continue
            solved = _solved_in_lesson(user_id, full)
            for task in lesson_tasks(full, next_in_programme=True):
                if task["n"] in solved or _seen(task["puzzle_id"], task["fen"], excluded, exclude_keys):
                    continue
                out.append(task)
                if len(out) >= count:
                    break
        return out
    except Exception:  # noqa: BLE001
        logger.debug("site next puzzle lookup failed", exc_info=True)
        return out


def made_by(puzzle: dict, slug: Optional[str], piece: int) -> bool:
    """The puzzle's solution makes the motif with *piece*: a move of the solver by that piece — for a fork, one after
    which that piece forks. «Задачку на вилку конём» put up a fork by the queen (live run 04.11)."""
    import chess

    from src.motifs import _forks

    try:
        board = chess.Board(puzzle["fen"])
    except (KeyError, TypeError, ValueError):
        return False
    for i, san in enumerate(puzzle.get("solution") or []):
        try:
            move = board.parse_san(str(san))
        except ValueError:
            try:
                move = chess.Move.from_uci(str(san))
            except ValueError:
                return False
            if move not in board.legal_moves:
                return False
        if i % 2 == 0 and board.piece_type_at(move.from_square) == piece:
            after = board.copy(stack=False)
            after.push(move)
            if slug != "fork" or _forks(after, move.to_square):
                return True
        board.push(move)
    return False


_PIECE_NAMES = {1: "pawn", 2: "knight", 3: "bishop", 4: "rook", 5: "queen", 6: "king"}


def get_puzzle(
    theme: str = None,
    rating: int = None,
    opening: str = None,
    count: int = 1,
    exclude_ids: list = None,
    db_path: str = None,
    rng: random.Random = None,
    user_id: str = None,
    locale: str = "ru",
    any: bool = False,  # noqa: A002 — the tool argument's name
    piece: Optional[int] = None,
    exclude_keys=None,
) -> dict:
    """*piece*: the motif made by that piece only («задачу на вилку конём»): tasks whose solution does not make it
    with that piece are passed over; when none is found, the result says so (``piece_note``)."""
    from src import config

    resolved_early = resolve_theme(theme) if theme else None
    try:
        count = max(1, min(int(count or 1), MAX_COUNT))
    except (TypeError, ValueError):
        count = 1
    sites: list = []
    if config.COACH_PUZZLES_FROM_SITE and theme and not opening:
        sites = site_puzzles(theme, resolved_early, user_id=user_id, locale=locale, exclude_ids=exclude_ids,
                             count=count if not piece else max(count, 10), exclude_keys=exclude_keys)
        if piece:
            sites = [s for s in sites if made_by(s, resolved_early, piece)][:count]
    elif config.COACH_PUZZLES_FROM_SITE and not theme and not opening and not rating and not any and user_id:
        sites = site_next_puzzles(user_id, locale=locale, exclude_ids=exclude_ids, count=count,
                                  exclude_keys=exclude_keys)
    if sites:
        site = sites[0]
        shown = SetPuzzle(fen=site["fen"], solution=site["solution"], puzzle_id=site["puzzle_id"])
        where = f"the site's set «{site['lesson']}»" + (f" (course «{site['course']}»)" if site.get("course") else "")
        # «Дай три задачи»: the first goes on the board, the rest are lined up in the result — the model puts
        # the next one up itself when the student solves or gives up (no new get_puzzle needed).
        queued = ("" if len(sites) == 1 else
                  f" The student asked for several: {len(sites)} tasks are in this result, in the programme's order "
                  f"({', '.join(f'task {q.get('n')} of «{q.get('lesson')}»' for q in sites[1:])}); tell them how many "
                  "are lined up, and when they solve the one on the board or give up, put the next one up with "
                  "board_control set_puzzle (its fen, solution and puzzle_id are below) — do not call get_puzzle again "
                  "for them.")
        return {
            "theme": resolved_early or theme,
            "rating": None,
            "count": len(sites),
            "source": "site_lesson",
            "puzzles": sites,
            "on_board": site["puzzle_id"],
            "how_to_show": (
                f"The puzzle is already on the student's board — do not call board_control for it. It is task "
                f"{site.get('n')} of {site.get('of')} of {where}, "
                + ("the next set of the student's own programme (they asked for a puzzle, not a theme: say it is "
                   "where their programme continues; a random one — get_puzzle(any=true) — only if they ask)"
                   if site.get("next_in_programme") else "the student's own programme")
                + ": say so, say whose move it is and what to look for, never the solution"
                + (_set_link_hint(site, "and end the answer with the set") if site.get("url") else "")
                + ". For the next task simply call get_puzzle "
                "again (the same theme, or none): the server remembers the tasks already shown in this session."
                + queued
            ),
            "board_actions": [shown.model_dump(by_alias=True)],
        }
    if not db_available(db_path):
        return {
            "error": "Puzzle database is not installed on this server "
                     "(scripts/import_puzzles.py builds it from the Lichess puzzle set).",
        }
    resolved = resolve_theme(theme) if theme else None
    if theme and not resolved:
        return {
            "error": f"Unknown theme {theme!r}.",
            "known_themes": sorted(THEME_ALIASES),
        }
    try:
        rating_int = int(rating) if rating is not None else None
    except (TypeError, ValueError):
        rating_int = None

    puzzles = find_puzzles(
        theme=resolved,
        rating=rating_int,
        opening=opening,
        exclude_ids=exclude_ids,
        count=count if not piece else 10,
        db_path=db_path,
        rng=rng,
    )
    piece_note = ""
    if piece and puzzles:
        seen = set(exclude_ids or [])
        fit, tries = [p for p in puzzles if made_by(p, resolved, piece)], 0
        while len(fit) < count and tries < 5:
            tries += 1
            seen |= {p.get("puzzle_id") for p in puzzles}
            more = find_puzzles(theme=resolved, rating=rating_int, opening=opening, exclude_ids=sorted(seen), count=10,
                                db_path=db_path, rng=rng)
            if not more:
                break
            puzzles += more
            fit += [p for p in more if made_by(p, resolved, piece)]
        if fit:
            puzzles = fit[:count]
        else:
            puzzles = puzzles[:count]
            piece_note = (f"No {resolved or theme} made by the {_PIECE_NAMES.get(piece, 'piece')} was found: this "
                          f"puzzle's {resolved or theme} is made by another piece — tell the student so, never call "
                          f"it a {_PIECE_NAMES.get(piece, '')} {resolved or theme}.")
    if not puzzles:
        return {
            "error": "No puzzle matched.",
            "theme": resolved,
            "rating": rating_int,
            "hint": "Try another theme or drop the opening filter.",
        }
    first = puzzles[0]
    shown = SetPuzzle(fen=first["fen"], solution=first["solution"], puzzle_id=first["puzzle_id"])
    return {
        "theme": resolved,
        "rating": rating_int,
        "count": len(puzzles),
        "puzzles": puzzles,
        "on_board": first["puzzle_id"],
        "how_to_show": (
            "The first puzzle is already on the student's board — do not call board_control "
            "for it. Say whose move it is and what to look for, never the solution. Another "
            "puzzle from this list: board_control set_puzzle with its puzzle_id." + (" " + piece_note if piece_note else "")
        ),
        "board_actions": [shown.model_dump(by_alias=True)],
    }


# ── The warm-up: a mixed set at the student's level (17.11) ─────────────────────────────────────────
# The daily plan's card «Разминка: тактика» promised five puzzles and sent the generic «Дай мне тактическую
# задачу» — the next task of the student's programme, so a beginner on the set «Ладья» got five near-identical
# rook mates in one, one request at a time (tester, 16.11). The card now asks for the warm-up in its own words
# (src/board_lock.asks_warmup) and the set is built here: one puzzle from each of N different families of motifs,
# all near the student's rating, none shown before in the session, lined up in the session's queue («дальше»).
# The plain request keeps its meaning — the programme's next task (16.10).
WARMUP_FAMILIES = (
    ("fork",), ("pin",), ("skewer", "xRayAttack"), ("discoveredAttack", "doubleCheck"),
    ("hangingPiece", "trappedPiece"), ("mateIn1", "mateIn2", "backRankMate", "smotheredMate"),
    ("deflection", "attraction"), ("sacrifice",), ("capturingDefender",), ("promotion", "advancedPawn"),
    ("intermezzo",), ("clearance", "interference"),
)
# A warm-up puzzle is at most this far from the student's rating: a motif the set has only far above it is passed over.
WARMUP_RATING_SPREAD = 200
# The Lichess puzzle scale the tool works in (GET_PUZZLE_SCHEMA): a profile rating outside it is brought inside.
WARMUP_RATING_RANGE = (600, 2800)


def _profile_rating(user_id: str) -> Optional[int]:
    from src.user_profile import load_user_profile

    profile = load_user_profile(user_id)
    return None if getattr(profile, "load_failed", False) else profile.rating


# How the student's rating is read. src/server.py points this at its cached profile (the copy every turn uses).
profile_rating = _profile_rating


def student_rating(user_id: Optional[str]) -> int:
    """The rating a warm-up is built around: the student's profile rating — the number the prompt shows the model
    for get_puzzle's rating argument (UserProfile.to_prompt_context) — inside the puzzle set's scale. A student
    with no profile row, or whose profile cannot be read now, has the profile's own default (1200), as the model
    is told for them everywhere else."""
    from src.user_profile import UserProfile

    default = UserProfile.model_fields["rating"].default
    rating = None
    if user_id:
        try:
            rating = profile_rating(user_id)
        except Exception:  # noqa: BLE001 — the default is still a level to start from
            rating = None
    try:
        rating = int(rating) if rating else default
    except (TypeError, ValueError):
        rating = default
    low, high = WARMUP_RATING_RANGE
    return max(low, min(rating, high))


def warmup_puzzles(rating: int, count: int, exclude_ids: Optional[list] = None, db_path: Optional[str] = None,
                   rng: Optional[random.Random] = None) -> list:
    """Up to *count* puzzles of different motifs within WARMUP_RATING_SPREAD of *rating*, none of *exclude_ids*:
    the families in a random order, one puzzle from each (its motif picked at random inside the family). When the
    set has fewer families at this rating than puzzles asked for, the rest are other puzzles of the families that
    do have them. [] when the puzzle database is not installed or has nothing near the rating."""
    if not db_available(db_path):
        return []
    rng = rng or random
    count = max(1, min(int(count or 1), MAX_COUNT))
    seen = {str(x) for x in (exclude_ids or []) if x}
    families = [list(f) for f in WARMUP_FAMILIES]
    rng.shuffle(families)
    picked: list = []

    def take(theme: str) -> bool:
        found = find_puzzles(theme=theme, rating=rating, exclude_ids=sorted(seen), count=3, db_path=db_path, rng=rng)
        for puzzle in found:
            if abs(int(puzzle.get("rating") or 0) - rating) <= WARMUP_RATING_SPREAD:
                seen.add(str(puzzle["puzzle_id"]))
                picked.append({**puzzle, "warmup_theme": theme})
                return True
        return False

    alive: list = []  # the motifs the set has at this rating, for a second round
    for family in families:
        if len(picked) >= count:
            break
        rng.shuffle(family)
        for theme in family:
            if take(theme):
                alive.append(theme)
                break
    while len(picked) < count and alive:
        alive = [theme for theme in alive if len(picked) < count and take(theme)]
    return picked


def warmup_result(puzzles: list, rating: int, place: Optional[dict] = None) -> dict:
    """A get_puzzle-shaped result for a warm-up set: the first puzzle on the board, the rest for the queue. *place*:
    the first puzzle's place in the set (src/warmup.start) — None for a set of one."""
    from src import warmup

    first = puzzles[0]
    shown = SetPuzzle(fen=first["fen"], solution=first["solution"], puzzle_id=first["puzzle_id"])
    themes = ", ".join(str(p.get("warmup_theme")) for p in puzzles)
    left = len(puzzles) - 1
    return {
        "theme": None,
        "rating": rating,
        "count": len(puzzles),
        "source": "warmup",
        "warmup": True,
        "puzzles": puzzles,
        "on_board": first["puzzle_id"],
        "how_to_show": (
            f"This is the WARM-UP the student asked for: {len(puzzles)} puzzle{'s' if len(puzzles) != 1 else ''} of "
            f"different themes ({themes}, in this order) around their level (rating about {rating}), from the puzzle "
            "set — not the programme's next set. The first is already on the student's board — do not call "
            "board_control or get_puzzle for it. Say it is a warm-up of that many different puzzles, whose move it "
            "is and what to look for, never the solution."
            + (f" The other {left} {'is' if left == 1 else 'are'} lined up: when the student solves the one on the "
               "board or gives up, they say «дальше» and the next one goes up (get_puzzle with no arguments does the "
               "same) — never set one up yourself." if left else "")
            + (" " + warmup.place_note(place) + f" After the last one «дальше» ends the warm-up: it is exactly "
               f"{len(puzzles)} puzzles, the system sets no more." if place else "")
        ),
        **({"place": place, "say_place": warmup.say_place(place)} if place else {}),
        "board_actions": [_with_place(shown.model_dump(by_alias=True), place)],
    }


def _handle_get_puzzle(args: dict, **kwargs) -> str:
    from src.identity import resolve_user_id
    from src.session_persistence import SessionLoadError

    try:
        user_id = resolve_user_id(args, kwargs)
    except SessionLoadError:
        raise  # see src/tools/__init__.py: a clear error, not a puzzle outside the session (28.10)
    except Exception:  # noqa: BLE001
        user_id = None
    # The session remembers every puzzle it has put up: «ещё задачу» moves on to the next task even when
    # the model forgets exclude_ids (production, 20.10: task 1 of the same set again and again).
    session = None
    exclude = {str(x) for x in (args.get("exclude_ids") or []) if x}
    exclude_keys: dict = {}
    try:
        from src.sessions import session_for

        session = session_for(kwargs)
        if session is not None:
            exclude |= session.puzzles_shown
            # …and every task that came with no id — a lesson's own, the model's set_puzzle — by its position
            # (tester 28.11: the lesson «Слон» put its first task up, and «Дальше» after it was that task again).
            exclude_keys = session.puzzle_keys_shown
    except SessionLoadError:
        raise
    except Exception:  # noqa: BLE001 — without a session the model's own list is all there is
        session = None
    words = str(kwargs.get("student_message") or kwargs.get("utterance") or "")
    count = args.get("count") or 1
    try:
        count = int(count)
    except (TypeError, ValueError):
        count = 1
    if count <= 1:
        # «Дай три задачи на связку», «несколько задач»: the words name the number when the model does not.
        count = count_in_words(words) or 1
    theme = args.get("theme")
    from src import warmup

    if session is not None:
        # «Дай мне задачу 00sHx ещё раз» — the puzzle card's «Решить»: that very task, from the session's record
        # (src/tasks.named). It was read as a request for a new puzzle and another one went up (found 29.11 by the
        # scenarios; the app's card asks in these words, the site's re-applies the card's own action).
        from src import tasks

        again = tasks.named(session, words)
        if again:
            result = queued_puzzle_result(
                {"puzzle_id": again["puzzle_id"], "fen": again["fen"], "solution": list(again.get("solution") or [])},
                len(session.puzzle_queue), place=warmup.place_of(session, again["puzzle_id"]))
            result["again"] = True
            result["how_to_show"] = ("This is the puzzle the student asked to see AGAIN — the very same one, back on "
                                     "the board from its start. " + result["how_to_show"])
            return json.dumps(result, indent=2, ensure_ascii=False)
    plain = not theme and not args.get("any") and not args.get("opening")
    if session is not None and plain:
        # The same request again — the model's own call for words the server's step has just answered: the same
        # answer, not the next puzzle of the warm-up, a new set or a puzzle after its ending (18.11).
        again = warmup.same_request(session, words, kwargs.get("caller"))
        if again:
            return json.dumps(again, indent=2, ensure_ascii=False)
    # The warm-up card, or «разминка: дай пять разных задач» in the student's own words: a mixed set at their level
    # (17.11) — a new set even when an older queue is waiting. Without the puzzle database, or with nothing near
    # the rating, the request goes on as any other (the programme's next tasks) — still a warm-up of that many.
    warm_asked = False
    if not theme and not args.get("opening"):
        from src.board_lock import asks_warmup

        if asks_warmup(words):
            from src.daily_plan import PUZZLES_PER_CARD

            warm_asked = True
            count = count if count > 1 else PUZZLES_PER_CARD   # the number the words name, else the card's five
            rating = student_rating(user_id)
            picked = warmup_puzzles(rating, count, exclude_ids=sorted(exclude))
            if picked:
                place = None
                if session is not None:
                    session.note_puzzles_shown([str(p["puzzle_id"]) for p in picked])
                    place = warmup.start(session, picked)
                result = warmup_result(picked, rating, place)
                if session is not None:
                    warmup.remember(session, words, result, kwargs.get("caller"))
                return json.dumps(result, indent=2, ensure_ascii=False)
    # The next puzzle asked for after the LAST one of a warm-up — «дальше», the puzzle panel's button (it sends the
    # plain request): the warm-up is over, no puzzle goes up (18.11; the tester got a sixth and a seventh).
    # «Дальше» after the warm-up's puzzle was left unsolved for something else (an example over it, a pasted game):
    # that puzzle again, from its start — «напиши «дальше», чтобы вернуться к ней» is kept (tester 26.11: the next
    # one came and the third stayed unsolved).
    if session is not None and plain and not warm_asked:
        back = warmup.resume(session)
        if back:
            warmup.put_up(session, back.get("puzzle_id"), back.get("fen"))
            result = queued_puzzle_result(back, len(session.puzzle_queue),
                                          place=warmup.place_of(session, back.get("puzzle_id")))
            result["resumed"] = True
            result["how_to_show"] = ("This is the puzzle of the warm-up the student left unsolved — it is back on the "
                                     "board from its start. " + result["how_to_show"])
            return json.dumps(warmup.remember(session, words, result, kwargs.get("caller")), indent=2,
                              ensure_ascii=False)
    if session is not None and plain and not warm_asked:
        over = warmup.over_result(session, words, kwargs.get("caller"))
        if over:
            return json.dumps(over, indent=2, ensure_ascii=False)
    # «Дальше», «ещё задачу» after «дай три задачи»: the next one of those, from the session's queue — no
    # new lookup, no repeat (21.10). In a warm-up it comes with its place in the set.
    if session is not None and session.puzzle_queue and plain and not warm_asked:
        nxt = session.pop_puzzle()
        if nxt:
            session.note_puzzles_shown([str(nxt.get("puzzle_id"))])
            warmup.put_up(session, nxt.get("puzzle_id"), nxt.get("fen"))
            result = queued_puzzle_result(nxt, len(session.puzzle_queue),
                                          place=warmup.place_of(session, nxt.get("puzzle_id")))
            return json.dumps(warmup.remember(session, words, result, kwargs.get("caller")), indent=2,
                              ensure_ascii=False)
    if not theme and not warm_asked and session is not None and session.last_puzzle_theme and _MORE.search(words):
        theme = session.last_puzzle_theme  # «ещё задачу» after «задачу на вилку»: the same theme
    piece = None
    try:  # «задачку на вилку конём»: the fork by the knight, not any fork (live run 04.11)
        from src.motifs import motif_piece

        asked = motif_piece(words) or motif_piece(str(theme or ""))
        if asked and (resolve_theme(theme) if theme else asked[0]) == asked[0]:
            piece = asked[1]
            theme = theme or asked[0]
    except Exception:  # noqa: BLE001
        piece = None
    result = get_puzzle(
        theme=theme,
        rating=args.get("rating"),
        opening=args.get("opening"),
        count=count,
        exclude_ids=sorted(exclude),
        any=bool(args.get("any")),
        user_id=user_id,
        locale=args.get("locale") or "ru",
        piece=piece,
        exclude_keys=exclude_keys,
    )
    if session is not None and isinstance(result, dict):
        puzzles = result.get("puzzles") or []
        session.note_puzzles_shown([str(p.get("puzzle_id")) for p in puzzles if p.get("puzzle_id")])
        if puzzles and warm_asked:
            # The warm-up served from the programme (no puzzle database, nothing near the rating): the same frame.
            place = warmup.start(session, puzzles)
            if place:
                result = {**result, "warmup": True, "place": place, "say_place": warmup.say_place(place),
                          "how_to_show": f"{result.get('how_to_show', '')} This is the WARM-UP the student asked "
                                         f"for, {len(puzzles)} tasks of their programme. {warmup.place_note(place)} "
                                         "In the warm-up the system puts the next one up when they say «дальше» "
                                         "— leave it to the system; after the last one «дальше» ends the warm-up."}
                warmup.remember(session, words, result, kwargs.get("caller"))
        elif puzzles:
            session.set_puzzle_queue(puzzles[1:], theme=theme or "")
    # A puzzle is what the student asked for: only a strict board lock keeps it off the board,
    # and the model then hears so (src/board_truth.py, for every tool).
    return json.dumps(result, indent=2, ensure_ascii=False)


registry.register(
    name="get_puzzle",
    toolset="chess",
    schema=GET_PUZZLE_SCHEMA,
    handler=_handle_get_puzzle,
    description="Get a verified tactical puzzle by theme and rating.",
    emoji="🧩",
)


# ── The solution of the puzzle on the board, shown by the system (23.10) ────────────────────────────
# «Сдаюсь, покажи решение» on the mate-in-two puzzle: the solution Qf3+ Kg1 Nh3# was in the model's private
# block and it still told «Qf3+ Kg1 и Qh1#» (prod, 23.10). The solution is a fact of the puzzle, so the system
# shows it (arrows) and tells the model the exact line; the model only explains why.
ASKS_SOLUTION = re.compile(
    r"(?<![\w-])(?:сда[юё]сь|сдаться|сдалс\w*|не\s+знаю|не\s+вижу|не\s+могу\s+(?:найти|решить)|"
    r"(?:покажи|скажи|дай|назови|какое|открой|раскрой)\s+(?:мне\s+|уже\s+|тогда\s+)?(?:решени\w*|ответ\w*|правильн\w+\s+ход\w*)|"
    r"решени[ея]\s*\?|ответ\s*\?|реши\s+(?:её|ее|сам|за\s+меня)|"
    r"i\s+give\s+up|give\s+up|(?:show|tell)\s+(?:me\s+)?the\s+(?:solution|answer)|what(?:'s|\s+is)\s+the\s+(?:solution|answer)|"
    r"i\s+don'?t\s+know|берілемін|шешімін\s+(?:көрсет|айт)\w*|жауабы\w*\s+(?:қандай|не))(?![\w-])", re.IGNORECASE)
# «сдаюсь, давай следующую», «не знаю, дай другую задачу»: the next task, not this one's solution.
_NOT_SOLUTION = re.compile(r"(?<![\w-])(?:следующ\w*|дальше|далее|друг(?:ую|ой)|ещ[её]|нов(?:ую|ая)|next|another|"
                           r"подсказк\w*|намёк\w*|hint\w*)(?![\w-])", re.IGNORECASE)


def asks_solution(text: str) -> bool:
    """The student gives up or asks for the solution of the puzzle in front of them."""
    t = text or ""
    return bool(ASKS_SOLUTION.search(t)) and not _NOT_SOLUTION.search(t)


def solution_line(board_rec) -> Optional[dict]:
    """The puzzle on *board_rec* and its solution in SAN from its start: {"fen", "sans", "reached", "next"} —
    *reached* half-moves of it are already on the board; None when the board is not a puzzle or has left the line."""
    import chess

    pz = getattr(board_rec, "puzzle", None) or {}
    solution = [str(m) for m in (pz.get("solution") or [])]
    if getattr(board_rec, "kind", None) != "puzzle" or not pz.get("fen") or not solution:
        return None
    try:
        line = chess.Board(pz["fen"])
        now = chess.Board(board_rec.fen)
    except (ValueError, IndexError):
        return None

    def key(b):
        return b.board_fen() + (" w" if b.turn else " b")

    sans, ucis, reached = [], [], None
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
                    return None
            except ValueError:
                return None
        sans.append(line.san(mv))
        ucis.append(mv.uci())
        line.push(mv)
    if reached is None:
        return None
    return {"fen": pz["fen"], "sans": sans, "ucis": ucis, "reached": reached, "next": sans[reached:]}


def numbered_line(fen: str, sans: list) -> str:
    """«1...Qf3+ 2.Kg1 Nh3#» from *fen*."""
    import chess

    b = chess.Board(fen)
    out = []
    for san in sans:
        if b.turn == chess.WHITE:
            out.append(f"{b.fullmove_number}.{san}")
        elif not out:
            out.append(f"{b.fullmove_number}...{san}")
        else:
            out.append(san)
        b.push_san(san)
    return " ".join(out)


def _handle_puzzle_solution(args: dict, **kwargs) -> str:
    """The solution is shown only when the student gave up or asked for it (17.11): their own words say so
    (``asks_solution``), or the site made the call for the words the server read as that (the voice page, caller
    "site" after /api/coach/voice/intent), or the solution of this puzzle was shown already. The model calling the
    tool on «подскажи идею, не называя ход» gets no arrows and no line — the sibling of the arrow it drew itself
    (src/solution_guard.py). With no words of the student at all the server cannot tell, and the solution stays
    hidden."""
    from src.sessions import session_for
    from src.solution_guard import is_revealed, reveal

    session = session_for(kwargs)
    board_rec = None
    try:
        board_rec = session.get_board(session.active_board_id) if session is not None else None
    except Exception:  # noqa: BLE001
        board_rec = None
    sol = solution_line(board_rec) if board_rec is not None else None
    if not sol:
        return json.dumps({"error": "No puzzle is on the board (or the board has left its line): nothing to show. "
                                    "Offer a puzzle with get_puzzle."})
    if not sol["next"]:
        return json.dumps({"ok": True, "solved": True, "line": numbered_line(sol["fen"], sol["sans"]),
                           "note": "The puzzle is already solved on the board: say so and offer the next one."})
    words = str(kwargs.get("student_message") or kwargs.get("utterance") or "")
    if not (asks_solution(words) or kwargs.get("caller") == "site" or is_revealed(board_rec)):
        return json.dumps({
            "ok": False, "withheld": True,
            "note": "The student has NOT asked for the solution and has not given up: it stays hidden, nothing was "
                    "drawn. Give a hint in words — the idea, the target or the piece to look at — and name no move "
                    "of the solution. When they say they give up or ask for the solution, the system shows it.",
        }, ensure_ascii=False)
    reveal(session, board_rec)  # from here on the solution's moves may be drawn (src/solution_guard.py)
    whole = numbered_line(sol["fen"], sol["sans"])
    arrows = [{"from": u[:2], "to": u[2:4], "brush": "green" if i % 2 == 0 else "blue"}
              for i, u in enumerate(sol["ucis"][sol["reached"]:])]
    return json.dumps({
        "ok": True, "line": whole, "moves": sol["sans"], "from_here": sol["next"], "reached": sol["reached"],
        "board_actions": [{"type": "draw_arrows", "arrows": arrows[:6]}],
        "note": (f"The solution is SHOWN on the board with arrows. Say it EXACTLY, move by move: {whole}"
                 + (f" (from the position on the board: {' '.join(sol['next'])})" if sol["reached"] else "")
                 + ". Then why each move works. Never substitute another move or another finish — this line is the "
                   "puzzle's verified solution."),
    }, ensure_ascii=False)


registry.register(
    name="puzzle_solution",
    toolset="chess",
    schema={"name": "puzzle_solution", "description": "Show the verified solution of the puzzle on the board "
            "— ONLY when the student gave up or asked for the solution (never for a hint: the call is then refused): "
            "arrows on the board and the exact line to say.",
            "parameters": {"type": "object", "properties": {}}},
    handler=_handle_puzzle_solution,
    description="The verified solution of the puzzle on the board, shown with arrows.",
    emoji="💡",
)


def puzzle_db_stats() -> dict:
    """Health-check helper: is the puzzle DB installed and how big is it."""
    return stats()
