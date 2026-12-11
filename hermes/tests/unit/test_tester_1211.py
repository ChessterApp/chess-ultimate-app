"""Tester 11.12: the session of a game review is named by its opening in the student's language.

«Разбор партии: Sicilian Defense: Delayed Alapin Variation, with d6 (B50)» stood in the coach's list of a Russian
student: the game review's page sends the book's English name of the opening whatever the language, and the label
put it after its Russian words. The opening is now told as the language has it — the family's name from the table,
the line the table does not name left out — and a family the language has no name for stays as the book writes it."""

import pytest

from src.opening_knowledge import RU_NAMED, shown_name
from src.openings_book import KK_FAMILY, RU_FAMILY, family_name, family_of, get_book
from src.session_label import label, page_request_label
from src.sessions import Session

RECAP = """<game_recap>
<locale>Write the entire recap in {language}.</locale>

<opening>{opening}</opening>

<estimated_rating>White 1200, Black 1350</estimated_rating>

<instructions>
You are a chess coach recapping this whole game for the player.
</instructions>
</game_recap>"""


def _recap(opening, language="Russian (ru)"):
    return RECAP.format(opening=opening, language=language)


@pytest.mark.unit
@pytest.mark.parametrize("opening, language, name", [
    # the tester's two sessions
    ("Sicilian Defense: Delayed Alapin Variation, with d6 (B50)", "Russian (ru)",
     "Разбор партии: Сицилианская защита (B50)"),
    ("English Opening: Anglo-Indian Defense, King's Knight Variation (A15)", "Russian (ru)",
     "Разбор партии: Английское начало (A15)"),
    # the site writes Kazakh as «kz»
    ("Sicilian Defense: Delayed Alapin Variation, with d6 (B50)", "Kazakh (kz)",
     "Партияны талдау: Сицилиялық қорғаныс (B50)"),
    ("Petrov's Defense: Classical Attack (C42)", "Kazakh (kk)", "Партияны талдау: Орыс партиясы (C42)"),
    # English is the book's own language
    ("Sicilian Defense: Delayed Alapin Variation, with d6 (B50)", "English (en)",
     "Game review: Sicilian Defense: Delayed Alapin Variation, with d6 (B50)"),
    # a line with a Russian name of its own
    ("Italian Game: Two Knights Defense (C55)", "Russian (ru)", "Разбор партии: Защита двух коней (C55)"),
    # a family named since 11.12
    ("Polish Opening: Outflank Variation (A00)", "Russian (ru)", "Разбор партии: Дебют Сокольского (A00)"),
    ("Nimzowitsch Defense: Kennedy Variation (B00)", "Russian (ru)", "Разбор партии: Дебют Нимцовича (B00)"),
    # a family the language has no name for: the book's name, whole
    ("Pterodactyl Defense: Eastern, Benoni (A42)", "Russian (ru)",
     "Разбор партии: Pterodactyl Defense: Eastern, Benoni (A42)"),
    ("Polish Opening: Outflank Variation (A00)", "Kazakh (kz)",
     "Партияны талдау: Polish Opening: Outflank Variation (A00)"),
    # no code, no opening
    ("Sicilian Defense: Najdorf Variation", "Russian (ru)", "Разбор партии: Сицилианская защита"),
    ("Unknown", "Russian (ru)", "Разбор партии"),
])
def test_the_reviews_session_is_named_in_the_students_language(opening, language, name):
    text = _recap(opening, language)
    assert page_request_label(text) == name
    session = Session(id="s", user_id="u")
    session.add_message("user", text)
    session.add_message("assistant", "Разбор.")
    assert label(session) == name


@pytest.mark.unit
def test_a_name_is_shown_whole_or_not_in_two_languages():
    assert shown_name("Sicilian Defense", "ru") == "Сицилианская защита"
    assert shown_name("Sicilian Defense: Najdorf Variation", "ru") == "Сицилианская защита"
    assert shown_name("Sicilian Defense: Najdorf Variation", "en") == "Sicilian Defense: Najdorf Variation"
    assert shown_name("Sicilian Defense: Najdorf Variation", None) == "Sicilian Defense: Najdorf Variation"
    assert shown_name("Kádas Opening: Beginner's Trap", "ru") == "Kádas Opening: Beginner's Trap"
    assert shown_name("", "ru") == "" and shown_name(None, "kk") == ""
    assert family_name("Ruy Lopez: Berlin Defense", "kz") == "испан партиясы"
    assert family_name("Ruy Lopez: Berlin Defense", "en") == ""
    assert shown_name("Vienna Gambit, with Max Lange Defense: Hamppe-Allgaier Gambit", "ru") == "Венский гамбит"
    assert shown_name("London System, with Be2", "kk") == "Лондон жүйесі"


@pytest.mark.unit
def test_every_name_of_the_tables_is_a_name_of_the_book():
    """A key the book does not write names nothing — the page's own table has three such («Petrov Defense»)."""
    book = get_book()
    if not str(book.source).endswith("openings"):
        pytest.skip("the ECO book's files are not in this checkout")
    families = {family_of(entry[1]) for entry in book.entries}
    names = {entry[1] for entry in book.entries}
    older = {"Russian Game", "Budapest Defense"}  # in the table before 11.12 under names this book does not use
    assert not {name for name in RU_FAMILY if name not in families} - older
    assert not {name for name in KK_FAMILY if name not in families} - older
    assert not [name for name in RU_NAMED if name not in names and name.split(":")[0].strip() not in families
                and name not in ("Scholar's Mate", "Légal Trap", "Blackburne Shilling Trap")]


@pytest.mark.unit
def test_the_tables_cover_the_games_children_play():
    """The Russian table names the families of nine book lines in ten."""
    book = get_book()
    if not str(book.source).endswith("openings"):
        pytest.skip("the ECO book's files are not in this checkout")
    named = sum(1 for entry in book.entries if family_name(entry[1], "ru"))
    assert named / len(book.entries) > 0.9
