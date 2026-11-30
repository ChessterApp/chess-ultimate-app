"""A lesson's task solved at the coach is solved in the lesson, and one solved in the lesson is not handed out by the
coach (catalogue docs/tester-reports/scenarios.json: R11-4 — «решил у тренера первое задание урока "Слон" … в
Обучении прогресс 0/12. Ребёнок решит задачу с тренером, а потом в уроке её придётся решать заново»)."""

import pytest

from tests.support.screen import GIVE_UP, NEXT

OPEN_BISHOP = ("get_lesson", {"lesson": "Слон", "show": True})


@pytest.mark.unit
@pytest.mark.parametrize("echo", [True, False])
def test_a_lessons_task_solved_at_the_coach_is_solved_in_the_lesson(screen, progress, lessons, echo):
    progress["l-rook"] = {"status": "completed"}
    s = screen(echo=echo)
    s.tools = [OPEN_BISHOP]
    s.ask("открой мне следующий урок")
    assert lessons.numbers(s.user, "l-bishop") == set()         # up, not solved: nothing is written
    s.solve()
    assert lessons.numbers(s.user, "l-bishop") == {1}           # R11-4: the lesson page shows 1/12 now
    s.next()
    s.solve()
    assert lessons.numbers(s.user, "l-bishop") == {1, 2}
    # the very row the lesson page writes — the student, the task, when; nothing about the lesson as a whole
    assert [sorted(w) for w in lessons.writes] == [["attempts", "completed_at", "puzzle_id", "updated_at", "user_id"]] * 2
    assert "l-bishop" not in progress                           # the lesson is not marked complete from here


@pytest.mark.unit
def test_the_press_that_beats_the_boards_save_is_credited_too(screen, progress, lessons):
    progress["l-rook"] = {"status": "completed"}
    s = screen()
    s.ask(NEXT)
    s.solve(lag=True)                                           # solved on the screen, the last position not saved yet
    s.next()                                                    # the question carries it
    assert lessons.numbers(s.user, "l-bishop") == {1}


@pytest.mark.unit
def test_a_solution_shown_is_not_a_task_solved(screen, progress, lessons):
    progress["l-rook"] = {"status": "completed"}
    s = screen()
    s.ask(NEXT)
    s.ask(GIVE_UP)                                              # «Сдаюсь, покажи решение»
    s.solve()                                                   # …and they play what was shown
    assert lessons.numbers(s.user, "l-bishop") == set()


@pytest.mark.unit
def test_a_task_solved_once_is_written_once(screen, progress, lessons):
    progress["l-rook"] = {"status": "completed"}
    s = screen()
    s.ask(NEXT)
    s.solve()
    s.sync()
    s.ask("почему это мат?")
    assert len(lessons.writes) == 1


@pytest.mark.unit
def test_tasks_solved_on_the_lesson_page_are_not_handed_out_by_the_coach(screen, progress, lessons):
    """The other way: three tasks of «Слон» done on the lesson page — the coach goes on with the fourth."""
    progress["l-rook"] = {"status": "completed"}
    s = screen()
    lessons.solve_on_the_page(s.user, "l-bishop", 1, 2, 3)
    assert s.ask(NEXT).puzzles == ["site:l-bishop:4"]
    other = screen("another-student")                           # theirs alone: another student starts at the first
    assert other.ask(NEXT).puzzles == ["site:l-bishop:1"]


@pytest.mark.unit
def test_a_lesson_opened_at_the_coach_starts_at_its_first_unsolved_task(screen, progress, lessons):
    progress["l-rook"] = {"status": "completed"}
    s = screen()
    lessons.solve_on_the_page(s.user, "l-bishop", 1, 2)
    s.tools = [OPEN_BISHOP]
    assert s.ask("открой урок «Слон»").puzzles == ["site:l-bishop:3"]
    s.solve()
    assert s.next().puzzles == ["site:l-bishop:4"]
    assert lessons.numbers(s.user, "l-bishop") == {1, 2, 3}


@pytest.mark.unit
def test_a_puzzle_that_is_no_lessons_task_writes_nothing(screen, lessons):
    from tests.support.screen import WARMUP

    s = screen()
    s.ask(WARMUP)
    s.solve()
    assert lessons.writes == []
