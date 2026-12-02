"""02.12 (tester, twice): «объясни на казахском что такое шах», then «сколько стоит конь в пешках» — answered in
Kazakh. A language asked for one explanation is for that explanation; a language asked for the conversation holds."""
import pytest

from src.prompt_builder import _one_off_request, conversation_language


@pytest.mark.parametrize("message", [
    "объясни на казахском что такое шах",
    "Объясни на казахском что такое мат",
    "расскажи по-английски про сицилианскую защиту",
    "explain in Russian what a fork is",
    "Шах деген не, қазақша түсіндірші",
])
def test_a_request_with_its_task_is_for_one_answer(message):
    assert _one_off_request(message)


@pytest.mark.parametrize("message", [
    "Отвечай на казахском",
    "отвечай на казахском: что такое шах?",
    "давай на казахском разберём эту партию",
    "говори со мной по-английски, что такое вилка",
    "по-русски",
    "а можешь по-английски?",
    "теперь объясни на казахском что такое шах",
    "switch to English and tell me about the Sicilian",
    "from now on explain everything in Kazakh please",
    "қазақша сөйле",
])
def test_a_request_for_the_conversation_holds(message):
    assert not _one_off_request(message)


def test_the_next_question_in_russian_is_answered_in_russian():
    # newest first
    assert conversation_language(["объясни на казахском что такое шах"], "ru") == ("kk", "asked")
    assert conversation_language(["сколько стоит конь в пешках", "объясни на казахском что такое шах"], "ru") \
        == ("ru", "message")


def test_until_the_student_writes_in_a_language_the_answers_stay():
    assert conversation_language(["hikaru", "объясни на казахском что такое шах"], "ru") == ("kk", "asked")
    assert conversation_language(["e4", "объясни на казахском что такое шах"], "ru")[0] == "kk"


def test_a_standing_request_still_holds():
    assert conversation_language(["Что такое связка? Коротко.", "Отвечай на казахском"], "ru") == ("kk", "asked")
    assert conversation_language(["hikaru", "Что такое связка?", "Отвечай на казахском"], "ru") == ("kk", "asked")


def test_a_later_request_still_wins():
    assert conversation_language(["а теперь по-английски", "сколько стоит конь", "объясни на казахском что такое шах"],
                                 "ru") == ("en", "asked")
