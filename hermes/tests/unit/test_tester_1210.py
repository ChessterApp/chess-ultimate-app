"""Tester's report 10.12 (German, 20:36).

3. A game with the coach: 11.e5 — an inaccuracy by the engine's measure — the coach took the pawn 11...dxe5, the
   student resigned. The summary: «Решающий момент отсутствовал: на доске ещё ничего не было потеряно, сдаваться
   было рано»; the review of the same game: «Главная неточность — 11.e5: после 11...dxe5 ты потерял пешку». The
   server told the model «nothing was lost on the board» of every resignation without a mistake or a blunder.
1. «Обзор игры», «Объяснить этот ход»: «Ход 47…Фb1 получил оценку «excellent»» — the page's request names the
   label only in English; this server tells the model how the student's screen shows it (src/review_request.py).
"""

import pytest

from src import game_mode as gm
from src import review_request as rr

pytestmark = pytest.mark.unit

# The tester's game before 11.e5 (White: the student).
BEFORE = "r3k2r/p2qppbp/2pp1np1/8/2P1P3/2N5/PP3PPP/R1BQ1RK1 w kq - 0 11"
LINE = ["e4", "c5", "Nf3", "d6", "Bb5+", "Bd7", "Bxd7+", "Qxd7", "d4", "cxd4", "Nxd4", "Nc6", "Nxc6", "bxc6",
        "c4", "g6", "Nc3", "Bg7", "O-O", "Nf6", "e5", "dxe5"]


def _resigned(moves, annotations, start=None, color="white"):
    state = gm.new_game_state(color, 1200, "quiet", start_fen=start)
    state["moves"] = list(moves)
    state["annotations"] = annotations
    state.update(status="finished", termination="resign", winner="engine", result="0-1" if color == "white" else "1-0")
    return state


def _note(ply, san, verdict="ok", loss=0, after=0, best=None):
    return {"ply": ply, "san": san, "verdict": verdict, "cp_loss": loss, "eval_after": after, "best": best}


def test_a_pawn_lost_with_an_inaccuracy_is_not_nothing_lost():
    state = _resigned(LINE, [_note(19, "O-O", after=10), _note(21, "e5", "inaccuracy", 85, -80, "Re1")])
    short = gm.resigned_short(state)
    assert short["behind"] == "a pawn" and short["evaluation"] == -80 and short["inaccuracy"]["san"] == "e5"
    told = gm.decisive_moment(state)
    assert "NO mistake or blunder" in told and "NOT level" in told and "they resigned after 11 moves" in told
    assert "the opponent had a pawn more" in told and "-0.8" in told
    assert "11.e5 (inaccuracy, better Re1)" in told
    assert "NEVER say that nothing was lost" in told and "Say plainly that nothing was lost" not in told
    assert "resigning was early" in told                       # it was: −0.8 is a game


def test_the_same_game_from_a_position_numbers_its_moves_as_the_position_does():
    state = _resigned(["e5", "dxe5"], [_note(1, "e5", "inaccuracy", 85, -80, "Re1")], start=BEFORE)
    assert "11.e5 (inaccuracy, better Re1)" in gm.decisive_moment(state)


@pytest.mark.parametrize("moves, annotations, behind, said", [
    # a pawn given up with the engine's approval: still not «nothing lost» — the pawn is gone
    (LINE, [_note(21, "e5", after=5)], "a pawn", "the opponent had a pawn more"),
    # no material lost, the position worse by the engine: told by the evaluation and the inaccuracy
    (["e4", "e5", "Ke2", "Nf6"], [_note(3, "Ke2", "inaccuracy", 90, -90, "Nf3")], "", "-0.9"),
])
def test_what_the_student_was_short_of(moves, annotations, behind, said):
    state = _resigned(moves, annotations)
    assert gm.resigned_short(state)["behind"] == behind
    told = gm.decisive_moment(state)
    assert said in told and "NEVER say that nothing was lost" in told


@pytest.mark.parametrize("moves, annotations", [
    (["e4", "e5", "Nf3", "Nc6"], [_note(1, "e4", after=20), _note(3, "Nf3", after=15)]),      # a level game
    (["e4", "e5", "Nf3", "Nc6"], [_note(3, "Nf3", "inaccuracy", 55, -30)]),                    # a slip that cost nothing
    ([], []),                                                                                   # resigned before a move
])
def test_a_level_game_is_told_as_before(moves, annotations):
    state = _resigned(moves, annotations)
    assert gm.resigned_short(state) is None
    told = gm.decisive_moment(state)
    assert "Say plainly that nothing was lost on the board" in told and "resigning was early" in told


def test_a_lost_position_a_mistake_and_a_won_one_are_not_touched():
    lost = _resigned(LINE, [_note(21, "e5", "inaccuracy", 85, -320)])
    assert gm.resigned_short(lost) is None and "had slipped to -3.2" in gm.decisive_moment(lost)
    mistake = _resigned(LINE, [_note(21, "e5", "mistake", 140, -130, "Re1")])
    assert gm.resigned_short(mistake) is None and "Decisive moment: 11.e5" in gm.decisive_moment(mistake)
    ahead = _resigned(["e4", "e5", "Nf3", "Nc6"], [_note(3, "Nf3", after=80)])
    assert gm.resigned_short(ahead) is None and "stood better" in gm.decisive_moment(ahead)


@pytest.mark.parametrize("locale, words", [
    ("ru", "позиция стала хуже"), ("en", "your position had become worse"), ("kk", "позицияң нашарлады"),
])
def test_the_plain_summary_does_not_say_nothing_was_lost_either(locale, words):
    from src.boards import Board

    short = Board(id="b1", session_id="s1", kind="game", label="g", fen="", game_state=_resigned(
        LINE, [_note(21, "e5", "inaccuracy", 85, -80, "Re1")]))
    text = gm.fallback_comment(short, locale, event="end")
    assert words in text and {"ru": "сдаваться всё же было рано", "en": "resigning was still early", "kk": "ерте еді"}[locale] in text
    level = Board(id="b2", session_id="s1", kind="game", label="g", fen="", game_state=_resigned(["e4", "e5"], [_note(1, "e4", after=10)]))
    assert words not in gm.fallback_comment(level, locale, event="end")


# ── the review's labels in the language of the answer ───────────────────────────────────────────────

def _explain(locale="Russian (ru)", label="excellent"):
    return f"""<review_move_explain>
<locale>Write the entire explanation in {locale}.</locale>

<position>
FEN: 6k1/5p2/6p1/8/8/1q6/5PPP/5BK1 b - - 0 47
Mover (just played this move): Black
Move: 47… Qb1 (b3b1)
Phase: endgame
</position>

<engine_truth>
Review classified this move as: {label}
Engine best move: b3b2 (-0.9)
</engine_truth>

<taxonomy>
Review's 11 move-quality labels, best to worst: brilliant · great · best · excellent · good · book · inaccuracy · mistake · miss · blunder · forced.
Use ONLY this label ("{label}") — do not translate it into another system.
</taxonomy>

<instructions>
Write in Russian.
</instructions>
</review_move_explain>"""


def test_the_label_of_the_move_is_named_as_the_screen_shows_it():
    note = rr.labels_note(_explain())
    assert "«excellent», is shown to the student as «Превосходный»" in note
    assert "excellent — «превосходный»" in note and "blunder — «зевок»" in note
    assert "never write the English label" in note and "Russian" in note
    kk = rr.labels_note(_explain("Kazakh (kz)", "blunder"))
    assert "«blunder», is shown to the student as «Дөрекі қате»" in kk and "Kazakh" in kk
    assert "is shown to the student as «Дөрекі қате»" in rr.labels_note(_explain("Kazakh (kk)", "blunder"))


def test_the_recap_gets_the_names_too_and_nothing_else_does():
    recap = "<game_recap>\n<locale>Write the entire recap in Russian (ru).</locale>\n<move_quality_tally>\nWhite: blunder 1\n</move_quality_tally>\n</game_recap>"
    note = rr.labels_note(recap)
    assert "blunder — «зевок»" in note and "is shown to the student as" not in note
    assert rr.labels_note(_explain("English (en)")) == ""              # the labels are English words
    assert rr.labels_note("Что значит excellent в обзоре?") == ""       # the student's own words
    assert rr.labels_note("<lesson>\n<locale>Write in Russian (ru).</locale>\n</lesson>") == ""
    assert rr.labels_note(None) == "" and rr.labels_note("") == ""


def test_the_names_are_the_sites_own_eleven():
    labels = "brilliant great best excellent good book inaccuracy mistake miss blunder forced".split()
    assert list(rr.LABELS["ru"]) == labels and list(rr.LABELS["kk"]) == labels
    assert (rr.LABELS["ru"]["excellent"], rr.LABELS["kk"]["excellent"]) == ("Превосходный", "Өте жақсы")


def test_the_note_reaches_the_model_beside_the_request_and_history_keeps_the_request(monkeypatch):
    from src import server

    seen = {}
    monkeypatch.setattr(server, "_create_agent", lambda **kw: seen.setdefault("agent", object()))
    monkeypatch.setattr(server, "load_user_profile", lambda user_id: None)

    class _Session:
        id, user_id, board_state = "s1", "u1", None

        def __init__(self):
            self.messages = []

        def set_board_state(self, fen):
            self.board_state = fen

        def add_message(self, role, content):
            self.messages.append(type("M", (), {"role": role, "content": content})())

    session = _Session()
    _, augmented = server._prepare_analysis_turn(session, "6k1/5p2/6p1/8/8/1q6/5PPP/5BK1 b - - 0 47", _explain())
    assert "is shown to the student as «Превосходный»" in augmented and augmented.rstrip().endswith("</review_move_explain>")
    assert session.messages[-1].content == _explain()                   # the note is this turn's only
    _, plain = server._prepare_analysis_turn(_Session(), "", "Какой здесь план?", "note of the page")
    assert plain == "note of the page\n\nКакой здесь план?"
