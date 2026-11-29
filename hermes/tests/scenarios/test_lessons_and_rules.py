"""The programme at the coach: which lesson is next, a lesson that is still closed, a rule shown on a board that
shows it (catalogue docs/tester-reports/scenarios.json: R5-12, R8-7, R9-7)."""

import chess
import pytest

from tests.support.screen import NEXT


@pytest.mark.unit
def test_the_next_lesson_is_the_one_the_programme_is_at(screen, progress):
    """R8-7: «открыл следующий урок — "Троекратное повторение позиции"», the last of the course, with «Слон» next in
    the programme. The tool the coach reads the programme with names the next lesson; the task asked for is its
    first."""
    progress["l-rook"] = {"status": "completed"}
    s = screen()
    s.tools = [("get_learning_path", {})]
    s.ask("открой мне следующий урок")
    path = dict(s.results)["get_learning_path"]
    assert (path.get("continue_with") or {}).get("title") == "Слон"
    assert s.ask(NEXT).puzzles == ["site:l-bishop:1"]


@pytest.mark.unit
def test_a_lesson_still_closed_is_not_put_on_the_board(screen, monkeypatch):
    """R5-12: «тренер урок открыл, хотя курс в Обучении ещё закрыт»."""
    def closed(lesson, user_id, locale=None):
        return {**lesson, "locked": True, "note": "locked"}

    monkeypatch.setattr("src.learn_access.gate_lesson", closed)
    s = screen()
    s.tools = [("get_lesson", {"lesson": "Слон", "show": True})]
    answer = s.ask("да, открой")
    lesson = dict(s.results)["get_lesson"]
    assert lesson.get("locked") and "puzzles" not in lesson
    assert not answer.puzzles and s.puzzle is None
    assert s.server().puzzle_queue == []                        # nothing of it is lined up behind «Дальше» either


@pytest.mark.unit
def test_a_question_about_promotion_is_shown_on_a_board_with_a_pawn_to_promote(screen):
    """R9-7: «на доске стоят ферзи, ладья и короли, ни одной пешки»."""
    s = screen()
    s.tools = [("get_topic", {"topic": "превращение пешки", "show": True})]
    shown = s.ask("может ли пешка превратиться в короля")
    fens = [a["fen"] for a in shown["actions"] if a.get("type") == "set_fen"]
    assert fens
    board = chess.Board(fens[-1])
    sevenths = ([sq for sq in board.pieces(chess.PAWN, chess.WHITE) if chess.square_rank(sq) == 6]
                + [sq for sq in board.pieces(chess.PAWN, chess.BLACK) if chess.square_rank(sq) == 1])
    assert sevenths, fens[-1]
