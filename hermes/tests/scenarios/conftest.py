"""The stand every scenario runs on (tests/support/stand.py) and the screen that plays the student (tests/support/
screen.py). A scenario takes ``screen`` — a factory: ``screen("name")`` is the client of today, ``screen("name",
echo=False)`` any client before 29.11 (a phone's APK is older than the server it talks to)."""

import pytest

from src.middleware.rate_limiter import rate_limiter
from src.server import session_store
from tests.support import stand
from tests.support.screen import Screen


@pytest.fixture(scope="session")
def puzzle_db(tmp_path_factory):
    return stand.build_puzzle_db(tmp_path_factory.mktemp("scenario-puzzles"))


@pytest.fixture(autouse=True)
def progress(monkeypatch, puzzle_db):
    """The stand, and the student's progress in the programme (lesson id → {"status"}) for the scenario to set."""
    session_store._sessions.clear()
    rate_limiter.reset()
    done = stand.install(monkeypatch, puzzle_db)
    yield done
    session_store._sessions.clear()
    rate_limiter.reset()


@pytest.fixture
def lessons(progress):
    """The lesson page's record of solved tasks (tests/support/stand.LessonTable): what the coach reads and writes."""
    return stand.install.lessons


@pytest.fixture
def screen():
    made = []

    def _make(user: str = "student", echo: bool = True, **kwargs) -> Screen:
        made.append(Screen(user, echo=echo, **kwargs))
        return made[-1]

    return _make
