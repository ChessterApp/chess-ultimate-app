"""The place of a warm-up's puzzle is said once (29.11): the server writes «Задача 1 из 5.» at the head of the answer,
and the model's own repetition of it is taken off (src/warmup.PlaceEcho; live runs 28–29.11)."""

import pytest

from src.warmup import PlaceEcho

PLACE = {"n": 1, "of": 5}


def _stream(pieces, place=PLACE):
    echo = PlaceEcho(place)
    return "".join(echo.feed(p) for p in pieces) + echo.flush()


@pytest.mark.unit
@pytest.mark.parametrize("said, kept", [
    ("1 из 5. Это разминка: пять разных задач.", "Это разминка: пять разных задач."),
    ("Задача 1 из 5. Ход белых.", "Ход белых."),
    ("Разминка: 1 из 5 Ход белых, и тема здесь — вилка.", "Ход белых, и тема здесь — вилка."),
    ("**Задача 1 из 5.** Ход белых.", "Ход белых."),
    ("Puzzle 1 of 5. White to move.", "White to move."),
    ("1/5 — ход белых.", "ход белых."),
    ("1-есеп, барлығы 5. Ақтың жүрісі.", "Ақтың жүрісі."),
])
def test_the_place_said_again_is_taken_off(said, kept):
    assert PlaceEcho(PLACE).strip(said) == kept
    assert _stream([said]) == kept                               # in one piece
    assert _stream(list(said)) == kept                           # letter by letter, as a stream brings it


@pytest.mark.unit
@pytest.mark.parametrize("said", [
    "Ход белых. Посмотри на последнюю горизонталь.",
    "2 из 5 фигур чёрных стоят без защиты.",                     # another number: a sentence of the answer
    "1 из 50 таких позиций выигрывается.",
    "Одна из пяти задач уже позади.",
])
def test_an_answer_that_does_not_begin_with_the_place_is_left_as_it_is(said):
    assert PlaceEcho(PLACE).strip(said) == said
    assert _stream(list(said)) == said


@pytest.mark.unit
def test_a_short_answer_comes_out_whole_at_its_end():
    assert _stream(["Ход ", "белых."]) == "Ход белых."
    assert _stream(["1 из 5."]) == ""


@pytest.mark.unit
def test_only_the_head_of_the_answer_is_read():
    said = "Ход белых. Это задача 1 из 5, не торопись."
    assert _stream(list(said)) == said
