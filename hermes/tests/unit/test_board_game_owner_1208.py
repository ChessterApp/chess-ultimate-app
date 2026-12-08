"""08.12: whose game the finished game on the board is; the first «Разбери» of a game nobody scanned yet.

Stand 08.12, a pasted game Ivanov – Sokolov on the study board, «Разбери эту партию»: «ход ладьёй позволил тебе
зацепиться за шансы», «ты забрал пешку» — the side was the model's guess. With the engine slowed to the production
server's pace the same ask came with no «Моменты» card: the scan did not fit the turn's wait, the review was left to
the model's own tool call, and that call answered «Stockfish is not available» — a review was written all the same.
"""
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import MagicMock, patch

import chess
import pytest
from fastapi.testclient import TestClient

from src import board_game_owner as bgo, config, server, side_claims as sc
from src.answer_check import CheckContext, check_sentence
from src.server import UserProfile, app
from src.server import app
from src.student_side import StudentSide

GAME = ('[White "Ivanov, Petr"]\n[Black "Sokolov, Oleg"]\n[Result "0-1"]\n\n'
        "1. e4 e5 2. Nf3 Nc6 3. Bc4 Nd4 4. Nxe5 Qg5 5. Nxf7 Qxg2 6. Rf1 Qxe4+ 7. Be2 Nf3# 0-1")
GAME_WON = GAME.replace("7. Be2 Nf3# 0-1", "7. Qe2 Nxe2 8. Bxe2 Kxf7 0-1")
LICHESS = GAME.replace('[White "Ivanov, Petr"]', '[Site "https://lichess.org/AbCd1234"]\n[White "kz_knight"]')
NAMELESS = "1. e4 e5 2. Nf3 Nc6 3. Bc4 Nd4 4. Nxe5 Qg5 5. Nxf7 Qxg2 6. Rf1 Qxe4+ 7. Be2 Nf3# 0-1"
LINE = "1. e4 e5 2. Nf3 Nc6 3. Bc4"
FINAL = "r1b1kbnr/pppp1Npp/8/8/4q3/5n2/PPPPBP1P/RNBQKR2 w Qkq - 2 8"


class _Session:
    """A session that keeps its board games' notes, as src/sessions.Session does."""

    def __init__(self):
        self._board_game_sides = {}


NONE = StudentSide(None, "none")


# ── the decision ────────────────────────────────────────────────────────────────────────────────────────────────

@pytest.mark.unit
def test_a_pasted_game_of_two_other_players_is_nobodys_until_the_student_says():
    s = _Session()
    who = bgo.decide(s, GAME, set(), NONE, "Разбери эту партию")
    assert who.verdict == "saved" and who.neutral and not who.foreign and who.color is None
    # …whatever the message calls it
    assert bgo.decide(s, GAME, set(), NONE, "Разбери мою партию, где я ошибся?").verdict == "saved"
    # the names could not be read: the same
    assert bgo.decide(s, GAME, None, NONE, "Разбери").verdict == "saved"


@pytest.mark.unit
def test_the_side_the_student_says_is_theirs_and_is_kept_for_the_game():
    s = _Session()
    said = StudentSide(chess.BLACK, "said", "я играл чёрными")
    who = bgo.decide(s, GAME, set(), said, "Разбери, я играл чёрными")
    assert who.verdict == "own" and who.color == chess.BLACK and "я играл чёрными" in who.why
    # the next question says nothing of the side: the chat already settled it
    later = bgo.decide(s, GAME, set(), NONE, "А что на 5-м ходу?")
    assert later.verdict == "own" and later.color == chess.BLACK
    # …of THIS game: another one on the board is decided anew
    assert bgo.decide(s, GAME_WON, set(), NONE, "А эта?").verdict == "saved"
    # the same game pasted again with other headers is the same game
    assert bgo.decide(s, NAMELESS, set(), NONE, "ещё раз").color == chess.BLACK


@pytest.mark.unit
def test_a_move_told_as_the_students_own_gives_the_side_and_the_opponents_does_not():
    s = _Session()
    assert bgo.decide(s, GAME, set(), StudentSide(chess.WHITE, "own_move", "я сыграл Nxe5"), "…").color == chess.WHITE
    s2 = _Session()
    # «они сыграли Qg5» is said of any two players' game
    assert bgo.decide(s2, GAME, set(), StudentSide(chess.WHITE, "their_move", "они сыграли Qg5"), "…").verdict == "saved"
    assert bgo.decide(s2, GAME, set(), StudentSide(chess.WHITE, "legacy"), "…").verdict == "saved"
    assert bgo.decide(s2, GAME, set(), StudentSide(chess.WHITE, "side_to_move"), "…").verdict == "saved"


@pytest.mark.unit
def test_a_bare_colour_answers_the_coachs_question_only_after_it_was_asked():
    s = _Session()
    assert bgo.decide(s, GAME, set(), NONE, "белыми").verdict == "saved"  # nobody asked: «белыми» is no answer
    assert bgo.may_ask(s, GAME)
    bgo.note_asked(s, bgo.game_key(GAME))
    assert not bgo.may_ask(s, GAME)
    who = bgo.decide(s, GAME, set(), NONE, "За чёрных")
    assert who.verdict == "own" and who.color == chess.BLACK
    assert bgo.decide(s, GAME, set(), NONE, "почему 4...Qg5 сильно?").color == chess.BLACK


@pytest.mark.unit
@pytest.mark.parametrize("text, color", [
    ("белыми", True), ("Чёрными", False), ("за белых", True), ("я за черных", False), ("Я играл белыми.", True),
    ("да, чёрными", False), ("white", True), ("I was Black", False), ("as white", True), ("ақпен", True),
    ("қарамен ойнадым", False),
])
def test_a_bare_colour(text, color):
    assert bgo.answered_colour(text) is color


@pytest.mark.unit
@pytest.mark.parametrize("text", [
    "почему белые сыграли 3.Bc4?", "белые выиграли?", "а что у чёрных на 5-м ходу", "не помню", "", "белый слон",
    "why did White take on f7?",
])
def test_a_question_about_a_colour_is_no_answer(text):
    assert bgo.answered_colour(text) is None


@pytest.mark.unit
def test_a_linked_account_tells_the_side_and_a_stranger_on_the_same_site():
    s = _Session()
    mine = bgo.decide(s, LICHESS, {"kz_knight"}, NONE, "Разбери")
    assert mine.verdict == "own" and mine.color == chess.WHITE
    other = bgo.decide(s, LICHESS, {"someone_else"}, NONE, "Разбери мою партию")
    assert other.foreign
    # a typed-in game of real names is not judged by an online name
    assert bgo.decide(s, GAME, {"someone_else"}, NONE, "Разбери").verdict == "saved"
    # …but the student's own name in it is theirs
    assert bgo.decide(s, GAME, {"sokolov, oleg"}, NONE, "Разбери").color == chess.BLACK


@pytest.mark.unit
def test_the_block_names_the_players_and_asks_the_side_once():
    who = bgo.Owner("saved", why=bgo.WHY_UNKNOWN)
    first = bgo.block(GAME, who, ask=True)
    assert "NOT known whether the student played" in first and "Ivanov, Petr (White) – Sokolov, Oleg (Black)" in first
    assert "«ты», not «вы»" in first and "never «ты», «твой»" in first
    again = bgo.block(GAME, who, ask=False)
    assert "Do not ask again" in again and "Ask which side" not in again
    assert "the players are not named" in bgo.block(NAMELESS, who)
    own = bgo.block(GAME, bgo.Owner("own", chess.BLACK, "the student said so: «я за чёрных»"))
    assert "The student played Black" in own and "White is the opponent" in own
    assert "NOT the student's own" in bgo.block(LICHESS, bgo.Owner("foreign", why="a lichess game"))
    assert bgo.block(GAME, bgo.Owner("unknown")) == ""


@pytest.mark.unit
def test_the_linked_names_are_read_once_per_session():
    s = _Session()
    assert bgo.kept_names(s) is None
    bgo.keep_names(s, set())
    assert bgo.kept_names(s) == set()       # read, none linked — not read again
    bgo.keep_names(s, {"kz_knight"})
    assert bgo.kept_names(s) == {"kz_knight"}
    # the names are no game's note
    assert bgo.decide(s, GAME, bgo.kept_names(s), NONE, "Разбери").verdict == "saved"


@pytest.mark.unit
def test_a_line_a_study_or_a_trap_shown_is_no_game_to_decide():
    assert bgo.is_game(GAME) and bgo.is_game(NAMELESS)
    assert not bgo.is_game(LINE) and not bgo.is_game("") and not bgo.is_game("not a game")
    # a record from a set-up position: «Qg7 — это мат?» is the student's own idea, «твой ферзь g7» stays
    assert not bgo.is_game('[SetUp "1"]\n[FEN "5rk1/5p1p/5PpQ/8/8/8/8/6K1 w - - 0 1"]\n\n1. Qg7#')
    # the scholar's mate shown on the board: seven plies
    assert not bgo.is_game("1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0")
    # a game pasted without its result is a game when its review is asked
    open_game = "1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. d4 exd4 6. cxd4 Bb4+ 7. Bd2 Bxd2+ 8. Nbxd2 d5"
    assert not bgo.is_game(open_game) and bgo.is_game(open_game, asked_review=True)


@pytest.mark.unit
def test_a_game_the_coach_put_up_is_someone_elses_and_an_example_line_is_not_decided():
    assert bgo.coach_put(GAME).foreign
    assert bgo.coach_put(NAMELESS).verdict == "unknown"


# ── the answer check ────────────────────────────────────────────────────────────────────────────────────────────

GIVEN = [
    "Ход ладьёй позволил тебе зацепиться за шансы на спасение.",
    "Ты забрал пешку на b3 и остался с лишним материалом.",
    "Здесь твой король оказался под ударом.",
    "У тебя лишняя фигура, но король открыт.",
    "Это неточность соперника.",
    "Соперник зевнул ферзя на 13-м ходу.",
    "После этого ты отдал качество.",
    "Твоя пешка на d5 была слабой всю партию.",
    "Тебе следовало сыграть 23.Rxc5.",
    "Ты не заметил удара Nf4+.",
    "You played 12.e5 too early.",
    "Your king was stuck in the centre.",
    "This allowed you to win a pawn.",
    "Сенің патшаң ашық қалды.",
]
SAID_TO_THE_STUDENT = [
    "Хочешь разобрать этот момент на доске подробнее?",
    "Остальные три момента ждут тебя на карточке разбора — разберём один из них подробнее?",
    "Как ты думаешь, что здесь сильнее?",
    "Соперники долго вели равную борьбу.",
    "Морфи жертвует ладью, а его соперник не успевает развиться.",
    "Соперник Морфи не успевает развиться.",
    "Кстати, ты сам играл в этой партии? За кого?",
    "Ты играл белыми или чёрными?",
    "By the way, did you play this game yourself — which side?",
    "Посмотри на 23-й ход белых.",
    "В своих партиях следи за тем, чтобы твой король успел рокировать.",
    "Если у тебя есть вопросы — спрашивай.",
    "Белые сыграли 23.f5 и подставили ферзя.",
    "Чёрные зевнули ферзя: вместо 13...Nxa5 последовало 13...b6.",
    "Тебе стоит запомнить этот приём.",
    "Скажи, какой момент тебе показать.",
    "Do you want to look at move 23 on the board?",
]


@pytest.mark.unit
@pytest.mark.parametrize("sentence", GIVEN)
def test_a_side_given_to_the_student_is_caught(sentence):
    assert sc.gives_a_side(sentence), sentence
    assert sc.judge(sentence, {"foreign": False}) and "not known whether" in sc.judge(sentence, {"foreign": False})[0]
    assert "not the student's own" in sc.judge(sentence, {"foreign": True})[0]


@pytest.mark.unit
@pytest.mark.parametrize("sentence", SAID_TO_THE_STUDENT)
def test_what_is_said_to_the_student_stays(sentence):
    assert sc.gives_a_side(sentence) is None, sentence


@pytest.mark.unit
def test_nothing_is_judged_of_the_students_own_game():
    assert sc.judge("Твой король оказался под ударом.", None) == []
    assert sc.judge("Твой король оказался под ударом.", {}) == []


def _ctx(neutral):
    ctx = CheckContext.from_fens([FINAL], [GAME], question="Разбери эту партию")
    ctx.neutral_game = neutral
    return ctx


@pytest.mark.unit
def test_the_sentence_check_stops_it_only_for_a_game_not_known_to_be_theirs(monkeypatch):
    sentence = "После этого ты отдал качество."
    assert any("ты отдал" in i for i in check_sentence(sentence, _ctx({"White": "Ivanov", "Black": "Sokolov", "foreign": False})))
    assert not any("ты отдал" in i for i in check_sentence(sentence, _ctx(None)))
    # the switch
    monkeypatch.setitem(config.DETECTOR_DEFAULTS, "side_of_unknown_game", "off")
    assert not any("ты отдал" in i for i in check_sentence(sentence, _ctx({"foreign": False})))


@pytest.mark.unit
def test_the_rewrite_is_told_that_neither_side_is_the_student():
    note = server._student_side_note(_ctx({"White": "Ivanov, Petr", "Black": "", "foreign": False}))
    assert "not known to be the student's own" in note and "White Ivanov, Petr, Black not named" in note
    assert "never «ты», «твой»" in note
    assert "not the student's own" in server._student_side_note(_ctx({"White": "A", "Black": "B", "foreign": True}))


# ── the turn ────────────────────────────────────────────────────────────────────────────────────────────────────

def _turn(message, pgn, user, fen=FINAL, sid=None, plan=("short", {})):
    client = TestClient(app)
    head = {"X-User-Id": user}
    seen = {}
    with patch("src.server._create_agent") as mock_agent, patch("src.server.load_user_profile") as mock_profile, \
            patch("src.server._review_plan", return_value=plan), \
            patch("src.game_owner.linked_names", return_value=set()):
        mock_profile.return_value = UserProfile(user_id=user)
        agent = MagicMock()

        def _chat(text, stream_callback=None):
            seen["message"] = text
            if stream_callback:
                stream_callback("ok")
            return "ok"

        agent.chat.side_effect = _chat
        mock_agent.return_value = agent
        body = {"message": message, "fen": fen, "board_pgn": pgn, "locale": "ru"}
        if sid:
            body["session_id"] = sid
        r = client.post("/api/coach/chat", headers=head, json=body)
        seen["frames"] = r.text
    import json

    for line in r.text.splitlines():
        if line.startswith("data:") and '"session_id"' in line:
            seen["sid"] = json.loads(line[5:]).get("session_id")
    return seen


@pytest.mark.unit
def test_the_turn_tells_the_model_whose_game_it_is_and_asks_the_side_once():
    first = _turn("Разбери эту партию", GAME, "owner-1208-a")
    assert "## Whose game this is (decided by the server)" in first["message"]
    assert "NOT known whether the student played the game on the board" in first["message"]
    assert "Ask which side they played, once" in first["message"]
    # the next question about the same game: not asked again
    second = _turn("А что было на 5-м ходу?", GAME, "owner-1208-a", sid=first["sid"])
    assert "NOT known whether" in second["message"] and "Do not ask again" in second["message"]
    # the student answers with a bare colour: theirs from now on
    third = _turn("чёрными", GAME, "owner-1208-a", sid=first["sid"])
    assert "The student played Black in the game on the board" in third["message"]
    fourth = _turn("Где главная ошибка?", GAME, "owner-1208-a", sid=first["sid"])
    assert "The student played Black" in fourth["message"] and "NOT known" not in fourth["message"]


@pytest.mark.unit
def test_a_side_said_with_the_ask_is_theirs_at_once():
    seen = _turn("Разбери эту партию, я играл белыми", GAME, "owner-1208-b")
    assert "The student played White in the game on the board" in seen["message"]
    assert "NOT known whether" not in seen["message"]


@pytest.mark.unit
def test_an_open_line_on_the_board_is_nobodys_game_to_decide():
    seen = _turn("Что здесь лучше сыграть?", LINE, "owner-1208-c",
                 fen="r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3")
    assert "## Whose game this is" not in seen["message"]


# ── the first «Разбери» of a game nobody scanned ────────────────────────────────────────────────────────────────

@pytest.mark.unit
def test_a_scan_that_does_not_fit_is_still_the_servers_with_a_longer_wait(monkeypatch):
    monkeypatch.setattr(server, "_board_review_fits", lambda pgn: (False, {"missing": 40, "estimate_ms": 9000}))
    monkeypatch.setattr(config, "COACH_REVIEW_LONG_WAIT_MS", 30000)
    assert server._review_plan(GAME) == ("long", {"missing": 40, "estimate_ms": 9000})
    monkeypatch.setattr(server, "_board_review_fits", lambda pgn: (True, {"missing": 0, "estimate_ms": 0}))
    assert server._review_plan(GAME)[0] == "short"
    # a scan that would not end in the long wait either is the background's: the student is told when to ask again
    monkeypatch.setattr(server, "_board_review_fits", lambda pgn: (False, {"missing": 60, "estimate_ms": 30000}))
    assert server._review_plan(GAME)[0] == "later"
    monkeypatch.setattr(server, "_board_review_fits", lambda pgn: (False, {"missing": 60, "estimate_ms": 24000}))
    assert server._review_plan(GAME)[0] == "long"
    # the switch, and a game that cannot be estimated: as before 08.12
    monkeypatch.setattr(server, "_board_review_fits", lambda pgn: (False, {"missing": 40, "estimate_ms": 9000}))
    monkeypatch.setattr(config, "COACH_REVIEW_LONG_WAIT_MS", 0)
    assert server._review_plan(GAME)[0] == "skip"
    monkeypatch.setattr(config, "COACH_REVIEW_LONG_WAIT_MS", 30000)
    monkeypatch.setattr(server, "_board_review_fits", lambda pgn: (False, {}))
    assert server._review_plan(GAME)[0] == "skip"
    monkeypatch.setattr(server, "_board_review_fits", lambda pgn: (False, {"missing": -1, "estimate_ms": 0}))
    assert server._review_plan(GAME)[0] == "skip"


@pytest.mark.unit
def test_the_long_wait_is_waited_and_a_failed_scan_is_told_from_a_late_one():
    import time

    with ThreadPoolExecutor(1) as ex:
        # a scan that takes longer than the usual wait would allow is waited for in a long review
        slow = ex.submit(lambda: (time.sleep(0.25), {"critical_moments": [{"move": "Qg5"}]})[1])
        state = {}
        assert server._await_review(slow, time.monotonic(), state, wait_ms=2000)["critical_moments"]
        assert state.get("used") and state.get("moments") == 1
        # the same scan with a wait already spent: late, handed on
        late, handed = ex.submit(lambda: (time.sleep(0.25), {})[1]), []
        state = {}
        assert server._await_review(late, time.monotonic() - 5, state, on_late=lambda: handed.append(1), wait_ms=2000) is None
        assert state.get("late") and handed == [1]
        # the engine's refusal is not «late»
        failed = ex.submit(lambda: {"error": "Stockfish is not available."})
        state = {}
        assert server._await_review(failed, time.monotonic(), state, wait_ms=2000) is None
        assert state.get("failed") == "Stockfish is not available." and not state.get("late")


@pytest.mark.unit
def test_a_long_review_runs_at_a_tool_calls_level_and_ends_its_checks_by_the_long_wait(monkeypatch):
    from src import engine_pool
    from src.tools import critical_moments as cm

    seen = {}

    def _scan(pgn, deadline=None, verify_budget_ms=None):
        import time

        seen.update(level=engine_pool.current_priority(), left=deadline - time.monotonic(), job=engine_pool.current_job(),
                    verify=verify_budget_ms)
        return {"critical_moments": []}

    monkeypatch.setattr(cm, "find_critical_moments", _scan)
    job = engine_pool.Job("review step")
    server._review_scan(GAME, job, 30000, engine_pool.PRIORITY_TOOL)
    assert seen["level"] == engine_pool.PRIORITY_TOOL and 29.0 < seen["left"] <= 29.5 and seen["job"] is job
    assert seen["verify"] == cm.VERIFY_BUDGET_MS  # the deeper checks get the tool's own time
    # a review whose scan fits is waited for as long — for its checks — at an answer's level
    server._review_scan(GAME, job, 30000, None)
    assert seen["level"] == engine_pool.PRIORITY_LINE and seen["left"] > 29.0 and seen["verify"] == cm.VERIFY_BUDGET_MS
    # COACH_REVIEW_LONG_WAIT_MS=0: as before 08.12
    server._review_scan(GAME, job)
    assert seen["level"] == engine_pool.PRIORITY_LINE and seen["left"] <= config.COACH_REVIEW_WAIT_MS / 1000.0 - 0.5
    assert seen["verify"] == server.REVIEW_VERIFY_MS


@pytest.mark.unit
def test_a_long_review_shows_the_tool_at_work_and_its_card(monkeypatch):
    found = {"total_moves": 14, "evals_from": "white", "engine_depth": 12, "critical_moments": [
        {"move_number": 4, "side": "white", "move": "Nxe5", "eval_before": 0.3, "eval_after": -3.1, "eval_change": -3.4,
         "type": "blunder", "best_move": "Nxd4", "fen_before": "r1bqkbnr/pppp1ppp/8/4p3/2BnP3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4",
         "ply": 7}]}
    monkeypatch.setattr(server, "_review_scan", lambda pgn, job, wait_ms=None, level=None: dict(found, _wait=wait_ms, _level=level))
    seen = _turn("Разбери эту партию", GAME, "owner-1208-long", plan=("long", {"missing": 14, "estimate_ms": 9000}))
    assert '"tool_call": "find_critical_moments"' in seen["frames"]
    assert "Critical moments" in seen["message"] and server.REVIEW_NOT_READY_BLOCK not in seen["message"]


@pytest.mark.unit
def test_a_review_the_engine_could_not_give_is_not_written_from_memory(monkeypatch):
    monkeypatch.setattr(server, "_review_scan", lambda pgn, job, wait_ms=None, level=None: {"error": "Stockfish is not available."})
    seen = _turn("Разбери эту партию", GAME, "owner-1208-failed", plan=("long", {"missing": 14, "estimate_ms": 9000}))
    assert server.REVIEW_NOT_READY_BLOCK in seen["message"]
    assert '"tool_result": {"tool": "find_critical_moments", "ok": false}' in seen["frames"]
    # a short review that failed is told the same
    seen = _turn("Разбери эту партию", GAME, "owner-1208-failed-2", plan=("short", {}))
    assert server.REVIEW_NOT_READY_BLOCK in seen["message"]


@pytest.mark.unit
def test_a_game_too_long_for_one_answer_is_scanned_in_the_background_and_the_student_is_told_when(monkeypatch):
    from src import engine_precompute

    handed, scanned = [], []
    monkeypatch.setattr(engine_precompute, "review_soon", lambda key, pgn: handed.append(pgn))
    monkeypatch.setattr(server, "_review_scan", lambda *a, **k: scanned.append(1) or {"critical_moments": []})
    seen = _turn("Разбери эту партию", GAME, "owner-1208-later", plan=("later", {"missing": 160, "estimate_ms": 40000}))
    assert scanned == [] and handed == [GAME]
    assert "takes longer than one answer" in seen["message"] and "about 90 seconds" in seen["message"]
    assert server.REVIEW_NOT_READY_BLOCK not in seen["message"]
    assert '"tool_call": "find_critical_moments"' not in seen["frames"]


@pytest.mark.unit
def test_when_the_background_will_be_done_is_told_in_round_words(monkeypatch):
    monkeypatch.setattr(config, "STOCKFISH_POOL_SIZE", 2, raising=False)
    assert server.review_later_when({"estimate_ms": 25000}) == "about 60 seconds"
    assert server.review_later_when({"estimate_ms": 40000}) == "about 90 seconds"
    assert server.review_later_when({"estimate_ms": 60000}) == "about 3 minutes"
    assert server.review_later_when({}) == "about 20 seconds"
    assert "ask for the review again" in server.review_later_block({"estimate_ms": 40000})


@pytest.mark.unit
def test_a_review_the_engine_refused_is_asked_again_while_the_wait_lasts(monkeypatch):
    from src import engine_pool
    from src.tools import critical_moments as cm

    calls = []

    def _scan(pgn, deadline=None, verify_budget_ms=None):
        calls.append(1)
        return {"error": server.ENGINE_REFUSED} if len(calls) < 3 else {"critical_moments": []}

    monkeypatch.setattr(cm, "find_critical_moments", _scan)
    monkeypatch.setattr(server, "REVIEW_RETRY_EVERY_S", 0.05)
    job = engine_pool.Job("review step")
    assert server._review_scan(GAME, job, 30000, engine_pool.PRIORITY_TOOL) == {"critical_moments": []} and len(calls) == 3
    # not past the wait: with too little of it left the refusal is the answer
    calls.clear()
    assert "error" in server._review_scan(GAME, job, 5000, engine_pool.PRIORITY_TOOL) and len(calls) == 1
    # the usual wait (COACH_REVIEW_LONG_WAIT_MS=0) asks once, as before; so does a cancelled job; another error is no refusal
    calls.clear()
    assert "error" in server._review_scan(GAME, job) and len(calls) == 1
    calls.clear()
    job.cancelled = True  # the turn stopped waiting (src/server._await_review)
    assert "error" in server._review_scan(GAME, job, 30000, None) and len(calls) == 1
    monkeypatch.setattr(cm, "find_critical_moments", lambda pgn, deadline=None, verify_budget_ms=None: {"error": "Could not parse PGN."})
    assert server._review_scan(GAME, engine_pool.Job("review step"), 30000, None) == {"error": "Could not parse PGN."}
