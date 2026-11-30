"""
Shared fixture for the Learn endpoint golden/query-count tests (Nav speed P3).

`FakeSupabase` is a small PostgREST-shaped fake: select (with column
projection), eq, in_, order (multi-key), range, execute, plus rpc() dispatched
to Python stand-ins for the migration's SQL functions. It records every
round trip in `calls` so tests can assert query counts per endpoint.
"""

USER = 'user_golden'
OTHER = 'user_other'

# Inserted deliberately out of order_index order: an unordered select returns
# them in this (heap-like) order.
COURSES = [
    {'id': 'c-2', 'title': 'Tactics Path', 'title_ru': 'Тактика', 'slug': 'tactics',
     'level': 'intermediate', 'order_index': 2, 'description': 'Tactics', 'description_ru': 'Тактика'},
    {'id': 'c-1', 'title': 'Chess Basics', 'title_ru': 'Основы', 'slug': None,
     'level': 'beginner', 'order_index': 1, 'description': 'Basics', 'description_ru': None},
    {'id': 'c-3', 'title': 'Empty Course', 'title_ru': None, 'slug': 'empty',
     'level': 'advanced', 'order_index': 3, 'description': '', 'description_ru': None},
]

MODULES = [
    {'id': 'm-1b', 'course_id': 'c-1', 'title': 'Pieces', 'title_ru': 'Фигуры', 'order_index': 2},
    {'id': 'm-2a', 'course_id': 'c-2', 'title': 'Forks', 'title_ru': 'Вилки', 'order_index': 1},
    {'id': 'm-1a', 'course_id': 'c-1', 'title': 'Board', 'title_ru': 'Доска', 'order_index': 1},
]

LESSONS = [
    {'id': 'l-1a2', 'module_id': 'm-1a', 'title': 'Files', 'title_ru': 'Вертикали', 'slug': 'files',
     'lesson_type': 'exercise', 'order_index': 2, 'content': 'files', 'content_ru': 'вертикали'},
    {'id': 'l-1a1', 'module_id': 'm-1a', 'title': 'Squares', 'title_ru': 'Поля', 'slug': 'squares',
     'lesson_type': 'theory', 'order_index': 1, 'content': 'squares', 'content_ru': None},
    {'id': 'l-1b1', 'module_id': 'm-1b', 'title': 'The King', 'title_ru': 'Король', 'slug': None,
     'lesson_type': 'theory', 'order_index': 1, 'content': 'king', 'content_ru': 'король'},
    {'id': 'l-2a1', 'module_id': 'm-2a', 'title': 'Knight Fork', 'title_ru': 'Вилка конём', 'slug': 'knight-fork',
     'lesson_type': 'exercise', 'order_index': 1, 'content': 'fork', 'content_ru': 'вилка'},
    {'id': 'l-2a2', 'module_id': 'm-2a', 'title': 'Queen Fork', 'title_ru': None, 'slug': 'queen-fork',
     'lesson_type': 'theory', 'order_index': 2, 'content': 'qfork', 'content_ru': None},
    # Orphan: its module does not exist, so it belongs to no course.
    {'id': 'l-orphan', 'module_id': 'm-gone', 'title': 'Orphan', 'title_ru': None, 'slug': 'orphan',
     'lesson_type': 'exercise', 'order_index': 1, 'content': '', 'content_ru': None},
]

USER_PROGRESS = [
    {'user_id': USER, 'lesson_id': 'l-1a1', 'status': 'completed', 'completed_at': '2026-11-01T10:00:00+00:00',
     'started_at': '2026-11-01T09:50:00+00:00', 'time_spent_seconds': 600, 'score': 90},
    {'user_id': USER, 'lesson_id': 'l-1a2', 'status': 'completed', 'completed_at': '2026-11-02T23:59:59+00:00',
     'started_at': None, 'time_spent_seconds': 30, 'score': None},
    {'user_id': USER, 'lesson_id': 'l-1b1', 'status': 'in_progress', 'completed_at': None,
     'started_at': '2026-11-03T08:00:00+00:00', 'time_spent_seconds': 5, 'score': None},
    {'user_id': USER, 'lesson_id': 'l-2a1', 'status': 'completed', 'completed_at': None,
     'started_at': None, 'time_spent_seconds': 0, 'score': 100},
    {'user_id': USER, 'lesson_id': 'l-orphan', 'status': 'completed', 'completed_at': '2026-10-30T00:00:00+00:00',
     'started_at': None, 'time_spent_seconds': 0, 'score': None},
    {'user_id': OTHER, 'lesson_id': 'l-2a2', 'status': 'completed', 'completed_at': '2026-11-05T00:00:00+00:00',
     'started_at': None, 'time_spent_seconds': 0, 'score': None},
]

TABLES = {
    'courses': COURSES,
    'modules': MODULES,
    'lessons': LESSONS,
    'user_progress': USER_PROGRESS,
}


class FakeResult:
    def __init__(self, data):
        self.data = data


class FakeQuery:
    def __init__(self, db, table):
        self._db = db
        self._table = table
        self._cols = None
        self._filters = []
        self._orders = []
        self._range = None

    def select(self, cols='*', **_kwargs):
        self._cols = None if cols.strip() == '*' else [c.strip() for c in cols.split(',')]
        return self

    def eq(self, col, value):
        self._filters.append(lambda r: r.get(col) == value)
        return self

    def in_(self, col, values):
        allowed = set(values)
        self._filters.append(lambda r: r.get(col) in allowed)
        return self

    def order(self, col, desc=False):
        self._orders.append((col, desc))
        return self

    def range(self, start, end):
        self._range = (start, end)
        return self

    def limit(self, n):
        self._range = (0, n - 1)
        return self

    def execute(self):
        self._db.calls.append(('table', self._table))
        if self._table in self._db.fail_tables:
            raise RuntimeError(f'{self._table} unavailable')
        rows = [dict(r) for r in self._db.tables.get(self._table, []) if all(f(r) for f in self._filters)]
        for col, desc in reversed(self._orders):
            rows.sort(key=lambda r: (r.get(col) is None, r.get(col)), reverse=desc)
        if self._range:
            rows = rows[self._range[0]:self._range[1] + 1]
        if self._cols:
            rows = [{c: r.get(c) for c in self._cols} for r in rows]
        return FakeResult(rows)


class FakeRpc:
    def __init__(self, db, name, params):
        self._db, self._name, self._params = db, name, params

    def execute(self):
        self._db.calls.append(('rpc', self._name))
        handler = self._db.rpcs.get(self._name)
        if handler is None:
            raise RuntimeError(
                "{'code': 'PGRST202', 'message': 'Could not find the function "
                f"public.{self._name}(p_user_id) in the schema cache'}}"
            )
        return FakeResult(handler(self._db.tables, **self._params))


class FakeSupabase:
    def __init__(self, tables=None, rpcs=None, fail_tables=()):
        self.tables = tables or TABLES
        self.rpcs = rpcs or {}
        self.fail_tables = set(fail_tables)
        self.calls = []

    def table(self, name):
        return FakeQuery(self, name)

    def rpc(self, name, params):
        return FakeRpc(self, name, params)

    def count(self, kind=None):
        return len([c for c in self.calls if kind is None or c[0] == kind])


# ─── Python stand-ins for backend/migrations/20261130_058_learn_stats_rpc.sql ──
# Kept to the SQL's semantics; checked against a real Postgres 16 run of the
# migration on this fixture (see NAV_SPEED_P3_REPORT.md).

def rpc_course_progress_counts(tables, p_user_id):
    module_course = {m['id']: m['course_id'] for m in tables['modules']}
    lesson_course = {
        lesson['id']: module_course[lesson['module_id']]
        for lesson in tables['lessons'] if lesson['module_id'] in module_course
    }
    done = {
        p['lesson_id'] for p in tables['user_progress']
        if p['user_id'] == p_user_id and p['status'] == 'completed'
    }
    rows = []
    for c in tables['courses']:
        lesson_ids = [lid for lid, cid in lesson_course.items() if cid == c['id']]
        rows.append({
            'course_id': c['id'],
            'total_lessons': len(lesson_ids),
            'completed_lessons': len([lid for lid in lesson_ids if lid in done]),
        })
    return rows


def rpc_derived_profile_stats(tables, p_user_id):
    done = [
        p for p in tables['user_progress']
        if p['user_id'] == p_user_id and p['status'] == 'completed'
    ]
    courses = {c['id']: c for c in tables['courses']}
    module_course = {m['id']: m['course_id'] for m in tables['modules']}
    lessons = {lesson['id']: lesson for lesson in tables['lessons']}
    counts = {}
    for p in done:
        lesson = lessons.get(p['lesson_id'])
        course = courses.get(module_course.get(lesson['module_id'])) if lesson else None
        if course:
            key = (lesson['lesson_type'], course['level'])
            counts[key] = counts.get(key, 0) + 1
    return {
        'total_completions': len(done),
        'completion_dates': [p['completed_at'][:10] for p in done if p['completed_at']],
        'xp_counts': [{'lesson_type': t, 'level': lv, 'n': n} for (t, lv), n in counts.items()],
    }


RPCS = {
    'learn_course_progress_counts': rpc_course_progress_counts,
    'learn_derived_profile_stats': rpc_derived_profile_stats,
}
