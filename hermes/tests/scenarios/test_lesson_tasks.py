"""A lesson's tasks at the coach: whichever door puts a task up, it is the same task for every other door
(catalogue docs/tester-reports/scenarios.json: R11-3; the seam of R4-6, R5-12, R8-7)."""

import pytest

from tests.support.screen import ANOTHER, NEXT, SAYS, WARMUP
from tests.support.stand import LESSONS

BISHOP = [task["fen"] for task in LESSONS["l-bishop"]["tasks"]]
OPEN_BISHOP = ("get_lesson", {"lesson": "Слон", "show": True})


@pytest.mark.unit
@pytest.mark.parametrize("echo", [True, False])
def test_a_lesson_opened_with_its_first_task_goes_on_with_its_second(screen, progress, echo):
    """R11-3: «тренер открыл урок "Слон" и поставил первое задание. Решил, нажал "Дальше". Тренер ответил: "Задача
    уже на доске… Это первое задание из набора", и на доске опять та же позиция»."""
    progress["l-rook"] = {"status": "completed"}                # «Слон» is the student's next lesson
    s = screen(echo=echo)
    s.tools = [OPEN_BISHOP]
    opened = s.ask("открой мне следующий урок")
    assert opened.puzzles == ["site:l-bishop:1"] and s.puzzle["fen"] == BISHOP[0]
    s.solve()
    second = s.next()
    assert second.puzzles == ["site:l-bishop:2"] and s.puzzle["fen"] == BISHOP[1]
    assert not s.puzzle["solved"]                               # a new task on the panel, not the solved one again


@pytest.mark.unit
def test_all_twelve_in_order_none_twice_then_the_programme_goes_on(screen, progress):
    progress["l-rook"] = {"status": "completed"}
    s = screen()
    s.tools = [OPEN_BISHOP]
    s.ask("открой урок «Слон»")
    seen = [s.puzzle["fen"]]
    for n in range(2, 13):
        s.solve()
        assert s.next().puzzles == [f"site:l-bishop:{n}"]
        seen.append(s.puzzle["fen"])
    assert seen == BISHOP
    s.solve()
    after = s.next()                                            # the lesson's tasks are done: no task of it again
    assert not set(after.puzzles) & {f"site:l-bishop:{n}" for n in range(1, 13)}
    assert s.puzzle is None or s.puzzle["fen"] not in BISHOP


@pytest.mark.unit
def test_a_lesson_that_is_not_the_programmes_next_is_still_the_one_dalshe_goes_on_with(screen):
    """The student asked for «Слон» while their programme is at «Ладья»: «Дальше» stays in the lesson they opened."""
    s = screen()
    s.tools = [OPEN_BISHOP]
    s.ask("открой урок «Слон»")
    s.solve()
    assert s.next().puzzles == ["site:l-bishop:2"]
    s.solve()
    assert s.ask("дальше").puzzles == ["site:l-bishop:3"]       # typed, not pressed: the same


@pytest.mark.unit
def test_a_task_the_coach_put_up_itself_is_not_given_again(screen, progress):
    """Another door, the same record: the model sets the lesson's first task with its own board_control (no id) —
    the request for the next one does not bring that position back."""
    progress["l-rook"] = {"status": "completed"}
    s = screen()
    s.tools = [("board_control", {"action_type": "set_puzzle", "fen": BISHOP[0], "solution": ["Be5#"]})]
    s.ask("дай первое задание урока про слона")
    assert s.puzzle["fen"] == BISHOP[0]
    s.solve()
    assert s.next().puzzles == ["site:l-bishop:2"]


@pytest.mark.unit
def test_the_chip_and_the_typed_request_never_repeat_a_task_either(screen, progress):
    progress["l-rook"] = {"status": "completed"}
    s = screen()
    first = s.ask(NEXT).puzzles                                 # the programme's next task, asked in words
    assert first == ["site:l-bishop:1"]
    s.solve()
    second = s.ask(ANOTHER).puzzles                             # the chip «Ещё задачу»
    s.solve()
    third = s.ask("Дай ещё задачу").puzzles
    assert [first, second, third] == [["site:l-bishop:1"], ["site:l-bishop:2"], ["site:l-bishop:3"]]


@pytest.mark.unit
def test_a_lesson_opened_in_the_middle_of_a_warm_up_does_not_take_its_dalshe(screen):
    """A warm-up is on, the student asks for a lesson: the break is said, and «дальше» is still the warm-up's — the
    lesson's tasks are not lined up over it."""
    s = screen()
    s.ask(WARMUP)
    first = s.puzzle["fen"]
    s.tools = [OPEN_BISHOP]
    opened = s.ask("открой урок «Слон»")
    assert opened.lines[-1] == "Разминка приостановлена на задаче 1 из 5 — напиши «дальше», чтобы вернуться к ней."
    back = s.ask("дальше")
    assert back.lines[0] == "Задача 1 из 5." and s.puzzle["fen"] == first


@pytest.mark.unit
def test_the_same_task_asked_for_again_starts_over_on_the_screen(screen, progress):
    """«Дай мне задачу … ещё раз» (the puzzle card's «Решить»): that very task goes up again and the panel is at its
    start — R11-3's second half, «внизу так и висит "Задача решена", хотя на доске задача снова не решена»."""
    progress["l-rook"] = {"status": "completed"}
    s = screen()
    s.ask(NEXT)
    s.solve()
    s.next()                                                    # the second task is up
    again = s.ask(SAYS["cardPuzzleSolvePrompt"].format(id="site:l-bishop:1"))
    assert again.puzzles == ["site:l-bishop:1"]                 # that very task — it was a new one (found 29.11)
    assert s.puzzle == {"fen": BISHOP[0], "solution": ["Be5#"], "at": 0, "solved": False, "place": None}
    assert s.server_board().kind == "puzzle"
    s.solve()
    assert s.next().puzzles == ["site:l-bishop:3"]              # and the lesson goes on where it was
