"""A side of a game that is not the student's — or not known to be — told as theirs (08.12).

When the server has decided that the game the turn is about is someone else's, or that nothing tells whether the
student played it (src/board_game_owner.py, src/game_owner.py), the model is told to name its sides by colour and by
the players. It still wrote «ход ладьёй позволил тебе зацепиться за шансы», «ты забрал пешку», «твой король»,
«неточность соперника» (stand 08.12, the same turn's block in hand). Such a sentence gives the student a side the
server does not know: it is not shown, and the rest is rewritten with the side note of src/server._student_side_note.

Judged by the words alone, narrowly — what is said TO the student stays: «хочешь, разберём…», «посмотри на 23-й
ход», «как ты думаешь», «ждут тебя на карточке», «в своих партиях следи за…», «тебе стоит запомнить», «у тебя есть
вопросы?». Only a side's pieces, moves and chances given to «ты» are stopped:

* a possessive with a thing of the game — «твой ферзь», «твоя позиция», «твоего соперника», "your king", «сенің патшаң»;
* «ты» with a move told as done — «ты забрал», «ты не заметил», "you played", "you could have";
* «у тебя» with what a side has — «у тебя лишняя пешка», «у тебя перевес» (not «у тебя есть вопросы»);
* «тебе / тебя» as the side a move acts on — «позволил тебе», «поставили тебе мат», «тебе следовало»;
* «соперник» alone, the student's opponent — not «соперники» (both players), not «его соперник», «соперник Морфи».

The word lists are a deliberate compromise (as everywhere in the check): a form not listed is let through.
"""

from __future__ import annotations

import re
from typing import Optional

_B, _E = r"(?<![\w-])", r"(?![\w-])"
_YOUR_RU = r"тво(?:й|я|е|ё|и|его|ей|ему|им|их|ю|ими|ем|ём)"
# a thing of the game a side has: its pieces, its moves, its chances
_THING_RU = (r"(?:корол|ферз|лад[ьеи]|слон|кон[ьяюеёи]|пешк|пешек|фигур|позици|ошибк|зев|"
             r"промах|просч[её]т|неточност|атак|защит|оборон|перевес|преимуществ|инициатив|материал|лагер|"
             r"фланг|центр|рокировк|шанс|соперник|противник|оппонент|партн[её]р|проходн|связк|угроз|жертв|размен|"
             r"цейтнот|дебют|эндшпил|контригр|армия|войск|компенсаци)")
_POSSESSIVE_RU = re.compile(_B + _YOUR_RU + r"\s+(?:[\w-]+\s+){0,2}?" + _THING_RU, re.IGNORECASE)
# a move told as done by «ты» (a past form), with at most a word or «не» between
_DID_RU = (r"(?:сыграл|пош[её]л|пошл|ходил|сходил|взял|забрал|побил|съел|отдал|зевнул|прозевал|пропустил|упустил|"
           r"позволил|допустил|потерял|выиграл|проиграл|получил|поставил|разменял|пожертвовал|рокировал|рокировался|"
           r"мог(?:ла)?" + _E + r"|должен|должна|заметил|ошибся|ошиблась|просчитался|сделал|выбрал|вывел|развил|"
           r"напал|атаковал|защитил|оставил|подставил|сдал|упростил|перев[её]л|отступил|увел|увёл|прорвал|добился|"
           r"сохранил|удержал|реализовал|довел|довёл|победил|играл|начал|продолжил|ответил|решил)")
_YOU_DID_RU = re.compile(_B + r"ты\s+(?:(?:не|уже|сам\w*|тут|здесь|сразу|просто|вс[её]|зря|верно|правильно|точно|хорошо|"
                         r"неудачно|ошибочно|слишком|рано|поздно)\s+){0,2}" + _DID_RU, re.IGNORECASE)
# «у тебя» with what a side has — anything but the student's questions and wishes
_AT_YOU_RU = re.compile(_B + r"у\s+тебя" + _E + r"(?!\s+(?:есть\s+|будут\s+|остались\s+|появятся\s+|возникнут\s+)?(?:ещ[её]\s+)?"
                        r"(?:вопрос|желани|время|минут|получ))", re.IGNORECASE)
# «тебе / тебя» as the side a move acts on
_TO_YOU_RU = re.compile(
    _B + r"(?:позвол\w+|дал[аои]?|да[её]т|дают|остав\w+|постав\w+|объяв\w+|стоил\w*|прин[её]с\w*|обош[её]л\w*|помеша\w+|"
    r"помог\w*|грози\w+|угрожа\w+|атаку\w+|против|мат|шах)\s+(?:[\w-]+\s+){0,1}?теб[яе]" + _E
    + r"|" + _B + r"тебе\s+(?:[\w-]+\s+){0,1}?(?:следовало|стоило|нужно\s+было|надо\s+было|пришлось|удалось|"
    r"поставили|объявили|не\s+хватило|хватило)" + _E
    + r"|" + _B + r"тебя\s+(?:[\w-]+\s+){0,1}?(?:атак\w+|матуют|заматовали|переиграл\w*|обыграл\w*|наказал\w*)",
    re.IGNORECASE)
# «соперник» alone is the student's opponent; both players («соперники»), a named player's («его соперник»,
# «соперник Морфи», «соперник белых») are not
_OPPONENT_RU = re.compile(
    r"(?<!его\s)(?<!её\s)(?<!ее\s)(?<!их\s)(?<!своего\s)(?<!своему\s)(?<!своим\s)(?<!свой\s)(?<!своём\s)(?<!своем\s)"
    + _B + r"(?:соперник|противник|оппонент)(?:а|у|ом|е)?" + _E
    + r"(?!\s+(?:бел\w+|ч[её]рн\w+|(?-i:[А-ЯЁA-Z])[\w-]+))", re.IGNORECASE)
_THING_EN = (r"(?:king|queen|rook|bishop|knight|pawn|piece|position|mistake|blunder|error|inaccuracy|attack|"
             r"defen[cs]e|advantage|edge|initiative|material|side|kingside|queenside|cent(?:er|re)|castl|chance|"
             r"opponent|army|camp|sacrifice|threat|pin|opening|endgame|counterplay|compensation)")
_YOUR_EN = re.compile(r"\byours?\s+(?:[\w-]+\s+){0,2}?" + _THING_EN, re.IGNORECASE)
_YOU_DID_EN = re.compile(
    r"\byou\s+(?:(?:then|just|also|simply|never|already|quickly|wrongly|rightly|correctly|still)\s+){0,2}"
    r"(?:played|took|captured|recaptured|lost|won|gave|missed|blundered|allowed|let|could(?:n'?t)?\s+have|should(?:n'?t)?"
    r"\s+have|had|were|moved|castled|sacrificed|traded|exchanged|left|hung|dropped|got|went|chose|pushed|attacked|"
    r"defended|overlooked|failed|kept|held|converted|resigned|retreated|developed|opened|grabbed|found|didn'?t|did\s+not)\b",
    re.IGNORECASE)
_TO_YOU_EN = re.compile(r"\b(?:allow(?:s|ed|ing)?|let(?:s|ting)?|g[ai]ve(?:s|n)?|cost(?:s)?|left|leaves|against|mated?|"
                        r"checkmated?|forc(?:es|ed))\s+you\b", re.IGNORECASE)
_YOUR_KK = re.compile(_B + r"сенің\s+(?:[\w-]+\s+){0,2}?(?:патша|уәзір|ферзь|тура|ладья|піл|ат|пешка|сарбаз|фигура|"
                      r"позиция|жүріс|қате|шабуыл|қорғаныс|қарсылас|жоспар|артықшылы)", re.IGNORECASE)
# what is said of the student's OTHER games, or as general advice, is theirs to hear
_OTHER_GAMES = re.compile(
    r"в\s+(?:сво|тво)\w+\s+(?:[\w-]+\s+){0,2}?(?:парти|игр)|в\s+следующ\w+\s+(?:парти|раз)|на\s+будущее|"
    r"in\s+your\s+(?:own\s+|next\s+|future\s+)?games?|next\s+time|өз\s+ойын", re.IGNORECASE)

# The coach's own question about the side — «Кстати, ты сам играл в этой партии? За кого?» — gives no side.
_ASKS_SIDE = re.compile(
    r"(?:за\s+кого|как(?:ой|ими|им)\s+(?:сторон|цвет|фигур)\w*|бел\w+\s+или\s+ч[её]рн\w+|ч[её]рн\w+\s+или\s+бел\w+|"
    r"ты\s+(?:сам\w*\s+)?играл\w*\s+(?:в\s+)?(?:эт\w+\s+)?парти\w*|which\s+side|white\s+or\s+black|black\s+or\s+white|"
    r"did\s+you\s+play\s+(?:in\s+)?(?:this|that|the)\s+game|was\s+(?:this|that|it)\s+your\s+(?:own\s+)?game|"
    r"қай\s+жақ\w*|ақпен\s+бе|қарамен\s+бе)", re.IGNORECASE)

ISSUE_NEUTRAL = ("it is not known whether the student played this game, or which side: no side of it is «ты», «твой», "
                 "«у тебя», «соперник», \"you\", \"your\" — name the side by its colour or the player's name")
ISSUE_FOREIGN = ("this game is not the student's own: no side of it is «ты», «твой», «у тебя», «соперник», \"you\", "
                 "\"your\" — name the side by its colour or the player's name")


def gives_a_side(sentence: str) -> Optional[str]:
    """The words of *sentence* that give the student a side of the game, or None."""
    text = " ".join((sentence or "").split())
    if not text or _OTHER_GAMES.search(text):
        return None
    if text.rstrip(" »\"'”)*_").endswith("?") and _ASKS_SIDE.search(text):
        return None
    for rx in (_POSSESSIVE_RU, _YOU_DID_RU, _AT_YOU_RU, _TO_YOU_RU, _OPPONENT_RU, _YOUR_EN, _YOU_DID_EN, _TO_YOU_EN,
               _YOUR_KK):
        m = rx.search(text)
        if m:
            return m.group(0)
    return None


def judge(sentence: str, game: Optional[dict]) -> list:
    """The issues of *sentence* when the turn's game is *game* — {"foreign": bool, …}, the server's decision that no
    side of it is the student's (None: decided otherwise, nothing judged)."""
    if not game:
        return []
    words = gives_a_side(sentence)
    if not words:
        return []
    return [f"«{words}» — " + (ISSUE_FOREIGN if game.get("foreign") else ISSUE_NEUTRAL)]
