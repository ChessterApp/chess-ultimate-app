"""
In-process cache of the static course tree: courses → modules → lessons.

Learn endpoints used to re-query this structure on every call (several
sequential Sydney round trips each). The tree is the same for every user and
every locale — rows carry all `*_ru`/`*_kk` columns and localization happens at
response time — so one copy per worker process is shared by `learn/<course>`,
`courses/progress`, `derived-profile` and slug resolution. Never put
user-specific data in it.

- TTL `TREE_TTL_SECONDS` (5 min). A cold load runs the three table reads in
  parallel; concurrent cold callers wait for one load instead of stampeding.
- `invalidate_course_tree()` drops it. No backend route edits courses/modules/
  lessons today (content changes come from scripts or the Supabase dashboard,
  which run outside this process), so the TTL is what bounds staleness; call it
  from any future in-process content write.
- Thread-safe; the cached lists and dicts must be treated as read-only.
"""

from __future__ import annotations

import threading
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field

TREE_TTL_SECONDS = 300
# PostgREST caps a response at `max-rows` (1000 on Supabase); page past it.
PAGE_SIZE = 1000


def _order_key(row):
    return (row.get('order_index') is None, row.get('order_index') or 0)


@dataclass(frozen=True)
class CourseTree:
    courses: list                                  # ordered by order_index
    modules_by_course: dict = field(default_factory=dict)   # course_id -> [module] by order_index
    lessons_by_module: dict = field(default_factory=dict)   # module_id -> [lesson] by order_index
    module_course: dict = field(default_factory=dict)       # module_id -> course_id
    lesson_course: dict = field(default_factory=dict)       # lesson_id -> course_id

    @classmethod
    def build(cls, courses, modules, lessons) -> 'CourseTree':
        courses = sorted(courses, key=_order_key)
        modules_by_course, module_course = {}, {}
        for m in sorted(modules, key=_order_key):
            modules_by_course.setdefault(m['course_id'], []).append(m)
            module_course[m['id']] = m['course_id']
        lessons_by_module, lesson_course = {}, {}
        for lesson in sorted(lessons, key=_order_key):
            lessons_by_module.setdefault(lesson['module_id'], []).append(lesson)
            if lesson['module_id'] in module_course:
                lesson_course[lesson['id']] = module_course[lesson['module_id']]
        return cls(courses, modules_by_course, lessons_by_module, module_course, lesson_course)

    def modules_for_course(self, course_id) -> list:
        return self.modules_by_course.get(course_id, [])

    def lessons_for_course(self, course_id) -> list:
        """Every lesson of the course, grouped by module order then lesson order."""
        return [
            lesson
            for m in self.modules_for_course(course_id)
            for lesson in self.lessons_by_module.get(m['id'], [])
        ]


_lock = threading.Lock()
_state = {'tree': None, 'loaded_at': 0.0}


def _select_all(client, table: str) -> list:
    rows, start = [], 0
    while True:
        page = (
            client.table(table).select('*')
            .order('order_index').order('id')
            .range(start, start + PAGE_SIZE - 1)
            .execute().data or []
        )
        rows.extend(page)
        if len(page) < PAGE_SIZE:
            return rows
        start += PAGE_SIZE


def load_course_tree(client) -> CourseTree:
    """Read the three tables in parallel (one round trip of wall time)."""
    with ThreadPoolExecutor(max_workers=3) as pool:
        courses, modules, lessons = pool.map(
            lambda table: _select_all(client, table), ('courses', 'modules', 'lessons'),
        )
    return CourseTree.build(courses, modules, lessons)


def get_course_tree(client) -> CourseTree:
    """The cached tree, loading it on a miss. Errors propagate and are not cached."""
    tree = _state['tree']
    if tree is not None and time.monotonic() - _state['loaded_at'] < TREE_TTL_SECONDS:
        return tree
    with _lock:
        tree = _state['tree']
        if tree is not None and time.monotonic() - _state['loaded_at'] < TREE_TTL_SECONDS:
            return tree
        tree = load_course_tree(client)
        _state['tree'], _state['loaded_at'] = tree, time.monotonic()
        return tree


def invalidate_course_tree() -> None:
    with _lock:
        _state['tree'], _state['loaded_at'] = None, 0.0
