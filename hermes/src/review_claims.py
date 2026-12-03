"""A move of the game called a mistake — or bettered — against the engine's scan of that game (03.12).

The review tells the model its moments and the rule «a move of the game that is not listed is NOT a missed chance»
(src/review_moments.NOT_LISTED_RULE). The model still adds verdicts of its own — on the stand 03.12, the Opera Game:
«главная упущенная возможность белых — это 9.Bg5», «вместо 10.Nxb5 было спокойное 10.Bxf6!», «9...b5??». Each is a
claim the scan already answers: it holds every position's evaluation, so what a move of the game lost is known.

    table(pgn)            the game's moves with what each lost, read from the scan's cache only — never a search
    judge(sentence, pgn)  the issues of a sentence that calls a sound move of the game a mistake / a blunder / a missed
                          chance, or says another move was stronger there

Only what the wording decides (as the whole answer check: a right sentence is never stopped): the move is written
with its number («9...b5», «10.Nxb5») or carries «??», and the verdict stands right at it — «9...b5 — ошибка»,
«ошибка 9...b5», «упущенная возможность белых — это 9.Bg5», «вместо 10.Nxb5 сильнее было …». «7.Qb3 наказывает
ошибку чёрных» is about another move and is not read. An inaccuracy is the model's to tell («at most an inaccuracy»).

No engine is run here: a game whose scan is not in the cache has no table and nothing is judged.
"""

from __future__ import annotations

import collections
import io
import logging
import re
import threading
from typing import Optional

import chess
import chess.pgn

logger = logging.getLogger(__name__)

# What a move must have lost for the word to be true: the note's own «sound move» bar for any word of a mistake, the
# scan's moment bar for a blunder («none of them is the main mistake or a blunder», the review block's rule).
MISTAKE_PAWNS = 0.7
BLUNDER_PAWNS = 1.5

_SAN = (r"(?:[KQRBN][a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?|[a-h]x[a-h][1-8](?:=[QRBN])?|[a-h][1-8](?:=[QRBN])?|O-O-O|O-O)"
        r"[+#]?")
# «9...b5», «10. Nxb5», «9…b5??»; unnumbered only with the glyph: «b5??».
_NUMBERED = re.compile(r"(?<![\w.])(?P<n>\d{1,3})\s?(?P<dots>\.\.\.|…|\.)\s?(?P<san>" + _SAN + r")(?P<glyph>[!?]{0,2})")
_GLYPHED = re.compile(r"(?<![\w.])(?P<san>" + _SAN + r")(?P<glyph>\?\?)")

_W = r"(?<![а-яa-z])"
_E = r"(?![а-яa-z])"
_BLUNDER_ADJ = r"(?:груб\w+|решающ\w+|страшн\w+|ужасн\w+|роков\w+|проигрывающ\w+|decisive|losing|terrible|fatal|serious)"
_ADJ = (r"(?:(?:это|сам\w+|главн\w+|основн\w+|перв\w+|втор\w+|ключев\w+|серь[её]зн\w+|явн\w+|очевидн\w+|the|a|an|main|key|"
        + _BLUNDER_ADJ + r")\s+)*")
_BLUNDER_NOUN = r"(?:зевок|зевком|blunder)"
# The noun in the nominative or the instrumental only — the forms that name the move itself («9...b5 — ошибка»,
# «ошибкой было 9...b5»). «7.Qb3 наказывает ошибку», «из-за ошибки чёрных 10.Nxb5 выигрывает» are about another move.
_MISTAKE_NOUN = (r"(?:ошибка|ошибкой|промах|промахом|просч[её]т|просч[её]том|упущение|упущением|"
                 r"упущенн(?:ая|ой)\s+возможност(?:ь|ью)|упущенн(?:ый|ым)\s+шанс(?:ом)?|mistake|error|"
                 r"missed\s+(?:chance|opportunity|win))")
_NOUN = r"(?P<adj>" + _ADJ + r")(?P<noun>" + _BLUNDER_NOUN + "|" + _MISTAKE_NOUN + ")"
_SIDE = (r"(?:\s+(?:белых|ч[её]рных|соперника|противника|твоя|твоей|твоим|тво[её]|ваша|вашей|white's|black's|of\s+white|"
         r"of\s+black|for\s+white|for\s+black))?")
_LINK = (r"(?:это|был[ао]?|стал[ао]?|оказал[ао]сь|оказался|является|was|is|turned\s+out\s+to\s+be)")
_FILL = r"(?:(?:уже|вс[её]-таки|как\s+раз|именно|ход|ходом|the\s+move)\s+)*"
_MOVE = "\x00(?P<i>\\d+)\x00"  # a game-move mention, replaced in the text before the frames are read
# «9...b5 — ошибка», «9.Bg5 была ошибкой», «9...b5 — это грубая ошибка». A dash, a colon or a linking verb is
# required: «после 10.Nxb5 ошибка чёрных стала очевидна» is not «10.Nxb5 — ошибка».
_AFTER = re.compile(_MOVE + r"(?:\s*[—–:-]\s*(?:" + _LINK + r"\s+)?|\s+" + _LINK + r"\s+)" + _FILL + _NOUN + _E, re.IGNORECASE)
# «ошибка 9...b5», «главная упущенная возможность белых — это 9.Bg5», «ошибкой чёрных стал ход 9...b5»
_BEFORE = re.compile(_W + _NOUN + _SIDE + r"(?:\s*[—–:-]\s*|\s+)(?:" + _LINK + r"\s+)?" + _FILL + _MOVE, re.IGNORECASE)
_NEGATED = re.compile(r"(?<![а-яa-z])(?:не|нет|ни|вовсе\s+не|отнюдь\s+не|нельзя\s+назвать|not|no|never|hardly|isn't|wasn't)\s+"
                      r"(?:[а-яa-z]+\s+){0,2}$", re.IGNORECASE)
# «вместо 10.Nxb5 сильнее было …», «вместо жертвы коня 10.Nxb5 у белых было 10.Bxf6!», «лучше было 10.Bxf6, чем
# 10.Nxb5», "instead of 10.Nxb5 … was stronger"
_INSTEAD = re.compile(r"(?:вместо|instead\s+of)\s+(?:(?:хода|жертвы|взятия|размена|рокировки|выпада|шаха|отступления|удара|"
                      r"the\s+move|the\s+sacrifice|the\s+capture)\s+(?:(?:коня|слона|ладьи|ферзя|пешки|короля|качества|"
                      r"на\s+[a-h][1-8])\s+)?)?" + _MOVE, re.IGNORECASE)
_THAN = re.compile(r"(?:чем|нежели|than)\s+(?:ход\s+|сыгранн\w+\s+|в\s+партии\s+|the\s+game's\s+)?" + _MOVE, re.IGNORECASE)
_BETTER = re.compile(_W + r"(?:сильнее|лучше|точнее|над[её]жнее|быстрее|правильнее|чище|следовало|стоило|надо\s+было|"
                     r"нужно\s+было|лучшие\s+шансы|больше\s+шансов|stronger|better|more\s+accurate|more\s+precise|"
                     r"should\s+have|faster|cleaner)" + _E, re.IGNORECASE)
# The sentence weighs the two itself («…, но ход Морфи лучше», «ничуть не сильнее», «так же хорошо»): not read.
_NOT_BETTER = re.compile(_W + r"(?:не|ничуть\s+не|нисколько\s+не|not|no)\s+(?:[а-яa-z]+\s+)?(?:сильнее|лучше|точнее|хуже|слабее|"
                         r"stronger|better|worse)" + _E + "|" + _W + r"(?:но|однако|хотя|зато|так\s+же|столь\s+же|равн\w+|"
                         r"одинаков\w+|but|however|though|equally|as\s+good)" + _E, re.IGNORECASE)
_CUE = re.compile(r"\?\?|ошибк|зев|промах|просч[её]т|упущ|вместо|чем|нежели|mistake|blunder|error|missed|instead|than",
                  re.IGNORECASE)

_tables: "collections.OrderedDict" = collections.OrderedDict()
_tables_lock = threading.Lock()
_TABLES_MAX = 64


def _norm(san: str) -> str:
    return re.sub(r"[+#!?]", "", san or "").replace("0-0-0", "O-O-O").replace("0-0", "O-O")


def table(pgn: Optional[str]) -> Optional[list]:
    """The game's moves with what each lost by the scan: [{'ply', 'number', 'white', 'san', 'loss', 'fen', 'uci',
    'best'}] — from the cache of the review's scan only. None when the game does not parse or a position of it has not
    been scanned (nothing is searched here: the answer check never waits for the engine)."""
    if not pgn or not pgn.strip():
        return None
    with _tables_lock:
        if pgn in _tables:
            _tables.move_to_end(pgn)
            return _tables[pgn]
    try:
        from src.tools import critical_moments as cm

        game = chess.pgn.read_game(io.StringIO(pgn))
        if game is None:
            return None
        board = game.board()
        rows, evals = [], []
        for move in game.mainline_moves():
            if move not in board.legal_moves:
                break
            rows.append({"ply": len(rows) + 1, "number": board.fullmove_number, "white": board.turn == chess.WHITE,
                         "san": board.san(move), "uci": move.uci(), "fen": board.fen(), "board": board.copy(stack=False)})
            board.push(move)
        if not rows:
            return None
        positions = [r["board"] for r in rows] + [board.copy(stack=False)]
        for b in positions:
            if b.is_checkmate():
                evals.append(((-cm.MATE_SCORE if b.turn == chess.WHITE else cm.MATE_SCORE), []))
            elif b.is_stalemate() or b.is_insufficient_material():
                evals.append((0.0, []))
            else:
                hit = cm._cached_eval(b.fen())
                if hit is None:
                    return None  # not scanned (yet): no table, and nothing kept — the next sentence may have it
                evals.append(cm._as_scan(b, hit))
        for i, row in enumerate(rows):
            mover = chess.WHITE if row["white"] else chess.BLACK
            loss = cm._for_mover(evals[i][0], mover) - cm._for_mover(evals[i + 1][0], mover)
            line = cm._san_line(row["board"], evals[i][1], 1)
            row["best"] = line[0] if line else None
            if row["best"] == row["san"]:
                loss = 0.0  # the engine's own choice is never the mistake (the scan's rule)
            row["loss"] = max(0.0, loss)
            del row["board"]
    except Exception:  # noqa: BLE001 — no table, no judging
        logger.debug("review claims: table failed", exc_info=True)
        return None
    with _tables_lock:
        _tables[pgn] = rows
        while len(_tables) > _TABLES_MAX:
            _tables.popitem(last=False)
    return rows


def clear() -> None:
    with _tables_lock:
        _tables.clear()


def _lost(row: dict) -> float:
    """What the move lost: a deeper check of it, when one was made (critical_moments._verdicts — the review's own
    checks, an idea compared with the game's move), over the scan's figure."""
    loss = row["loss"]
    try:
        from src.tools import critical_moments as cm

        with cm._verdicts_lock:
            found = [(k[2], v) for k, v in cm._verdicts.items() if k[0] == row["fen"] and k[1] == row["uci"]]
        if found:
            best_uci = None
            if row.get("best"):
                try:
                    best_uci = chess.Board(row["fen"]).parse_san(row["best"]).uci()
                except ValueError:
                    best_uci = None
            deeper = max(v for _, v in found)
            against_best = next((v for u, v in found if u == best_uci), None)
            loss = max(against_best if against_best is not None else loss, deeper)
    except Exception:  # noqa: BLE001
        logger.debug("review claims: verdict lookup failed", exc_info=True)
    return max(0.0, loss)


def _mentions(text: str, rows: list) -> list:
    """The game's moves written in *text*: [(start, end, row, glyph)] — by number and move, by a number one off when
    the move is the only such move of that side («на 8... b5» for 9...b5), or unnumbered with «??» when the game has
    one such move."""
    out, taken = [], []
    by_ply = {(r["number"], r["white"]): r for r in rows}
    for m in _NUMBERED.finditer(text):
        white = m["dots"] == "."
        san = _norm(m["san"])
        row = by_ply.get((int(m["n"]), white))
        if row is None or _norm(row["san"]) != san:
            same = [r for r in rows if r["white"] == white and _norm(r["san"]) == san]
            row = same[0] if len(same) == 1 and abs(same[0]["number"] - int(m["n"])) <= 1 else None
        if row is not None:
            out.append((m.start(), m.end(), row, m["glyph"] or ""))
        taken.append((m.start(), m.end()))
    for m in _GLYPHED.finditer(text):
        if any(a <= m.start() < b for a, b in taken):
            continue
        same = [r for r in rows if _norm(r["san"]) == _norm(m["san"])]
        if len(same) == 1:
            out.append((m.start(), m.end(), same[0], m["glyph"]))
    return sorted(out, key=lambda x: x[0])


def _label(row: dict) -> str:
    return f"{row['number']}{'.' if row['white'] else '...'}{row['san']}"


def _issue(row: dict, lost: float, what: str) -> str:
    if lost < MISTAKE_PAWNS:
        return (f"{_label(row)} is a move of the game, and the engine's scan of the game found it sound (it gave up "
                f"about {lost:.1f} pawns): {what}. Say it was a good move, or leave it out — and do not name another "
                f"move as stronger there.")
    return (f"{_label(row)} is a move of the game that gave up about {lost:.1f} pawns by the engine's scan — under the "
            f"{BLUNDER_PAWNS} of a blunder, and it is not among the review's moments: {what}. Call it an inaccuracy "
            f"at most, without «??».")


def judge(sentence: str, pgn: Optional[str]) -> list[str]:
    """The issues of *sentence* about the game *pgn* (see the module's text); [] when nothing is wrong, the sentence
    names no move of the game, or the game's scan is not in the cache."""
    if not sentence or not pgn or not _CUE.search(sentence):
        return []
    try:
        from src.notation import russian_to_san

        text = russian_to_san(sentence.replace("ё", "е"))
    except Exception:  # noqa: BLE001
        text = sentence.replace("ё", "е")
    rows = table(pgn)
    if not rows:
        return []
    found = _mentions(text, rows)
    if not found:
        return []
    issues, seen = [], set()

    def _add(row, bar, what):
        lost = _lost(row)
        if lost < bar and row["ply"] not in seen:
            seen.add(row["ply"])
            issues.append(_issue(row, lost, what))

    # «9...b5??»
    for _, _, row, glyph in found:
        if glyph == "??":
            _add(row, BLUNDER_PAWNS, "it is not a blunder («??»)")
    # the frames are read on the text with each mention as one token
    marked, at = "", 0
    for i, (start, end, _, _) in enumerate(found):
        marked += text[at:start] + f"\x00{i}\x00"
        at = end
    marked += text[at:]
    for frame in (_AFTER, _BEFORE):
        for m in frame.finditer(marked):
            row = found[int(m["i"])][2]
            if _NEGATED.search(marked[:m.start("adj")]) or _NEGATED.search(marked[:m.start()]):
                continue
            blunder = bool(re.match(_BLUNDER_NOUN, m["noun"], re.IGNORECASE)
                           or re.search(_BLUNDER_ADJ, m["adj"] or "", re.IGNORECASE))
            _add(row, BLUNDER_PAWNS if blunder else MISTAKE_PAWNS,
                 "it is not a blunder" if blunder else "it is not a mistake or a missed chance")
    # «вместо 10.Nxb5 сильнее было 10.Bxf6», «лучше было 10.Bxf6, чем 10.Nxb5», «вместо 10.Nxb5 было 10.Bxf6!»
    if not _NOT_BETTER.search(marked):
        better = bool(_BETTER.search(marked))
        for frame in (_INSTEAD, _THAN):
            for m in frame.finditer(marked):
                row = found[int(m["i"])][2]
                if better or (frame is _INSTEAD and _praised_other(text, row)):
                    _add(row, MISTAKE_PAWNS, "no other move was stronger, better or more precise there")
    return issues


def _praised_other(text: str, row: dict) -> bool:
    """Another move written for the same move number with «!» — «вместо 10.Nxb5 у белых было 10.Bxf6!»."""
    for m in _NUMBERED.finditer(text):
        if (int(m["n"]) == row["number"] and (m["dots"] == ".") == row["white"] and _norm(m["san"]) != _norm(row["san"])
                and m["glyph"] in ("!", "!!")):
            return True
    return False
