"""What the scenarios stand on: a puzzle set, the site's programme with its lessons, an engine for the game.

Nothing here is the system under test — it is what production has around the coach's server: the Lichess puzzle
database (twelve mates in two of different themes), Supabase's programme (two lessons of a course, each with its own
tasks, read through the real ``get_lesson``), Stockfish (a stand-in that answers with the first legal move).
"""

from __future__ import annotations

import csv

import chess

# ── the puzzle database ──────────────────────────────────────────────────────────────────────────────────────────
# Twelve mates in two — 1.Rx8+ Rxx8 2.Rxx8# after a knight's move of Black's (the Lichess row's first move is the
# setup) — of different themes around 1200, as the warm-up picks them.
_TAGGED = [
    ("fork01", "fork", 1180), ("pin001", "pin", 1210), ("skew01", "skewer", 1250), ("mate01", "mateIn2", 1190),
    ("hang01", "hangingPiece", 1230), ("sacr01", "sacrifice", 1290), ("defl01", "deflection", 1205),
    ("fork02", "fork", 1215), ("pin002", "pin", 1220), ("mate02", "mateIn2", 1195), ("prom01", "promotion", 1260),
    ("intr01", "intermezzo", 1240),
]
_KNIGHTS = (("h5", "f4"), ("h6", "g4"), ("h5", "g3"))


def _row(i: int, pid: str, theme: str, rating: int) -> dict:
    frm, to = _KNIGHTS[i // 4]
    f = "bcde"[i % 4]
    board = chess.Board(None)
    for square, piece in (("g1", "K"), ("f2", "P"), ("g2", "P"), ("h2", "P"), (f + "1", "R"), (f + "2", "R"),
                          ("g8", "k"), ("f7", "p"), ("g7", "p"), ("h7", "p"), ("a8", "r"), (frm, "n")):
        board.set_piece_at(chess.parse_square(square), chess.Piece.from_symbol(piece))
    board.turn = chess.BLACK
    moves = [f"{frm}{to}", f"{f}2{f}8", f"a8{f}8", f"{f}1{f}8"]
    line = board.copy()
    for uci in moves:
        line.push_uci(uci)
    assert line.is_checkmate()
    return {"PuzzleId": pid, "FEN": board.fen(), "Moves": " ".join(moves), "Rating": str(rating),
            "RatingDeviation": "80", "Popularity": "90", "NbPlays": "5000", "Themes": f"{theme} short",
            "GameUrl": "", "OpeningTags": ""}


PUZZLE_ROWS = [_row(i, *tagged) for i, tagged in enumerate(_TAGGED)]


def build_puzzle_db(folder) -> str:
    """The puzzle database of the stand, built once into *folder*; its path."""
    from scripts.import_puzzles import build

    source = str(folder / "lichess_db_puzzle.csv")
    with open(source, "w", newline="") as fh:
        writer = csv.DictWriter(fh, fieldnames=list(PUZZLE_ROWS[0].keys()))
        writer.writeheader()
        writer.writerows(PUZZLE_ROWS)
    db = str(folder / "puzzles.db")
    assert build(source, db) == len(PUZZLE_ROWS)
    return db


# ── the programme ────────────────────────────────────────────────────────────────────────────────────────────────
# «Основы шахмат»: the lesson «Ладья» (three mates in one by the rook) and the lesson «Слон» (twelve by the bishop —
# the tester's lesson of 28.11: Black's king on h8, White's on g6, a bishop holding g8, the other one mating on the
# long diagonal).

def _bishop_tasks() -> list:
    tasks = []
    for light in ("a2", "b3", "c4"):
        for frm, to in (("h2", "e5"), ("g1", "d4"), ("c1", "b2"), ("e1", "c3")):
            board = chess.Board(None)
            for square, piece in (("h8", "k"), ("g6", "K"), (light, "B"), (frm, "B")):
                board.set_piece_at(chess.parse_square(square), chess.Piece.from_symbol(piece))
            board.turn = chess.WHITE
            after = board.copy()
            after.push_uci(frm + to)
            assert after.is_checkmate(), (light, frm, to)
            tasks.append({"fen": board.fen(), "solution_move": frm + to, "hint_text": "Слон бьёт по длинной диагонали."})
    return tasks


def _rook_tasks() -> list:
    tasks = []
    for f in "abc":
        board = chess.Board(None)
        for square, piece in (("g8", "k"), ("f7", "p"), ("g7", "p"), ("h7", "p"), ("g1", "K"), (f + "1", "R")):
            board.set_piece_at(chess.parse_square(square), chess.Piece.from_symbol(piece))
        board.turn = chess.WHITE
        tasks.append({"fen": board.fen(), "solution_move": f"{f}1{f}8", "hint_text": "Последняя горизонталь."})
    return tasks


LESSONS = {
    "l-rook": {"id": "l-rook", "slug": "rook", "title": "Ладья", "module_id": "m1", "course_id": "c1",
               "lesson_type": "exercise", "order_index": 1, "tasks": _rook_tasks()},
    "l-bishop": {"id": "l-bishop", "slug": "bishop", "title": "Слон", "module_id": "m1", "course_id": "c1",
                 "lesson_type": "exercise", "order_index": 2, "tasks": _bishop_tasks()},
}


def programme() -> dict:
    lessons = [{k: v for k, v in lesson.items() if k != "tasks"} for lesson in LESSONS.values()]
    return {"courses": [{"id": "c1", "slug": "chess-basics", "title": "Основы шахмат", "order_index": 1, "modules": [
        {"id": "m1", "title": "Фигуры", "course_id": "c1", "order_index": 1, "lessons": lessons}]}]}


def lesson_rows(table, select, select_min, url, key, **query) -> list:
    """Supabase's answer for one lesson in full (src/tools/learning_path._query_with_fallback)."""
    wanted = str(query.get("id", "")).replace("eq.", "")
    lesson = LESSONS.get(wanted)
    if table != "lessons" or lesson is None:
        return []
    return [{**{k: v for k, v in lesson.items() if k != "tasks"}, "content": "", "exercise_fen": None,
             "lesson_puzzles": [{"id": f"{wanted}-{n}", "order_index": n, **task}
                                for n, task in enumerate(lesson["tasks"], start=1)]}]


class LessonTable:
    """Supabase's ``lesson_puzzles`` and ``user_puzzle_progress`` for the stand's lessons (src/lesson_credit.py): the
    rows the lesson page reads and writes. ``done`` — {(user, row id)} — is what a scenario sets (a task solved on
    the lesson page) and asserts (a task solved at the coach)."""

    def __init__(self):
        self.done: set = set()
        self.writes: list = []

    @staticmethod
    def row(lesson_id: str, n: int) -> str:
        return f"{lesson_id}-{n}"

    def solve_on_the_page(self, user: str, lesson_id: str, *numbers: int) -> None:
        self.done |= {(user, self.row(lesson_id, n)) for n in numbers}

    def numbers(self, user: str, lesson_id: str) -> set:
        return {n for n in range(1, len(LESSONS[lesson_id]["tasks"]) + 1) if (user, self.row(lesson_id, n)) in self.done}

    # the two requests of src/lesson_credit.py, as PostgREST answers them
    def get(self, url, params=None, headers=None, timeout=None):
        import httpx

        params = params or {}
        if url.endswith("/lesson_puzzles"):
            lesson = str(params.get("lesson_id", "")).replace("eq.", "")
            tasks = LESSONS.get(lesson, {}).get("tasks", [])
            rows = [{"id": self.row(lesson, n), "order_index": n} for n in range(1, len(tasks) + 1)]
        else:
            user = str(params.get("user_id", "")).replace("eq.", "")
            wanted = str(params.get("puzzle_id", "")).removeprefix("in.(").removesuffix(")").split(",")
            rows = [{"puzzle_id": r} for r in wanted if (user, r) in self.done]
        return httpx.Response(200, json=rows, request=httpx.Request("GET", url))

    def post(self, url, params=None, json=None, headers=None, timeout=None):
        import httpx

        self.writes.append(dict(json or {}))
        self.done.add((json["user_id"], json["puzzle_id"]))
        return httpx.Response(201, request=httpx.Request("POST", url))


def install(monkeypatch, puzzle_db: str, progress: dict = None, rating: int = 1200) -> dict:
    """The stand around the server for one scenario. Returns the student's progress (lesson id → {"status"}) — a
    scenario may change it, as the site does when a lesson is completed."""
    from src import config, game_mode, puzzle_db as pdb
    from src.tools import learning_path as lp
    from src.tools import puzzles as pz

    done = dict(progress or {})
    monkeypatch.setattr(pdb, "PUZZLES_DB_PATH", puzzle_db)
    monkeypatch.setattr(pz, "profile_rating", lambda user_id: rating)
    monkeypatch.setattr(config, "COACH_TWO_STAGE", False)
    monkeypatch.setattr(config, "COACH_PUZZLES_FROM_SITE", True)
    monkeypatch.setattr(lp, "fetch_programme", lambda *a, **k: programme())
    monkeypatch.setattr(lp, "fetch_progress", lambda *a, **k: done)
    monkeypatch.setattr(lp, "_query_with_fallback", lesson_rows)
    monkeypatch.setattr("src.lesson_texts.lesson_text", lambda **k: None)
    monkeypatch.setattr("src.learn_access.gate_lesson", lambda lesson, user_id, locale=None: lesson)

    def _engine_move(fen, elo):
        return next(iter(chess.Board(fen).legal_moves)).uci()

    def _evaluate(fen, pov):
        outcome = chess.Board(fen).outcome()
        if outcome and outcome.winner is not None:
            return (10000 if outcome.winner == pov else -10000), None
        return 0, None

    monkeypatch.setattr(game_mode, "_engine_move", _engine_move)
    monkeypatch.setattr(game_mode, "_evaluate", _evaluate)
    # The lesson page's own record of solved tasks: there, and written at once (production writes off the turn).
    from src import lesson_credit

    table = LessonTable()
    monkeypatch.setattr(lesson_credit, "enabled", lambda: True)
    monkeypatch.setattr(lesson_credit, "_sb", lambda: table)
    monkeypatch.setattr(lesson_credit, "_done_cache", {})
    monkeypatch.setattr(lesson_credit, "solved_in_background",
                        lambda user_id, puzzle_id: bool(lesson_credit.task_of(puzzle_id) and user_id)
                        and lesson_credit.solved(user_id, *lesson_credit.task_of(puzzle_id)))
    install.lessons = table             # for the scenarios' ``lessons`` fixture
    return done
