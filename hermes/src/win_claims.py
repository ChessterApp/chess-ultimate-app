"""A winning move told as a draw, as not winning, or as a move not to play (07.12).

The engine's lines for the position of the turn are given to the model with their verdicts («Best: a8=Q+ (mate in 10
for White) … Also: Ke2 (mate in 10 for White), Kf2 (mate in 10 for White) … tablebase: WHITE WINS») — and on the stand
the coach still told the student «если сразу a8=Q+, король чёрных успеет подойти, и у белых останется лишь ничья»,
«не играй сразу a8=Q+», «это ещё не победа». Which first moves win is known exactly, from the very lines of the turn:

    winning_firsts(note)     {move: its line's verdict} for the first moves of the engine's lines that are decisive
                             for the side to move — a forced mate, or DECIDED pawns and more;
    judge(sentence, wins)    the issues of a sentence that names one of them and says it draws, does not win, gives
                             nothing, is a mistake, or must not be played.

No search is made here: the lines are the ones the turn already has. Only what the wording decides — the verdict is
bound to the move nearest to it in the sentence, and a denied one («это не ничья») is not a claim.

Two more readings (08.12 — «а почему это проверка не может словить?»):

* the verdict in the sentence AFTER the move: «Можно сыграть a8=Q+. После шаха чёрный король успевает подойти, и
  может возникнуть ничья.» — the move the sentence before named alone (``named_alone``) is what a draw told next is
  about, unless that sentence names a move or a square of its own or sets a condition («если потом поставить ферзя
  на c7, будет пат» is about another move);
* the win itself denied with no move named: «белым здесь не выиграть», «выиграть тут нельзя» — false whenever a
  line of the turn wins for that side (a sentence about the OTHER side — «чёрным не выиграть» — is true).
"""

from __future__ import annotations

import re
from typing import Optional

# An evaluation this large for the side to move is a won game (src/hypothetical.DECIDED).
DECIDED = 5.0

_SAN = (r"(?:[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8](?:=[QRBN])?|[a-h][1-8](?:=[QRBN])?|O-O-O|O-O)[+#]?")
_MOVE = re.compile(r"(?<![\w=])(?:\d{1,3}\s?(?:\.\.\.|…|\.)\s?)?(?P<san>" + _SAN + r")(?![\w=])")
_W = r"(?<![а-яa-z])"
_E = r"(?![а-яa-z])"
_DRAW = re.compile(
    _W + r"(?:ничь(?:я|ей|ю|и)|вничью|ничейн\w+|пат(?:а|у|ом|ов)?|draw(?:n|s|ish)?|stalemates?"
    r"|не\s+выигрыва(?:ет|ют|ешь)|не\s+выигра(?:ет|ешь|ть)|не\s+побежда(?:ет|ют|ешь)|ещ[её]\s+не\s+(?:победа|выигрыш)"
    r"|упуска(?:ет|ешь|ют)\s+(?:победу|выигрыш)|упустишь\s+(?:победу|выигрыш)|ничего\s+не\s+да[её]т"
    r"|не\s+да[её]т\s+(?:победы|выигрыша)|throws?\s+(?:away\s+)?the\s+win|does(?:n't|\s+not)\s+win"
    r"|not\s+(?:yet\s+)?(?:a\s+)?win(?:ning)?|gives?\s+nothing)" + _E, re.IGNORECASE)
_BAD = re.compile(_W + r"(?:ошибк(?:а|ой|у)|зевок|зевком|преждевременн\w+|mistake|blunder|premature)" + _E, re.IGNORECASE)
_DONT = re.compile(
    _W + r"(?:не\s+играй|не\s+ходи|нельзя\s+играть|нельзя\s+ходить|не\s+надо\s+играть|don't\s+play|do\s+not\s+play)"
    r"\s+(?:(?:сразу|пока|здесь|тут|сейчас|right\s+away|yet|here)\s+)?$", re.IGNORECASE)
# The verdict denied («это не ничья», «ничьей здесь нет», «избежать ничьей»): not a claim.
_DENIED_BEFORE = re.compile(_W + r"(?:не|нет|без|избежа\w+|избега\w+|вместо|not|no|never|avoid\w*)\s+(?:[а-яa-z]+\s+){0,1}$",
                            re.IGNORECASE)
_DENIED_AFTER = re.compile(r"^\s+(?:(?:здесь|тут|уже|больше|there\s+is)\s+)?(?:нет|не\s+будет|не\s+получится|не\s+выйдет)" + _E,
                           re.IGNORECASE)
# «не ошибка», «не зевок»
_NOT_BAD = re.compile(_W + r"(?:не|not|no)\s+(?:[а-яa-z]+\s+){0,1}$", re.IGNORECASE)
_CUE = re.compile(r"ничь|ничей|вничью|пат|draw|stalemate|выигр|побед|побежд|ничего\s+не\s+да|ошибк|зев|преждевремен|не\s+играй"
                  r"|не\s+ходи|нельзя|не\s+надо|win|mistake|blunder|premature|nothing|don't|do\s+not", re.IGNORECASE)


_BARE = re.compile(r"^[a-h][1-8]$")
# a piece told to go to a square: the verdict after it is that placement's
_PLACES = re.compile(_W + r"(?:став\w+|постав\w+|пойд\w+|пойти|сыгра\w+|ход\w+|уйд\w+|отвед\w+|put\w*|plac\w+|play\w*|mov\w+|go(?:es)?)" + _E,
                     re.IGNORECASE)
_SQUARE = re.compile(r"(?<![a-z0-9=])[a-h][1-8](?![0-9a-z])")
_CONDITION = re.compile(_W + r"(?:если|коли|когда|пока|вдруг|(?:только|лишь)\s+при|при\s+(?:[а-я]+\s+)?ошибк\w+|в\s+случае"
                        r"|if|unless|when|in\s+case|only\s+(?:if|after|with))" + _E, re.IGNORECASE)
# The win denied outright (not «ещё не победа» — "not won yet" is a coach's fair word for a game still to be played).
_CANT_WIN = re.compile(
    _W + r"(?:не\s+выиграть|выиграть\s+(?:здесь\s+|тут\s+|уже\s+)?(?:нельзя|невозможно|не\s+получится|не\s+удастся|не\s+выйдет)"
    r"|(?:нельзя|невозможно|не\s+получится|не\s+удастся)\s+выиграть|выигрыша\s+(?:здесь\s+|тут\s+)?нет|нет\s+выигрыша"
    r"|can(?:not|'t)\s+win|no\s+way\s+to\s+win|there\s+is\s+no\s+win)" + _E, re.IGNORECASE)
_SIDE_WORD = {"White": re.compile(_W + r"(?:бел\w+|white)" + _E, re.IGNORECASE),
              "Black": re.compile(_W + r"(?:ч[её]рн\w+|black)" + _E, re.IGNORECASE)}


def winning_side(wins: Optional[dict]) -> Optional[str]:
    """"White" / "Black": whose win the verdicts of *wins* are."""
    for verdict in (wins or {}).values():
        text = str(verdict)
        if text.startswith("mate"):
            return "White" if text.endswith("White") else "Black"
        try:
            return "White" if float(text) > 0 else "Black"
        except ValueError:
            continue
    return None


def _to_san(sentence: str) -> str:
    try:
        from src.notation import russian_to_san

        return russian_to_san(sentence.replace("ё", "е"))
    except Exception:  # noqa: BLE001
        return sentence.replace("ё", "е")


def named_alone(sentence: str, wins: Optional[dict]) -> Optional[str]:
    """The winning first move *sentence* names when it names no other move — what a verdict in the next sentence
    («Тогда будет ничья.») is about. None otherwise."""
    if not sentence or not wins:
        return None
    named = {_norm(m["san"]) for m in _MOVE.finditer(_to_san(sentence))}
    return next(iter(named)) if len(named) == 1 and next(iter(named)) in wins else None


def _norm(san: str) -> str:
    return re.sub(r"[+#!?]", "", san or "").replace("0-0-0", "O-O-O").replace("0-0", "O-O")


def winning_firsts(note: Optional[dict]) -> dict:
    """{first move: «mate in 10 for White» / «+7.3»} for the engine lines of *note* (src/voice_engine_note.engine_note)
    that are decisive for the side to move; {} when there are none."""
    out: dict = {}
    try:
        fen = (note or {}).get("fen") or ""
        white = fen.split()[1] != "b" if len(fen.split()) > 1 else True
        mover = "White" if white else "Black"
        for line in (note or {}).get("lines") or []:
            moves = line.get("moves")
            moves = moves if isinstance(moves, list) else str(moves or "").split()
            verdict = str(line.get("eval") or "").strip()
            if not moves or not verdict:
                continue
            if verdict.startswith("mate"):
                won = verdict.endswith(mover)
            else:
                try:
                    value = float(verdict)
                except ValueError:
                    continue
                won = value >= DECIDED if white else value <= -DECIDED
            if won:
                out.setdefault(_norm(moves[0]), verdict)
    except Exception:  # noqa: BLE001 — no table, no judging
        return {}
    return out


def _no_move_issues(text: str, wins: dict, previous: Optional[str]) -> list[str]:
    """A sentence that names no move: the draw told of the move the sentence before named, and the win denied."""
    issues = []
    plain = not _SQUARE.search(text) and not _CONDITION.search(text)
    if previous in wins and plain:
        for m in _DRAW.finditer(text):
            if _DENIED_BEFORE.search(text[:m.start()]) or _DENIED_AFTER.match(text[m.end():]):
                continue
            issues.append(f"{previous} (the move the sentence before named) wins here: the engine's line after it is "
                          f"{wins[previous]}. Do not say a draw comes of it or that it does not win; say it wins.")
            break
    if not issues:
        side = winning_side(wins)
        other = "Black" if side == "White" else "White"
        m = _CANT_WIN.search(text)
        if (m and side and not _SIDE_WORD[other].search(text) and not _CONDITION.search(text)
                and not _DENIED_BEFORE.search(text[:m.start()])):
            move, verdict = next(iter(wins.items()))
            issues.append(f"{side} wins this position: the engine's line {move} is {verdict}. Do not say {side} cannot "
                          f"win or that there is no win here.")
    return issues


def judge(sentence: str, wins: Optional[dict], previous: Optional[str] = None) -> list[str]:
    """The issues of *sentence* about the winning first moves *wins* (see the module's text); [] when there are none.
    *previous*: the winning move the sentence before named alone (``named_alone``)."""
    if not sentence or not wins or not _CUE.search(sentence):
        return []
    text = _to_san(sentence)
    # A bare square is a move only when it is written as one — numbered («1.e4») or one of the winning moves: «король
    # на e8», «пешка на a7» are where things stand. Read as moves, they took the verdict away from the move it was
    # about: «если 1.a8=Q+, чёрный король на e8 не мешает, …, и получится ничья» went out (stand 08.12).
    mentions = [(m.start("san"), m.end("san"), _norm(m["san"])) for m in _MOVE.finditer(text)
                if not _BARE.match(_norm(m["san"])) or _norm(m["san"]) in wins or m.group(0)[:1].isdigit()]
    if not mentions:
        return _no_move_issues(text, wins, previous)
    if not any(san in wins for _, _, san in mentions):
        return []
    issues, seen = [], set()

    def _nearest(at: int) -> Optional[str]:
        """The move the verdict at *at* is about: the nearest one written before it, else the nearest after it."""
        before = [m for m in mentions if m[1] <= at]
        if before:
            return before[-1][2]
        after = [m for m in mentions if m[0] >= at]
        return after[0][2] if after else None

    def _told_of(at: int, end: int, stalemate: bool) -> Optional[str]:
        """The move the verdict at *at* is about, or None when what stands between them makes it another move's: a
        stalemate is always a particular placement's («после a8=Q+ не ставь ферзя на c7 — пат»), and so is any
        verdict after a piece is told to go to a square of its own («…если поставить ферзя на c7, будет ничья»)."""
        san = _nearest(at)
        if san not in wins:
            return san
        before = [m for m in mentions if m[1] <= at]
        span = text[before[-1][1]:at] if before else text[end:next(m[0] for m in mentions if m[0] >= at)]
        squares = list(_SQUARE.finditer(span))
        if squares and (stalemate or any(_PLACES.search(span[:sq.start()][-40:]) for sq in squares)):
            return None
        return san

    def _add(san: Optional[str], what: str) -> None:
        if san in wins and san not in seen:
            seen.add(san)
            issues.append(f"{san} wins here: the engine's line after it is {wins[san]}. Do not say it {what}; it is one "
                          f"of the winning moves — say so (it may differ from another winning move in speed or "
                          f"simplicity, never in the result).")

    for m in _DRAW.finditer(text):
        if _DENIED_BEFORE.search(text[:m.start()]) or _DENIED_AFTER.match(text[m.end():]):
            continue
        stalemate = bool(re.match(r"пат|stalemate", m.group(0), re.IGNORECASE))
        _add(_told_of(m.start(), m.end(), stalemate), "leads to a draw, does not win or gives nothing")
    for m in _BAD.finditer(text):
        if _NOT_BAD.search(text[:m.start()]):
            continue
        _add(_nearest(m.start()), "is a mistake")
    for start, _, san in mentions:
        if san in wins and _DONT.search(text[:start]):
            _add(san, "must not be played")
    return issues
