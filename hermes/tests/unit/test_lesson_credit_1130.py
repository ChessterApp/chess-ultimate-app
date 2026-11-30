"""src/lesson_credit.py on its own (30.11): what is written, what is read, and that nothing breaks when the table
cannot be reached or the credit is switched off. The journeys are tests/scenarios/test_lesson_credit.py."""

import httpx
import pytest

from src import config, lesson_credit


class _Table:
    def __init__(self, fail=False):
        self.posts, self.fail = [], fail

    def get(self, url, params=None, headers=None, timeout=None):
        if self.fail:
            raise httpx.ConnectError("down")
        rows = ([{"id": "row-b", "order_index": 20}, {"id": "row-a", "order_index": 10}] if url.endswith("/lesson_puzzles")
                else [{"puzzle_id": "row-b"}])
        return httpx.Response(200, json=rows, request=httpx.Request("GET", url))

    def post(self, url, params=None, json=None, headers=None, timeout=None):
        if self.fail:
            raise httpx.ConnectError("down")
        self.posts.append((params, json, headers))
        return httpx.Response(201, request=httpx.Request("POST", url))


@pytest.fixture
def table(monkeypatch):
    t = _Table()
    monkeypatch.setenv("SUPABASE_URL", "http://db.test")
    monkeypatch.setenv("SUPABASE_SERVICE_KEY", "k")
    monkeypatch.setattr(lesson_credit, "_sb", lambda: t)
    monkeypatch.setattr(lesson_credit, "_done_cache", {})
    return t


@pytest.mark.unit
def test_the_coachs_id_of_a_lessons_task():
    assert lesson_credit.task_of("site:9f1c-22:3") == ("9f1c-22", 3)
    for other in ("00sHx", "site:l1", "site:l1:x", None, ""):
        assert lesson_credit.task_of(other) is None


@pytest.mark.unit
def test_the_row_written_is_the_lesson_pages(table):
    """The coach numbers a lesson's tasks 1, 2, 3 in their order; the row is found by that order, whatever the
    lesson's own order_index values are."""
    assert lesson_credit.solved("user_1", "lesson-x", 2)
    params, row, headers = table.posts[0]
    assert params == {"on_conflict": "user_id,puzzle_id"} and "merge-duplicates" in headers["Prefer"]
    assert row["user_id"] == "user_1" and row["puzzle_id"] == "row-b" and row["attempts"] == 1
    assert row["completed_at"] and row["completed_at"] == row["updated_at"]
    assert not lesson_credit.solved("user_1", "lesson-x", 3)     # the lesson has two tasks
    assert not lesson_credit.solved(None, "lesson-x", 1)


@pytest.mark.unit
def test_the_tasks_done_are_read_by_their_numbers(table):
    assert lesson_credit.done("user_1", "lesson-x") == {2}
    assert lesson_credit.done(None, "lesson-x") == set()


@pytest.mark.unit
def test_switched_off_or_unreachable_nothing_is_written_and_nothing_is_hidden(table, monkeypatch):
    table.fail = True
    assert not lesson_credit.solved("user_1", "lesson-x", 1) and lesson_credit.done("user_1", "lesson-x") == set()
    table.fail = False
    monkeypatch.setattr(config, "COACH_LESSON_CREDIT", False)
    assert not lesson_credit.solved("user_1", "lesson-x", 1) and lesson_credit.done("user_1", "lesson-x") == set()
    assert not lesson_credit.solved_in_background("user_1", "site:lesson-x:1") and table.posts == []


@pytest.mark.unit
def test_without_supabase_it_is_off(monkeypatch):
    monkeypatch.delenv("SUPABASE_URL", raising=False)
    assert not lesson_credit.enabled()
