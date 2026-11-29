"""The warm-up and everything a student does in the middle of one — the seam the tester came back to in five reports
(catalogue docs/tester-reports/scenarios.json: R1-6, R2-7, R3-2, R5-11, R8-8, R9-4, R10-2, R11-2).

Each scenario is the tester's own run, played by the screen (tests/support/screen.py) against the real server."""

import pytest

from tests.support.screen import NEXT, WARMUP

GAME = "1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7"
PAUSED_AT_1 = "Разминка приостановлена на задаче 1 из 5 — напиши «дальше», чтобы вернуться к ней."
EXAMPLE = "4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2"


@pytest.mark.unit
@pytest.mark.parametrize("echo", [True, False])
def test_five_puzzles_each_with_its_place_then_the_ending_and_no_sixth(screen, echo):
    """R1-6 «нет номера задачи», R2-7 / R3-2 «после пятой пришла шестая, итога нет»."""
    s = screen(echo=echo)
    assert s.ask(WARMUP).lines[0] == "Задача 1 из 5."
    assert s.puzzle["place"] == {"n": 1, "of": 5}
    seen = [s.puzzle["fen"]]
    for n in range(2, 6):
        s.solve()
        assert s.next().lines[0] == f"Задача {n} из 5."
        seen.append(s.puzzle["fen"])
    assert len(set(seen)) == 5                                  # five different puzzles
    s.solve()
    over = s.next()
    assert over.lines[0] == "Разминка окончена: решено 5 из 5."
    assert s.puzzle is None and not over.puzzles                # the panel is gone: no «Дальше» to bring a sixth
    after = s.ask(NEXT)                                         # asked for in words: the programme's task, no warm-up
    assert after.puzzles == ["site:l-rook:1"] and "Разминка" not in after.text


@pytest.mark.unit
@pytest.mark.parametrize("echo", [True, False])
def test_the_press_that_beats_the_boards_save_still_counts_the_puzzle_solved(screen, echo):
    """«Дальше» within the 700 ms before the last position is saved: the question's own position says it."""
    s = screen(echo=echo)
    s.ask(WARMUP)
    for _ in range(4):
        s.solve(lag=True)
        s.next()
    s.solve(lag=True)
    assert s.next().lines[0] == "Разминка окончена: решено 5 из 5."


@pytest.mark.unit
def test_a_puzzle_skipped_leaves_the_count_unsaid(screen):
    """«Дальше» written over a puzzle still up is the student's to skip it; the ending then gives no number."""
    s = screen()
    s.ask(WARMUP)
    assert s.ask("дальше").lines[0] == "Задача 2 из 5."          # the first, unsolved, is skipped
    for n in range(3, 6):
        s.solve()
        assert s.next().lines[0] == f"Задача {n} из 5."
    s.solve()
    assert s.next().lines[0] == "Разминка из 5 задач окончена."


@pytest.mark.unit
def test_the_panel_closed_a_question_asked_and_dalshe_is_the_same_puzzle(screen):
    """R11-2: «вышел из задачи 1, задал вопрос про рентген, написал "дальше" — открылась задача 2, а первая так и
    осталась нерешённой». The screen says the panel is closed; the server's puzzle is left, not being solved."""
    s = screen()
    s.ask(WARMUP)
    first = s.puzzle["fen"]
    s.close_puzzle()
    asked = s.ask("что такое рентген в шахматах")
    assert asked.lines[-1] == PAUSED_AT_1                       # how to come back is said with the answer, once
    assert not asked.puzzles
    assert PAUSED_AT_1 not in s.ask("а связка?").text
    back = s.ask("дальше")
    assert back.lines[0] == "Задача 1 из 5." and s.puzzle["fen"] == first
    s.solve()
    assert s.next().lines[0] == "Задача 2 из 5."                # solved now: the next one


@pytest.mark.unit
def test_the_panel_closed_and_dalshe_at_once(screen):
    """…and without a question in between: the first thing the server hears of the closed panel is «дальше»."""
    s = screen()
    s.ask(WARMUP)
    first = s.puzzle["fen"]
    s.close_puzzle()
    assert s.ask("дальше").lines[0] == "Задача 1 из 5." and s.puzzle["fen"] == first


@pytest.mark.unit
def test_a_client_older_than_the_echo_cannot_say_the_panel_is_closed(screen):
    """The same run on a client before 29.11 (an APK not updated yet): its ✕ is its own, the question that follows
    looks exactly like one asked over the puzzle — «дальше» is read as before, the next puzzle. Pinned, not wished."""
    s = screen(echo=False)
    s.ask(WARMUP)
    s.close_puzzle()
    s.ask("что такое рентген в шахматах")
    assert s.ask("дальше").lines[0] == "Задача 2 из 5."


@pytest.mark.unit
@pytest.mark.parametrize("echo", [True, False])
def test_a_game_pasted_in_the_middle_is_said_once_and_dalshe_comes_back(screen, echo):
    """R5-11 «задача пропадает без вопроса», R9-4 «из разминки нельзя вернуться к той же задаче»."""
    s = screen(echo=echo)
    s.ask(WARMUP)
    first = s.puzzle["fen"]
    s.paste(GAME)
    asked = s.ask("Разбери эту партию")
    assert asked.lines[-1] == PAUSED_AT_1 and not asked.text.startswith("Разминка")
    assert "Разминка" not in s.ask("А какой план у белых?").text
    back = s.ask("дальше")
    assert back.lines[0] == "Задача 1 из 5." and s.puzzle["fen"] == first


@pytest.mark.unit
@pytest.mark.parametrize("echo", [True, False])
def test_an_example_put_over_the_puzzle_ends_that_answer_with_the_break(screen, echo):
    """R8-8 «Разминка прервана» said three messages late; R9-4 «дальше» brought the next puzzle. The coach's own
    position over the puzzle (here its board_control) pauses the warm-up in that very answer."""
    s = screen(echo=echo)
    s.ask(WARMUP)
    first = s.puzzle["fen"]
    s.tools = [("board_control", {"action_type": "set_fen", "fen": EXAMPLE})]
    shown = s.ask("покажи взятие на проходе")
    assert s.fen == EXAMPLE and s.puzzle is None
    assert shown.lines[-1] == PAUSED_AT_1
    back = s.ask("дальше")
    assert back.lines[0] == "Задача 1 из 5." and s.puzzle["fen"] == first


@pytest.mark.unit
@pytest.mark.parametrize("echo", [True, False])
def test_a_game_started_in_the_middle_the_break_is_the_games_not_the_reviews(screen, echo):
    """R10-2: «Разминка приостановлена на задаче 2 из 5…» closed the review of the game just played. The break is
    said as the game opens (by the screen: the button's answer has no chat turn); the review has none; after the
    game «дальше» is the puzzle it stopped at."""
    s = screen(echo=echo)
    s.ask(WARMUP)
    s.solve()
    s.next()
    second = s.puzzle["fen"]
    view = s.start_game()
    assert view["warmup_paused"] == {"n": 2, "of": 5}
    assert s.local == ["Разминка приостановлена на задаче 2 из 5 — после партии напиши «дальше», чтобы вернуться к ней."]
    s.play("e2e4")
    s.resign()
    review = s.review_game()
    assert "Разминка" not in review.text
    s.close_game()
    back = s.ask("дальше")
    assert back.lines[0] == "Задача 2 из 5." and s.puzzle["fen"] == second


@pytest.mark.unit
def test_the_page_opened_again_in_the_middle(screen):
    """A reload: the puzzle comes back from the server's board, and the warm-up goes on from it."""
    s = screen()
    s.ask(WARMUP)
    s.solve()
    s.next()
    s.reload()
    assert s.puzzle is not None and not s.puzzle["solved"]
    assert s.puzzle["place"] == {"n": 2, "of": 5}               # R1-6 «нет номера задачи», after a reload too
    s.solve()
    assert s.next().lines[0] == "Задача 3 из 5."


@pytest.mark.unit
@pytest.mark.parametrize("said", ["1 из 5. Это разминка: пять разных задач. Ход белых.",
                                  "Разминка: 1 из 5 Это разминка: пять разных задач. Ход белых."])
def test_the_place_is_said_once_whatever_the_model_repeats(screen, said):
    """Live runs 28–29.11: «Задача 1 из 5. 1 из 5. Это разминка…» — the server's line, then the model's double."""
    s = screen(said=said)
    first = s.ask(WARMUP)
    assert first.lines[0] == "Задача 1 из 5."
    assert first.text.count("1 из 5") == 1
    assert first.lines[1].startswith("Это разминка")
