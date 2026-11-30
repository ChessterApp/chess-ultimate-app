"""services/course_tree.py: ordering, TTL, invalidation, pagination, single
flight on a cold load, and that a failed load is not cached."""

import threading
import time
from unittest.mock import patch

import pytest

from services import course_tree
from services.course_tree import CourseTree, get_course_tree, invalidate_course_tree
from tests.course_tree_fixture import FakeSupabase, TABLES


def test_build_orders_and_maps_the_tree():
    tree = CourseTree.build(TABLES['courses'], TABLES['modules'], TABLES['lessons'])
    assert [c['id'] for c in tree.courses] == ['c-1', 'c-2', 'c-3']
    assert [m['id'] for m in tree.modules_for_course('c-1')] == ['m-1a', 'm-1b']
    assert [lesson['id'] for lesson in tree.lessons_for_course('c-1')] == ['l-1a1', 'l-1a2', 'l-1b1']
    assert tree.modules_for_course('c-3') == []
    assert tree.lesson_course['l-2a2'] == 'c-2'
    assert 'l-orphan' not in tree.lesson_course


def test_cached_until_ttl_then_reloaded():
    fake = FakeSupabase()
    first = get_course_tree(fake)
    assert get_course_tree(fake) is first
    assert fake.count() == 3

    with patch.object(course_tree.time, 'monotonic', return_value=time.monotonic() + 301):
        assert get_course_tree(fake) is not first
    assert fake.count() == 6


def test_invalidate_forces_a_reload():
    fake = FakeSupabase()
    first = get_course_tree(fake)
    invalidate_course_tree()
    assert get_course_tree(fake) is not first


def test_failed_load_is_not_cached():
    with pytest.raises(RuntimeError):
        get_course_tree(FakeSupabase(fail_tables={'lessons'}))
    assert [c['id'] for c in get_course_tree(FakeSupabase()).courses] == ['c-1', 'c-2', 'c-3']


def test_pages_past_postgrest_max_rows(monkeypatch):
    monkeypatch.setattr(course_tree, 'PAGE_SIZE', 2)
    fake = FakeSupabase()
    tree = get_course_tree(fake)
    assert len(tree.lessons_by_module['m-1a']) == 2
    assert sum(len(v) for v in tree.lessons_by_module.values()) == len(TABLES['lessons'])
    # lessons: 6 rows / page 2 → 4 pages (last one empty); courses 2, modules 2.
    assert fake.calls.count(('table', 'lessons')) == 4


def test_concurrent_cold_callers_share_one_load():
    fake = FakeSupabase()
    gate = threading.Event()
    real_load = course_tree.load_course_tree

    def slow_load(client):
        gate.wait(1)
        return real_load(client)

    results = []
    with patch.object(course_tree, 'load_course_tree', side_effect=slow_load) as load:
        threads = [threading.Thread(target=lambda: results.append(get_course_tree(fake))) for _ in range(5)]
        for t in threads:
            t.start()
        gate.set()
        for t in threads:
            t.join()
    assert load.call_count == 1
    assert all(r is results[0] for r in results)
