"""04.12 (tester's 13th report): a nickname after a pasted link, a task left with ✕, the better move's purpose.

1. A link carries no language, the coach asks for the nickname in Russian, «hikaru» — and the answer, then the
   comments of a game in that session, came in English. The language the conversation is in outranks a word or two
   in Latin letters.
2. A warm-up task closed with ✕ became «the student's own position»: «Оцени позицию» told its solution with arrows.
   A task left is still a task to come back to: its solution stays guarded until the student asks for it.
3. «You could have played 7...Kg6 instead. How could moving your king have helped you protect your bishop?» — after
   7...Kg6 the bishop is taken all the same. The comment is told what the better move does not do.
"""
import types

import chess

from src import game_mode as gm
from src import tasks
from src.prompt_builder import conversation_language, language_note, spoken_so_far
from src.solution_guard import guarded, secret_moves, solution_split, withhold_solution

URL = "https://www.chess.com/game/live/97872578329"


def _msg(role, content):
    return types.SimpleNamespace(role=role, content=content)


# ── 1. the language ──────────────────────────────────────────────────────────────────────────────────────────────

def test_a_nickname_after_a_link_stays_in_the_conversations_language():
    session = [_msg("user", URL), _msg("assistant", "Напиши ник одного из игроков на Chess.com."), _msg("user", "hikaru")]
    assert spoken_so_far(session) == "ru"
    assert conversation_language(["hikaru", URL], "ru", spoken_so_far(session)) == ("ru", "conversation")
    # …whatever the interface is set to
    assert conversation_language(["hikaru", URL], "en", "ru") == ("ru", "conversation")
    assert "Russian" in language_note("ru", "conversation")


def test_the_game_comments_of_that_session_follow_it():
    """The session's messages after the English answer never came to be: a game's comments read the same choice."""
    session = [_msg("user", URL), _msg("assistant", "Напиши ник одного из игроков."), _msg("user", "hikaru"),
               _msg("assistant", "Партия Hikaru – Gravity_Chess на доске. Разобрать её ключевые моменты?")]
    users = [m.content for m in reversed(session) if m.role == "user"]
    assert conversation_language(users, "ru", spoken_so_far(session))[0] == "ru"


def test_what_decided_before_still_decides():
    assert conversation_language(["hello"], "ru", None) == ("en", "message")           # nothing said yet
    assert conversation_language(["What should I play as White?", "Что такое вилка?"], "ru", "ru") == ("en", "message")
    assert conversation_language(["Sicilian", "Какой дебют посоветуешь?"], "ru", "ru") == ("ru", "message")
    assert conversation_language(["hikaru", "объясни на казахском что такое шах"], "ru", "kk") == ("kk", "asked")
    assert conversation_language(["ok", "hello there my friend"], "ru", "en") == ("en", "message")
    assert conversation_language(["hikaru", URL], "ru") == ("en", "message")           # a caller that passes no session
    assert spoken_so_far([_msg("user", "привет")]) is None


# ── 2. a task left ───────────────────────────────────────────────────────────────────────────────────────────────

TASK_FEN = "3nkb1r/p5pp/5P2/n7/Ppp5/6P1/1P3PBP/RNB3K1 b k - 0 20"   # the tester's warm-up task: 20...Nb3 forks a1 and c1
SOLUTION = ["Nb3", "Ra2", "Nxc1"]


class _Session:
    def __init__(self):
        self._tasks = {}
        self.boards = []

    def user_turns(self):
        return 1

    def save_board(self, board):
        tasks.saved(self, board)


def _left(session):
    """The task went up on a puzzle board and the panel was closed: the board is a plain position, the task left."""
    puzzle = types.SimpleNamespace(id="b1", kind="puzzle", fen=TASK_FEN, puzzle={"fen": TASK_FEN, "solution": SOLUTION})
    tasks.went_up(session, puzzle, {"fen": TASK_FEN, "solution": SOLUTION, "puzzle_id": "w1"})
    plain = types.SimpleNamespace(id="b1", kind="explore", fen=TASK_FEN, puzzle=None)
    tasks.saved(session, plain)
    return plain


def test_a_task_left_is_found_on_the_plain_board():
    session = _Session()
    plain = _left(session)
    entry = tasks.left_here(session, plain)
    assert entry and entry["status"] == tasks.LEFT and entry["puzzle_id"] == "w1"
    other = types.SimpleNamespace(id="b1", kind="explore", fen=chess.STARTING_FEN, puzzle=None)
    assert tasks.left_here(session, other) is None


def test_its_solution_stays_guarded():
    session = _Session()
    plain = _left(session)
    board = guarded(session, plain)
    assert board is not plain and board.kind == "puzzle"
    assert secret_moves(board)[0] == ("a5", "b3")
    played, secret = solution_split(board, "Оцени позицию")
    assert played == [] and [u for _, u in secret][0] == "a5b3"
    kept, withheld = withhold_solution([{"type": "draw_arrows", "arrows": [{"from": "a5", "to": "b3"}]}], board)
    assert withheld and not any(a.get("arrows") for a in kept)


def test_asking_for_the_solution_ends_the_guard():
    session = _Session()
    plain = _left(session)
    tasks.shown_left(session, tasks.left_here(session, plain))
    assert tasks.left_here(session, plain) is None
    assert guarded(session, plain) is plain
    assert secret_moves(guarded(session, plain)) == []


def test_a_board_with_no_task_is_itself():
    session = _Session()
    plain = types.SimpleNamespace(id="b9", kind="explore", fen=TASK_FEN, puzzle=None)
    assert guarded(session, plain) is plain


# ── 3. the better move ───────────────────────────────────────────────────────────────────────────────────────────

GAME = "e4 e5 d4 Nf6 dxe5 Nxe4 Bc4 Bc5 Nf3 Nxf2 Bxf7+ Kxf7 Qd5+ Kf8 Qxc5+".split()


def _state(moves, ply, san, best):
    return {"moves": moves, "student_color": "black",
            "annotations": [{"ply": ply, "san": san, "verdict": "blunder", "best": best}]}


def test_the_better_move_that_does_not_save_the_piece_is_told_so():
    state = _state(GAME, 14, "Kf8", "Kg6")
    facts = " ".join(gm.better_line_facts(state, state["annotations"][-1]))
    assert "The better move does NOT save the bishop on c5" in facts
    assert "8.Qxc5" in facts and "Never say or ask that the better move protects" in facts
    assert "in the game the capture came with check" in facts


def test_a_better_move_that_saves_the_piece_gets_no_such_line():
    # 6...a6 left the bishop b4 to 7.Bxb4; 6...Bxd2+ trades it off instead.
    moves = "e4 d5 exd5 Nf6 c4 e6 dxe6 Bxe6 d4 Bb4+ Bd2 a6 Bxb4".split()
    state = _state(moves, 12, "a6", "Bxd2+")
    assert not any("does NOT save" in f for f in gm.better_line_facts(state, state["annotations"][-1]))


def test_a_piece_the_better_move_defends_is_saved():
    # 2...Nf6 left the pawn e5 to 3.Qxe5+; 2...Nc6 defends it: Qxe5 is still a legal capture, and it loses the queen.
    moves = "e4 e5 Qh5 Nf6 Qxe5+".split()
    state = _state(moves, 4, "Nf6", "Nc6")
    assert not any("does NOT save" in f for f in gm.better_line_facts(state, state["annotations"][-1]))


def test_the_comments_facts_carry_it(monkeypatch):
    board = types.SimpleNamespace(game_state={**_state(GAME, 14, "Kf8", "Kg6"), "status": "playing", "engine_elo": 1200,
                                              "annotations": [{"ply": 14, "san": "Kf8", "verdict": "blunder",
                                                               "cp_loss": 500, "eval_after": -600, "best": "Kg6"}]})
    facts = gm.comment_prompt(board, "ru")[1]["content"]
    assert "Better move was: Kg6" in facts and "does NOT save the bishop on c5" in facts
