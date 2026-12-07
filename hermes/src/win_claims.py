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


def judge(sentence: str, wins: Optional[dict]) -> list[str]:
    """The issues of *sentence* about the winning first moves *wins* (see the module's text); [] when there are none."""
    if not sentence or not wins or not _CUE.search(sentence):
        return []
    try:
        from src.notation import russian_to_san

        text = russian_to_san(sentence.replace("ё", "е"))
    except Exception:  # noqa: BLE001
        text = sentence.replace("ё", "е")
    mentions = [(m.start("san"), m.end("san"), _norm(m["san"])) for m in _MOVE.finditer(text)]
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

    def _add(san: Optional[str], what: str) -> None:
        if san in wins and san not in seen:
            seen.add(san)
            issues.append(f"{san} wins here: the engine's line after it is {wins[san]}. Do not say it {what}; it is one "
                          f"of the winning moves — say so (it may differ from another winning move in speed or "
                          f"simplicity, never in the result).")

    for m in _DRAW.finditer(text):
        if _DENIED_BEFORE.search(text[:m.start()]) or _DENIED_AFTER.match(text[m.end():]):
            continue
        _add(_nearest(m.start()), "leads to a draw, does not win or gives nothing")
    for m in _BAD.finditer(text):
        if _NOT_BAD.search(text[:m.start()]):
            continue
        _add(_nearest(m.start()), "is a mistake")
    for start, _, san in mentions:
        if san in wins and _DONT.search(text[:start]):
            _add(san, "must not be played")
    return issues
