"""An open line that is not on the board (tester 09.12).

«После 5...Лxb8 ты разменял слона на коня и позволил чёрной ладье занять открытую линию» — said in the review of a
game where pawns stood on b2 and b7, and on every other file too. ``answer_check_rules._file_issues`` judges a file
named by its letter, and only when the student asked about files or the sentence says «сейчас»; a review tells the
same thing after a move of the game and with no letter at all. A child remembers the word by such a sentence.

What is judged here, by the board alone (no search):
  * a rook or a queen said to stand on, take or be given an open (half-open) line, the line not named — false when
    the board the sentence is about has no such file at all, and, when the move the sentence wrote is that piece's
    own and the sentence tells it as done, when the file the piece came to is not one;
  * a line named by its letter and called open in a sentence that wrote a move — judged on the board after it.

The board the sentence is about is the one after the move it wrote (``CheckContext.scene`` of this very sentence),
else the board now. Without a written move «no such file» is said only when no position of the turn's games had
one (the game against the coach, a pasted or loaded game — by their records): a file open ten moves ago may have been
closed by a capture since.

Not judged: a rule («ладьи любят открытые линии», «ладью ставят на открытую линию»), advice and plans, a condition
or a future other than the sentence's own «после <ход>», another game, a denial («открытой линии нет»). A half-open
line named by its letter stays with ``_file_issues``: opening theory says «чёрные получают полуоткрытую линию c»
right after 1...c5, long before the exchange that makes it one.
"""

from __future__ import annotations

import re
from typing import Optional

import chess

from src.board_rules import file_kind
from src.claim_scope import CONDITIONAL, NOW, denied_before

_W = r"(?<![а-яa-zәғқңөұүһі])"
_E = r"(?![а-яa-zәғқңөұүһі])"

_PIECE = (r"(?P<p>лад(?:ья|ьи|ье|ью|ьей|ьею|ей|ьям|ьями|ьях)|ферз(?:ь|я|ю|ем|е|и|ей|ям|ями)|rooks?|queens?)")
_OPEN_RU = (r"(?P<k>(?:полу)?открыт(?:ая|ой|ую|ою|ые|ых|ым|ыми))\s+(?:лини\w+|вертикал\w+)"
            r"(?:\s+[*«\"']*(?P<f>[a-h])[*»\"']*(?![a-zа-я0-9]))?")
_OPEN_EN = r"(?P<k>half-open|semi-open|open)\s+(?:[*\"']*(?P<f>[a-h])[*\"']*-)?files?"
_GAP = r"[^.!?;:()]{0,70}?"
# The piece and then the line («ладье занять открытую линию», "the rook on the open file"), or the line and then
# the piece («открытую линию заняла ладья»).
_PAIRS = [
    re.compile(_W + _PIECE + _E + _GAP + _W + _OPEN_RU, re.IGNORECASE),
    re.compile(_W + _OPEN_RU + _GAP + _W + _PIECE + _E, re.IGNORECASE),
    re.compile(_W + _PIECE + _E + _GAP + _W + _OPEN_EN + _E, re.IGNORECASE),
    re.compile(_W + _OPEN_EN + _E + _GAP + _W + _PIECE + _E, re.IGNORECASE),
]
# A line named by its letter, with no piece: «у чёрных открытая линия b», "the open b-file".
_NAMED = [
    re.compile(_W + r"(?P<k>открыт(?:ая|ой|ую|ою))\s+(?:лини\w+|вертикал\w+)\s+[*«\"']*(?P<f>[a-h])[*»\"']*(?![a-zа-я0-9])",
               re.IGNORECASE),
    re.compile(_W + r"(?P<k>open)\s+[*\"']*(?P<f>[a-h])[*\"']*-file" + _E, re.IGNORECASE),
]
# A rule, advice or a plan — not a statement of what stands on this board.
_RULE = re.compile(
    _W + r"(?:надо|нужно|следует|лучше|стоит\s+(?:по)?став\w+|любят|любит|должн\w+|важно|старай\w+|стрем\w+|правил\w+|"
    r"принцип\w*|ставят|ставь\w*|ставить|поставить|поставь\w*|займи\w*|план\w*|иде[яюи]\w*|цел[ьи]\w*|чтобы|"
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


def _scenes(text: str, ctx, walks: list) -> list:
    """The boards the sentence may stand on, each with the move that led to it: [(board, move)].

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
        return numbered
    scene = getattr(ctx, "scene", None)
    if scene is None or getattr(ctx, "scene_age", 9) != 0:
        return []
    san = _plain_san(getattr(ctx, "scene_san", "") or "")
    played = [(board, move) for walk in walks for told, board, move in walk if told == san]
    if played:
        return played
    trail = getattr(ctx, "scene_trail", None) or []
    return [(scene, trail[-1][2] if trail else None)]


# «Открытой линии для ладьи здесь нет», "there is no open file for the rook": a denial after the words.
_DENIED_AFTER = re.compile(r"^[^.!?;]{0,40}?" + _W + r"(?:нет|не\s+было|отсутству\w+|не\s+существует|isn'?t\s+there|does\s+not\s+exist)" + _E,
                           re.IGNORECASE)


def judge(text: str, ctx) -> list[str]:
    """The reasons *text* tells of an open line the board does not have; [] when it tells none."""
    current = getattr(ctx, "current", None)
    if current is None or not text:
        return []
    text = text.replace("ё", "е").replace("Ё", "Е")
    if _OTHER_GAME.search(text):
        return []
    walks = _records(ctx)
    scenes = _scenes(text, ctx, walks)
    plain = _AFTER_MOVE.sub(" ", text, count=1) if scenes else text
    if CONDITIONAL.search(plain) or _RULE.search(plain):
        return []
    issues: list[str] = []
    seen: set = set()

    def denied(m, group: str) -> bool:
        return bool(denied_before(text, m.start(group), window=18) or _DENIED_AFTER.match(text[m.end():]))

    # A line named by its letter, in a sentence standing on a move it wrote.
    if scenes:
        for rx in _NAMED:
            for m in rx.finditer(text):
                if denied(m, "k"):
                    continue
                f = "abcdefgh".index(m["f"].lower())
                if any(file_kind(board, f) == "open" for board, _ in scenes) or ("named", f) in seen:
                    continue
                seen.add(("named", f))
                board = scenes[-1][0]
                issues.append(f"the {m['f'].lower()}-file is {file_kind(board, f)}, not open — pawns stand on it: {_pawns(board, f)}")

    for rx in _PAIRS:
        for m in rx.finditer(text):
            if m["f"]:
                continue  # named: judged above, or by answer_check_rules._file_issues
            if denied(m, "k") or denied_before(text, m.start("p"), window=18):
                continue
            piece = PIECES.get(m["p"].lower()[:3])
            if piece is None:
                continue
            half = _half(m["k"].lower())
            colour = _colour(text, m.start("p"), m.end("p"), ctx)
            now = bool(NOW.search(text))
            if not (scenes or now or colour is not None or _ON_SQUARE.match(text, m.end("p"))):
                continue  # «ладья сильна на открытой линии»: nothing ties it to this board
            word = "half-open" if half else "open"
            # 1. No such file at all — on the boards the sentence stands on; with no move written and no «сейчас»,
            # on no board of the game's record (the sentence may be about any moment of it).
            if scenes:
                boards = [board for board, _ in scenes]
            elif now:
                boards = [current]
            else:
                boards = [board for walk in walks for _, board, _ in walk]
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
            if not scenes or not _DONE.search(text):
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
