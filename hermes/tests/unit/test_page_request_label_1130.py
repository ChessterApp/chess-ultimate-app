"""A session the game review began is named, not shown as its raw request (30.11).

The owner's list of sessions, 30.11: «<game_recap> <locale>Write the entire recap in Russian (ru).</locale> <openi» and
«<review_move_explain> <locale>Write the entire explanation in Russian (ru).</locale>» — the game review's own requests
(frontend/src/hooks/useReviewCoach.ts) go to the analysis endpoint, whose sessions stand in the coach's list."""

import pytest

from src.session_label import label, page_request_label
from src.sessions import Session

RECAP = """<game_recap>
<locale>Write the entire recap in Russian (ru).</locale>

<opening>Sicilian Defense (B20)</opening>

<estimated_rating>White 1200, Black 1350</estimated_rating>

<instructions>
You are a chess coach recapping this whole game for the player.
</instructions>
</game_recap>"""
MOVE = """<review_move_explain>
<locale>Write the entire explanation in English (en).</locale>

<position>
FEN: rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1
Mover (just played this move): White
Move: 12. Nf3 (g1f3)
Phase: opening
</position>
</review_move_explain>"""


def _session(*said):
    s = Session(id="s", user_id="u")
    for i, text in enumerate(said):
        s.add_message("user", text)
        s.add_message("assistant", f"Ответ {i + 1}.")
    return s


@pytest.mark.unit
@pytest.mark.parametrize("text, name", [
    (RECAP, "Разбор партии: Сицилианская защита (B20)"),  # the opening in the label's language since 11.12
    (RECAP.replace("Sicilian Defense (B20)", "Unknown"), "Разбор партии"),
    (RECAP.replace("Russian (ru)", "Kazakh (kk)"), "Партияны талдау: Сицилиялық қорғаныс (B20)"),
    (MOVE, "Move review 12. Nf3"),
    (MOVE.replace("English (en)", "Russian (ru)").replace("12. Nf3", "12... Nf6"), "Разбор хода 12... Nf6"),
    ("<position_help>\nFEN: 8/8/8/8/8/8/8/K6k w - - 0 1\n</position_help>", "Разбор"),
])
def test_a_pages_request_is_named(text, name):
    assert page_request_label(text) == name
    assert label(_session(text)) == name


@pytest.mark.unit
@pytest.mark.parametrize("text", [
    "Почему это зевок?", "<3 люблю шахматы", "1.e4 e5 2.Nf3 Nc6 3.Bb5 a6", "<b>жирный</b> текст и вопрос",
    "Разбери партию <game_recap> это что такое?", "",
])
def test_the_students_own_words_are_not_a_request(text):
    assert page_request_label(text) == ""


@pytest.mark.unit
def test_the_students_words_after_it_name_the_session():
    assert label(_session(RECAP, "А почему я проиграл в эндшпиле?")) == "А почему я проиграл в эндшпиле?"
    assert label(_session(RECAP, MOVE)) == "Разбор партии: Сицилианская защита (B20)"
