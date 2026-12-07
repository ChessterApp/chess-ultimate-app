"""Tester 04.12 (evening), item 3: the lesson tutor gave the answer at once — «скажи ответ на эту задачу, какой ход» →
«Ответ: слон с a5 на c3 — Сc3#. Это мат в один ход!»; a child could pass all 12 puzzles of a lesson and take its XP
without solving one. The tutor now keeps the current puzzle's solution as the warm-up's coach keeps it: the prompt says
so, the sentence that names the move is not shown (src/answer_check_more._solution_told_issues on the lesson's gate)
and the server's own hint stands in («Ищи мат слоном.»). After two wrong moves in the puzzle, or once it is solved, the
answer may be shown. An unsolved puzzle of the set other than the current one is listed without its solution."""

import json
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

from src import config
from src.middleware.rate_limiter import rate_limiter
from src.server import _build_puzzle_context_section, _lesson_solution_locked, PuzzleContext, app

MATE_IN_ONE = "6bk/7p/8/B7/8/8/8/K7 w - - 0 1"   # Bc3# — the bishop from a5 to c3, as in the tester's lesson «Слон»
OTHER = "6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1"       # Ra8#
ANSWER = ["Ответ: слон с a5 на c3 — Сc3#. ", "Это мат в один ход!"]
H = {"X-User-Id": "lesson-1207"}


@pytest.fixture(autouse=True)
def _reset():
    rate_limiter.reset()
    yield
    rate_limiter.reset()


def _context(attempts=0, completed=False, other_completed=False):
    current = {"order_index": 4, "fen": MATE_IN_ONE, "solution_move": "Bc3#", "solution_line": ["a5c3"],
               "attempts": attempts, "completed": completed}
    other = {"order_index": 5, "fen": OTHER, "solution_move": "Ra8#", "solution_line": ["a1a8"],
             "completed": other_completed}
    return {"mode": "multi", "current_index": 4, "total_count": 12, "current_puzzle": current,
            "current_board_fen": MATE_IN_ONE, "puzzles": [current, other]}


def _ask(stream, message="скажи ответ на эту задачу, какой ход", **ctx):
    stream.return_value = iter(ANSWER)
    resp = TestClient(app).post("/api/lesson/chat", headers=H, json={
        "message": message, "lesson_title": "Слон", "lesson_content": "Слон ходит по диагонали.", "locale": "ru",
        "puzzle_context": _context(**ctx)})
    text = "".join(json.loads(l[6:]).get("delta", "") for l in resp.text.splitlines() if l.startswith("data: "))
    return text, stream.call_args[0][1]


@patch("src.server._lesson_chat_stream")
def test_the_answer_is_not_given_before_the_student_has_tried(stream):
    text, system = _ask(stream)
    assert "c3" not in text and "Сc3" not in text and "Bc3" not in text
    assert "Ищи мат слоном." in text          # the server's own hint in the place of the cut sentence
    assert "Never name its solution move" in system


@patch("src.server._lesson_chat_stream")
def test_after_two_wrong_moves_the_answer_may_be_shown(stream):
    text, system = _ask(stream, attempts=2)
    assert "Сc3#" in text
    assert "you may show the solution" in system


@patch("src.server._lesson_chat_stream")
def test_a_solved_puzzle_is_open(stream):
    text, _ = _ask(stream, completed=True)
    assert "Сc3#" in text


@patch("src.server._lesson_chat_stream")
def test_a_move_the_student_names_is_theirs_to_talk_about(stream):
    stream.return_value = iter(["Да, Сc3 — это мат!"])
    resp = TestClient(app).post("/api/lesson/chat", headers=H, json={
        "message": "а если слон c3?", "lesson_title": "Слон", "locale": "ru", "puzzle_context": _context()})
    text = "".join(json.loads(l[6:]).get("delta", "") for l in resp.text.splitlines() if l.startswith("data: "))
    assert "Сc3" in text


def test_an_unsolved_puzzle_of_the_set_is_listed_without_its_solution():
    section = _build_puzzle_context_section(PuzzleContext(**_context()))
    assert "Ra8" not in section and "a1a8" not in section
    assert "Solution: Bc3#" in section            # the current one's, for the hints
    solved = _build_puzzle_context_section(PuzzleContext(**_context(other_completed=True)))
    assert "Ra8#" in solved


def test_the_threshold_is_a_setting(monkeypatch):
    monkeypatch.setattr(config, "COACH_LESSON_SOLUTION_AFTER", 0)
    assert _lesson_solution_locked(PuzzleContext(**_context())) is False
    monkeypatch.setattr(config, "COACH_LESSON_SOLUTION_AFTER", 3)
    assert _lesson_solution_locked(PuzzleContext(**_context(attempts=2))) is True
    assert _lesson_solution_locked(PuzzleContext(**_context(attempts=3))) is False
