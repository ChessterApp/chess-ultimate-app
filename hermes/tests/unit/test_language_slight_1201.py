"""A word or two in Latin letters is not a switch to English (01.12).

A tester's phone, 01.12, the conversation in Russian: a Chess.com link, the coach asks «Напиши, пожалуйста, имя
пользователя Chess.com одного из игроков», the student types «hikaru» — and the answer comes in English: «I'll check
what we can look at about Hikaru. Hikaru–Gravity_Chess is on the board. Would you like me to review the key moments?».
The language of the answer was that of the newest message with a script of its own, and a nickname has Latin letters."""

import pytest

from src.prompt_builder import _slight_latin, conversation_language

RU = "Разбери эту партию https://www.chess.com/game/live/97872578329"


@pytest.mark.unit
@pytest.mark.parametrize("newest", ["hikaru", "Hikaru", "magnus carlsen", "Gravity_Chess", "ok", "thanks", "lichess", "Sicilian"])
def test_a_name_or_a_word_does_not_turn_a_russian_conversation_english(newest):
    assert conversation_language([newest, RU, "Привет"], "ru") == ("ru", "message")


@pytest.mark.unit
def test_nor_a_kazakh_one():
    assert conversation_language(["hikaru", "Мына партияны талдап берші"], "ru")[0] == "kk"


@pytest.mark.unit
def test_a_move_after_the_name_still_reads_the_conversation():
    """«hikaru», then «e4»: neither has a language — the Russian before them decides."""
    assert conversation_language(["e4", "hikaru", RU], "ru") == ("ru", "message")


@pytest.mark.unit
@pytest.mark.parametrize("newest", ["What should I play here?", "please review this game", "why is it bad"])
def test_a_sentence_in_english_is_a_switch(newest):
    assert conversation_language([newest, RU], "ru") == ("en", "message")


@pytest.mark.unit
def test_with_nothing_said_before_the_word_is_english():
    assert conversation_language(["hello"], "ru") == ("en", "message")
    assert conversation_language(["hikaru", "https://www.chess.com/game/live/97872578329"], "ru") == ("en", "message")


@pytest.mark.unit
def test_an_english_conversation_stays_english():
    assert conversation_language(["hikaru", "Review this game for me please"], "ru") == ("en", "message")


@pytest.mark.unit
def test_a_request_for_a_language_still_wins():
    assert conversation_language(["in English", RU], "ru") == ("en", "asked")
    assert conversation_language(["hikaru", "Отвечай на казахском", RU], "ru") == ("kk", "asked")


@pytest.mark.unit
@pytest.mark.parametrize("text, slight", [
    ("hikaru", True), ("Magnus Carlsen", True), ("ok", True), ("e4", False), ("Nf3 e5", False),
    ("конь hikaru", False), ("what is a pin", False), ("", False), ("https://lichess.org/abcd1234", False),
])
def test_what_counts_as_a_word_or_two(text, slight):
    assert _slight_latin(text) is slight
