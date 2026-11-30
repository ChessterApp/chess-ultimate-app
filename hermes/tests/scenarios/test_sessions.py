"""What a session is called in the list — the name a child reads (catalogue docs/tester-reports/scenarios.json:
R2-11, R5-9, R8-6, R10-4)."""

import pytest

FEN = "1K1k4/1P6/8/8/8/8/r7/2R5 w - - 0 1"


@pytest.mark.unit
def test_a_session_begun_with_a_position_is_named_in_words(screen):
    """R10-4: «сессия называется "1K1k4/1P6/8/8/8/8/r7/2R5 w - - 0 1"»."""
    s = screen()
    s.ask(FEN)
    assert s.name() == "Позиция: король, ладья и пешка — король и ладья"


@pytest.mark.unit
def test_a_session_begun_with_a_link_is_not_named_by_the_address(screen):
    """R10-4: «со ссылкой так же: "https://www.chess.com/game/live/978…"»."""
    s = screen()
    s.ask("https://www.chess.com/game/live/97872578329")
    assert s.name() == "Партия с Chess.com"


@pytest.mark.unit
def test_a_session_is_named_by_the_students_question_not_by_the_pages_note(screen):
    """R8-6: «сессия называется "Current chess puzzle context: This puzzle focuses on: middlegame…"» — the grounding
    a page sends with the question is not the question."""
    s = screen()
    s.ask("Как решать такие задачи?", context_note="Current chess puzzle context: This puzzle focuses on: "
                                                     "middlegame, advantage, short. White to move.")
    assert s.name() == "Как решать такие задачи?"


@pytest.mark.unit
def test_a_session_with_a_game_is_named_by_the_game_never_by_a_comment(screen):
    """R5-9: «сессию назвало комментарием тренера … пока шла партия, название менялось на каждый новый
    комментарий». The name is the game's own record — its first moves — whatever the coach says about them."""
    s = screen(said="Ход 1.e4 — хороший: пешка заняла центр.")
    s.start_game()
    s.play("e2e4")
    named = s.name()
    assert named.startswith("1.e4") and "хороший" not in named
    s.ask("что мне угрожает?")                                  # a comment of the coach's in between
    assert s.name() == named
    s.play("d2d4")
    assert s.name().startswith(named)                           # the record grows; it is still this game's


@pytest.mark.unit
def test_the_name_stays_the_first_question_when_a_game_is_loaded_later(screen):
    """R2-11 (kept as on the site, 18.11): the session is what the student began it with."""
    s = screen()
    s.ask("Подскажи, на что обратить внимание в этой позиции (без лучшего хода).")
    first = s.name()
    s.paste("1. e4 e5 2. Nf3 Nc6 3. Bb5 a6")
    s.ask("Разбери эту партию")
    assert s.name() == first and first.startswith("Подскажи")
