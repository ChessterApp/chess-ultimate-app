"""An open line that is not on the board (tester 09.12).

«После 5...Лxb8 ты разменял слона на коня и позволил чёрной ладье занять открытую линию» — said in the review of a
game where pawns stood on b2 and b7, and on every other file too. ``answer_check_rules._file_issues`` judges a file
named by its letter, and only when the student asked about files or the sentence says «сейчас»; a review tells the
same thing after a move of the game and with no letter at all. A child remembers the word by such a sentence.

The same game on the stand (09.12): six reviews out of ten said it, in other words each time — «подарил сопернику
полуоткрытую линию «b» для ладьи», «подарил ладье чёрных открытую линию «b»», «открытую линию для ладьи».

What is judged here, by the board alone (no search):
  * an open (half-open) line with no letter — false when the board the sentence is about has no such file at all;
    and, when a rook or a queen is told to have taken it by the very move the sentence wrote, when the file the piece
    came to is not one;
  * a line named by its letter: called open in a sentence that wrote a move — on the board after that move; else, and
    for a half-open one — false when the file was so in no position of the turn's games.
  * a line told as opened by a verb («открыл сопернику линию «b»», «линия b открылась», «вскрыл линию») — false
    when pawns of both sides stood on it in every one of those positions: a line opens when a pawn leaves it. The
    rewrite of «открытая линия» said exactly this on the stand, until it was judged too.

The board the sentence is about is the one after the move it wrote: the move of the game's record when it is written
with its number («после 11...Re8» is the 22nd half-move, though Re8 was legal on a dozen boards before), every place
of the record that has the move when it is not, else the board the answer check walked to (``CheckContext.scene``).
With no move and no «сейчас», «no such file» is said only when no position of the turn's games had one — the game
against the coach, a pasted or loaded game, by their records: a file open ten moves ago may have been closed by a
capture since.

Not judged: a sentence that is about no board («ладья сильна на открытой линии», «открытая линия — это линия без
пешек» — nothing in it names a side, the student or a move), a rule, advice and a plan, a condition or a future
other than the sentence's own «после <ход>», another game, a denial («открытой линии нет»). A half-open line named
by its letter is never judged on one board: opening theory says «чёрные получают полуоткрытую линию c» right after
1...c5, long before the exchange that makes it one.
"""

from __future__ import annotations

import re
from typing import Optional

import chess

from src.board_rules import file_kind
from src.claim_scope import NOW, denied_before

_W = r"(?<![а-яa-zәғқңөұүһі])"
_E = r"(?![а-яa-zәғқңөұүһі])"

_PIECE = (r"(?P<p>лад(?:ья|ьи|ье|ью|ьей|ьею|ей|ьям|ьями|ьях)|ферз(?:ь|я|ю|ем|е|и|ей|ям|ями)|rooks?|queens?)")
# «открытую линию», «полуоткрытая линия «b»», «открытые линии»; "the open file", "a half-open b-file".
_OPEN = [
    re.compile(_W + r"(?P<k>(?:полу)?открыт(?:ая|ой|ую|ою|ые|ых|ым|ыми))\s+(?:лини\w+|вертикал\w+)"
               r"(?:\s+[*«\"']*(?P<f>[a-h])[*»\"']*(?![a-zа-я0-9]))?", re.IGNORECASE),
    re.compile(_W + r"(?P<k>half-open|semi-open|open)\s+(?:[*\"']*(?P<f>[a-h])[*\"']*-)?files?" + _E, re.IGNORECASE),
]
# The same thing said by a verb: «открыл сопернику линию «b» для ладьи», «вскрыл линию b», «линия b открылась»,
# «выйти на открывающуюся вертикаль», "opened the b-file" — what the rewrite of «открытая линия» turned into on the
# stand (09.12, three reviews of twelve). A line is opened by a pawn leaving it: one that kept both sides' pawns in
# every position was not.
_OPENED_VERB = (r"(?:открыл[аи]?|открывает|открывают|открываешь|вскрыл[аи]?|вскрывает|вскрывают|вскрываешь|открыв|вскрыв|"
                r"открывающ\w+|открывш\w+|вскрывш\w+)")
_LINE_RU = r"(?:лини\w+|вертикал\w+)(?:\s+[*«\"']*(?P<f>[a-h])[*»\"']*(?![a-zа-я0-9]))?"
_OPENED = [
    re.compile(_W + r"(?P<k>" + _OPENED_VERB + r")" + _E + r"(?:\s+(?!лини|вертикал)[а-яa-z]+){0,3}?\s+" + _LINE_RU, re.IGNORECASE),
    re.compile(_W + _LINE_RU + r"\s+(?P<k>открылась|открылись|вскрылась|вскрылись|открыта|вскрыта)" + _E, re.IGNORECASE),
    re.compile(_W + r"(?P<k>opened|opens|opening)\s+(?:up\s+)?(?:the|a|an)?\s*(?:[*\"']*(?P<f>[a-h])[*\"']*-)?files?" + _E,
               re.IGNORECASE),
]
# «Открыл линию для слона» is a diagonal.
_DIAGONAL = re.compile(_W + r"(?:для\s+(?:[а-я]+\s+)?слон\w+|слону|слонам|диагонал\w+|for\s+(?:the\s+|your\s+|his\s+)?bishop\w*|"
                       r"diagonal\w*)" + _E, re.IGNORECASE)
# The piece the line is told of, in the same stretch of the sentence: «ладье занять открытую линию», «открытую
# линию «b» для ладьи».
_PIECE_BEFORE = re.compile(_W + _PIECE + _E + r"[^.!?;:()]{0,70}$", re.IGNORECASE)
_PIECE_AFTER = re.compile(r"^[^.!?;:()]{0,40}?" + _W + _PIECE + _E, re.IGNORECASE)
# The sentence is about the game in front of the student — their move, the opponent's, a side: «ты подарил
# сопернику открытую линию», «у чёрных полуоткрытая линия b». «Ладья сильна на открытой линии» is about no board.
_GAME_TALK = re.compile(
    _W + r"(?:ты|тебе|тебя|тобой|тво[яеюйи]\w*|вы|вам|вас|ваш\w*|соперник\w*|противник\w*|бел\w+|ч[её]рн\w+|"
    r"you|your|opponent\w*|white|black)" + _E, re.IGNORECASE)
# A condition, a future or a habit — not what stands on the board: «если разменять пешки, ладья займёт открытую
# линию», «после размена откроется линия». Narrower than src/claim_scope.CONDITIONAL: «коня, который пока ничего не
# делал», «даже ладья…» are no conditions (stand 09.12 — «пока» let «подарил чёрным полуоткрытую линию «b»» through).
_CONDITION = re.compile(
    _W + r"(?:после|если|когда|тогда|будет|будут|будешь|бы|сможе\w+|смогу\w+|займ[её]т|займут|займ[её]шь|получит|получат|"
    r"получишь|встанет|встанут|станет|окажется|получится|выйдет|откроется|откроют\w*|вскроет\w*|вскроют\w*|"
    r"представь\w*|допустим|скажем|обычно|всегда|никогда|в\s+общем|по\s+правилам|"
    r"after|if|when|once|then|would|will|could|should|can|may|might|were|instead|imagine|suppose|unless|usually|"
    r"always|never|in\s+general)" + _E, re.IGNORECASE)
# A rule, advice or a plan — not a statement of what stands on this board.
_RULE = re.compile(
    _W + r"(?:надо|нужно|следует|лучше|стоит\s+(?:по)?став\w+|любят|любит|должн\w+|важно|старай\w+|стрем\w+|правил\w+|"
    r"принцип\w*|ставят|ставь\w*|ставить|поставить|поставь\w*|займи\w*|план\w*|цел[ьи]\w*|чтобы|"
    # «Идея — занять линию», «основная идея чёрных…», not «размен — не лучшая идея: к тому же ладья заняла…»
    r"(?:основн\w+|главн\w+|тво[яюей]\w*|ваш\w+|их|его|е[её])\s+иде[яюи]\w*|(?<=^)\W*иде[яюи]\w*|"
    r"хочет|хотят|хочешь|собира\w+|мог(?:ла|ли|ут)?\s+бы|"
    r"should|ought|belongs?|loves?|likes?|rule|principle|plan\w*|idea|aim\w*|want\w*|in\s+order\s+to)" + _E,
    re.IGNORECASE)
_OTHER_GAME = re.compile(
    _W + r"(?:в\s+(?:партии|игре)\s+[А-ЯЁA-Z]|в\s+(?:этом|таком)\s+(?:дебюте|варианте)|в\s+теории|по\s+теории|"
    r"in\s+the\s+game\s+of|in\s+theory|in\s+this\s+opening)", re.IGNORECASE)
# The scene's own «после 5...Лxb8», "after 5...Rxb8": the move the sentence stands on, not a condition.
_AFTER_MOVE = re.compile(_W + r"(?:после|after)(?=\s+(?:хода\s+|the\s+move\s+)?[*«\"']*(?:\d{1,3}\s?\.{1,3}\s?|…)?"
                         r"[a-hKQRBNКФЛСOО0]\S{1,7})", re.IGNORECASE)
_WHITE = re.compile(_W + r"(?:бел\w+|white)" + _E, re.IGNORECASE)
_BLACK = re.compile(_W + r"(?:ч[её]рн\w+|black)" + _E, re.IGNORECASE)
_YOURS = re.compile(_W + r"(?:тво[яеюйи]\w*|ваш[аеуи]?\w*|your)" + _E, re.IGNORECASE)
_MINE = re.compile(_W + r"(?:мо[яеюйи]|мо(?:ей|ю|ими|их)|my)" + _E, re.IGNORECASE)
_ON_SQUARE = re.compile(r"\s+(?:на|с|on|from)\s+[*]*[a-h][1-8]", re.IGNORECASE)
# Told as done or as standing: «заняла», «стоит», «встала», «на открытой линии».
_DONE = re.compile(
    _W + r"(?:занял[аи]?|занимает|занимают|встал[аи]?|стал[аи]?|вышл[аи]|выш[её]л|стоит|стоят|оказал\w+|находит\w+|"
    r"попал[аи]?|получил[аи]?|захватил[аи]?|контролирует|контролируют|владеет|владеют|"
    r"на\s+(?:полу)?открыт(?:ой|ых)|по\s+(?:полу)?открыт(?:ой|ым)|"
    r"takes?|took|occupies|occupied|stands?|sits?|is\s+on|controls?|seized?|on\s+the\s+(?:half-|semi-)?open)" + _E,
    re.IGNORECASE)

# A record of fewer half-moves than this is a line, not a game.
MIN_RECORD_PLIES = 8
PIECES = {"лад": chess.ROOK, "roo": chess.ROOK, "фер": chess.QUEEN, "que": chess.QUEEN}
NAMES = {chess.ROOK: "rook", chess.QUEEN: "queen"}


def _half(kind: str) -> bool:
    return kind.startswith(("полу", "half", "semi"))


def _fits(board: chess.Board, file_index: int, half: bool, colour: Optional[bool]) -> bool:
    """The file is what the sentence calls it: open — no pawns; half-open — none of the piece's own side."""
    actual = file_kind(board, file_index)
    if not half:
        return actual == "open"
    if colour is None:
        return actual.startswith("half-open")
    return actual == ("half-open for White" if colour == chess.WHITE else "half-open for Black")


def _pawns(board: chess.Board, file_index: int) -> str:
    squares = sorted(chess.square_name(s) for s in board.pieces(chess.PAWN, chess.WHITE) | board.pieces(chess.PAWN, chess.BLACK)
                     if chess.square_file(s) == file_index)
    return ", ".join(squares)


def _colour(text: str, start: int, end: int, ctx) -> Optional[bool]:
    """The side of the piece, by the words around it: «чёрной ладье», «ладья белых», «твоя ладья»."""
    around = text[max(0, start - 22):start] + " " + text[end:end + 14]
    if _WHITE.search(around) and not _BLACK.search(around):
        return chess.WHITE
    if _BLACK.search(around) and not _WHITE.search(around):
        return chess.BLACK
    student = getattr(ctx, "student_color", None)
    if student is not None:
        before = text[max(0, start - 22):start]
        if _YOURS.search(before):
            return student
        if _MINE.search(before):
            return not student
    return None


_RU_PIECE = {"Кр": "K", "Ф": "Q", "Л": "R", "С": "B", "К": "N"}
_NUMBERED = re.compile(r"(?<![0-9a-zа-я])(?P<n>\d{1,3})\s?(?P<d>\.{3}|…|\.)\s?(?P<san>(?:Кр|[KQRBNФЛСК])?[a-h]?[1-8]?x?[a-h][1-8]"
                       r"(?:=[QRBNФЛСК])?|[OО0]-[OО0](?:-[OО0])?)")


def _plain_san(san: str) -> str:
    san = (san or "").strip().rstrip("+#!?")
    for ru, en in _RU_PIECE.items():
        if san.startswith(ru):
            san = en + san[len(ru):]
            break
    if san[-2:-1] == "=" and san[-1] in "ФЛСК":
        san = san[:-1] + {"Ф": "Q", "Л": "R", "С": "B", "К": "N"}[san[-1]]
    return san.replace("О", "O").replace("0", "O")


def _walk(start: chess.Board, sans) -> list:
    board = start.copy(stack=False)
    walk = []
    for san in sans or []:
        try:
            move = board.parse_san(san)
        except ValueError:
            break
        board.push(move)
        walk.append((_plain_san(san), board.copy(stack=False), move))
    return walk


def _records(ctx) -> list:
    """The games the turn has, each by its record: [[(san, board after it, move), …], …] — the game against the
    coach on the board (``game_moves``) and every game or line given to the turn (``line_records``: a pasted or
    loaded game, the game a tool brought). Only whole games from the initial position: an opening line of six
    moves says nothing of what the sentence's «5...Лxb8» was."""
    walks = []
    start = chess.Board()
    moves = getattr(ctx, "game_moves", None)
    if moves:
        walk = _walk(start, moves)
        current = getattr(ctx, "current", None)
        if len(walk) == len(moves) and (current is None or walk[-1][1].board_fen() == current.board_fen()):
            walks.append(walk)
    for first, sans in getattr(ctx, "line_records", None) or []:
        if first.board_fen() != start.board_fen() or len(sans) < MIN_RECORD_PLIES:
            continue
        walk = _walk(first, sans)
        if walk and not any(len(w) == len(walk) and w[-1][1].board_fen() == walk[-1][1].board_fen() for w in walks):
            walks.append(walk)
    return walks


def _scenes(text: str, ctx, walks: list) -> tuple:
    """The boards the sentence may stand on, each with the move that led to it — [(board, move)] — and whether they
    are positions of the games' records (True) or of a line the sentence wrote («лучше было 5.c3, а так ты подарил
    открытую линию»: the claim may be about the game, not about the board after c3).

    A move written with its number that a record has at that place is that move of the game — «после 11...Re8»
    is the board after the 22nd half-move, though Re8 was legal on a dozen boards before it. A move of a record
    written without a number: every place the records have it (a claim is false only when false on each). Else the
    board the answer check walked to (``CheckContext.scene`` of this very sentence): a line, not the game."""
    numbered = []
    for m in _NUMBERED.finditer(text):
        ply = (int(m["n"]) - 1) * 2 + (0 if m["d"] == "." else 1)
        numbered += [(walk[ply][1], walk[ply][2]) for walk in walks
                     if 0 <= ply < len(walk) and walk[ply][0] == _plain_san(m["san"])]
    if numbered:
        return numbered, True
    scene = getattr(ctx, "scene", None)
    if scene is None or getattr(ctx, "scene_age", 9) != 0:
        return [], False
    san = _plain_san(getattr(ctx, "scene_san", "") or "")
    played = [(board, move) for walk in walks for told, board, move in walk if told == san]
    if played:
        return played, True
    trail = getattr(ctx, "scene_trail", None) or []
    return [(scene, trail[-1][2] if trail else None)], False


# «Открытой линии для ладьи здесь нет», "there is no open file for the rook": a denial after the words.
_DENIED_AFTER = re.compile(r"^[^.!?;]{0,40}?" + _W + r"(?:нет|не\s+было|отсутству\w+|не\s+существует|isn'?t\s+there|does\s+not\s+exist)" + _E,
                           re.IGNORECASE)


def _clause(text: str, start: int, end: int) -> str:
    """The stretch of the sentence the claim stands in, between commas, colons and semicolons: a rule word of
    another clause («отдавать слона не стоило, лучше было c3: теперь у чёрных открытая линия») says nothing of it."""
    left = max(text.rfind(ch, 0, start) for ch in ",;:")
    rights = [i for i in (text.find(ch, end) for ch in ",;:") if i != -1]
    return text[left + 1:min(rights) if rights else len(text)]


def judge(text: str, ctx) -> list[str]:
    """The reasons *text* tells of an open line the board does not have; [] when it tells none."""
    current = getattr(ctx, "current", None)
    if current is None or not text:
        return []
    text = text.replace("ё", "е").replace("Ё", "Е")
    if _OTHER_GAME.search(text):
        return []
    walks = _records(ctx)
    scenes, played = _scenes(text, ctx, walks)
    plain = _AFTER_MOVE.sub(" ", text, count=1) if scenes else text
    if _CONDITION.search(plain):
        return []
    issues: list[str] = []
    seen: set = set()
    now = bool(NOW.search(text))
    record = [board for walk in walks for _, board, _ in walk]
    # The boards a claim must be false on. A move of the record: the boards after it. A move of a line the sentence
    # wrote: those and every position of the games (the claim may be about either). No move: see below.
    stood = [board for board, _ in scenes] + ([] if played else record)

    # A line told as opened by a verb: it must have lost a pawn — be open or half-open — somewhere on the boards the
    # sentence stands on (with no move written: in some position of the turn's games).
    anchored = bool(scenes or now or _GAME_TALK.search(text))
    for rx in _OPENED:
        for m in rx.finditer(text):
            if not anchored or denied_before(text, m.start("k"), window=18):
                continue
            clause = _clause(text, m.start(), m.end())
            if _RULE.search(clause) or _DIAGONAL.search(text[m.start():m.end() + 28]):
                continue
            boards = stood if scenes else ([current] if now else record)
            if not boards:
                continue
            if m["f"]:
                f = "abcdefgh".index(m["f"].lower())
                if all(file_kind(b, f) == "closed" for b in boards) and ("opened", f) not in seen:
                    seen.add(("opened", f))
                    issues.append(f"the {m['f'].lower()}-file was not opened: pawns of both sides stand on it — "
                                  f"{_pawns(boards[-1], f)} (a file opens when a pawn leaves it)")
            elif all(file_kind(b, f) == "closed" for b in boards for f in range(8)) and ("opened", None) not in seen:
                seen.add(("opened", None))
                issues.append("no file was opened: pawns of both sides stand on every file "
                              "(a file opens when a pawn leaves it)")

    for rx in _OPEN:
        for m in rx.finditer(text):
            if denied_before(text, m.start("k"), window=18) or _DENIED_AFTER.match(text[m.end():]):
                continue
            if _RULE.search(_clause(text, m.start(), m.end())):
                continue  # «ладью нужно ставить на открытую линию», «план чёрных — занять открытую линию»
            half = _half(m["k"].lower())
            word = "half-open" if half else "open"
            before = _PIECE_BEFORE.search(text[:m.start()])
            after = None if before else _PIECE_AFTER.match(text[m.end():])
            told = before or after
            piece = PIECES.get(told["p"].lower()[:3]) if told else None
            colour = None
            on_square = False
            if told:
                start = told.start("p") if before else m.end() + told.start("p")
                end = told.end("p") if before else m.end() + told.end("p")
                if denied_before(text, start, window=18):
                    continue
                colour = _colour(text, start, end, ctx)
                on_square = bool(_ON_SQUARE.match(text, end))
            if not (scenes or now or colour is not None or on_square or _GAME_TALK.search(text)):
                continue  # «ладья сильна на открытой линии»: nothing ties it to this board

            if m["f"]:
                # A line named by its letter. Called open in a sentence standing on a move it wrote: the board after
                # that move. Else, and for a half-open one (opening talk says «чёрные получают полуоткрытую линию c»
                # right after 1...c5): false only when no position of the turn's games had the file so. With «сейчас»
                # and no move it is answer_check_rules._file_issues' to judge.
                f = "abcdefgh".index(m["f"].lower())
                if scenes and not half:
                    boards = stood
                elif record and not now:
                    boards = record
                else:
                    continue
                if any(_fits(b, f, half, colour) for b in boards) or ("named", f, half) in seen:
                    continue
                seen.add(("named", f, half))
                board = boards[-1]
                issues.append(f"the {m['f'].lower()}-file is {file_kind(board, f)}, not {word} — pawns stand on it: "
                              f"{_pawns(board, f)}" + ("" if scenes and played and not half else
                                                      f" (it was {word} in no position of this game)"))
                continue

            # 1. No such file at all — on the boards the sentence stands on; with no move written and no «сейчас»,
            # on no board of the turn's games (the sentence may be about any moment of them).
            if scenes:
                boards = stood
            elif now:
                boards = [current]
            else:
                boards = record
            if not boards:
                continue
            if not any(_fits(b, f, half, colour) for b in boards for f in range(8)):
                if ("none", half) not in seen:
                    seen.add(("none", half))
                    what = ("pawns of both sides stand on every file" if not half else
                            "no file is without that side's own pawn")
                    issues.append(f"there is no {word} file on this board: {what} "
                                  f"(an open file has no pawns at all, a half-open one has none of the side's own)")
                continue
            # 2. The sentence's own move is this piece's, and it is told as done: the file it came to.
            if piece is None or not scenes or not (played or not record) or not _DONE.search(text):
                continue
            wrong = []
            for board, move in scenes:
                mover = board.piece_at(move.to_square) if move is not None else None
                if mover is None or mover.piece_type != piece or (colour is not None and mover.color != colour):
                    wrong = []
                    break
                f = chess.square_file(move.to_square)
                if _fits(board, f, half, mover.color):
                    wrong = []
                    break
                wrong.append((board, move, f))
            if wrong:
                board, move, f = wrong[-1]
                if ("moved", f, half) not in seen:
                    seen.add(("moved", f, half))
                    issues.append(f"the {NAMES[piece]} on {chess.square_name(move.to_square)} stands on the "
                                  f"{chess.FILE_NAMES[f]}-file, which is {file_kind(board, f)}, not {word} — "
                                  f"pawns on it: {_pawns(board, f) or 'none'}")
    return issues
