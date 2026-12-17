"""The student's idea, played on the board and looked at by the engine.

«А если я поставлю ладью на g1?» used to be answered from the model's head: the
coach wrote that the rook attacks the queen on h4 (it does not, 2026-10-01) or
that a capture through its own pawn wins material. Now each move the student
names is played on the board the moment the message arrives, Stockfish looks
at the position after it for a few hundred milliseconds, and the model gets
the facts — the evaluation against the position before, the opponent's best
reply, what the moved piece really attacks and whether it is safe — before it
writes a word. The positions after the moves also join the boards the answer
is checked against.
"""

from __future__ import annotations

import contextvars
import functools
import logging
import os
import time
from typing import Optional

import chess

from src.fen_repair import repair_fen
from src.position_facts import VALUES, static_facts
from src.tools.stockfish import analyze_cached, analyze_position, analyze_timed, exact_get, exact_join, pool_on

logger = logging.getLogger(__name__)


def _answer_check(fn):
    """The answer check holds a sentence while *fn* asks the engine: its searches go first in the engine pool's queue
    (src/engine_pool.PRIORITY_CHECK; plan 31.10 P7a), before engine lines, tool calls and work done in advance."""

    @functools.wraps(fn)
    def wrapper(*args, **kwargs):
        from src import engine_pool

        with engine_pool.priority(min(engine_pool.current_priority(), engine_pool.PRIORITY_CHECK)):
            return fn(*args, **kwargs)

    return wrapper


MAX_MOVES = 3
MIN_DEPTH = 10
MATE_PAWNS = 100.0
# Thresholds in pawns, from the mover's side: how much the idea gives away
# against the position before it.
BLUNDER = 3.0
MISTAKE = 1.5
INACCURACY = 0.7
# A position won by this much for the side to move (a mate included) is decided: a move or a line that keeps the
# mover at least this far ahead is no mistake, however much bigger the number before it was. Out there a short
# search's scores are coarse — a mate in 11 is a mate at 300 ms before Rh8+ and +7.6 after it, while Rh8+ is the
# engine's own best move at depth 30 (replay 30.10, castle-long-b1: «about 92.4 pawns given away»).
DECIDED = 5.0


def _keeps_decided(before: float, after: float, mover: chess.Color) -> bool:
    """The mover was decisively winning before (White-side pawns *before*) and still is after (*after*)."""
    sign = 1 if mover == chess.WHITE else -1
    return before * sign >= DECIDED and after * sign >= DECIDED


# The /learn lesson tutor keeps main's move check exactly (Асан 19.10; review-wiring2 01.11: the two ending exits
# below changed what it shows). Its call runs inside main_rules(), where neither exit applies.
_MAIN_RULES: "contextvars.ContextVar[bool]" = contextvars.ContextVar("hypothetical_main_rules", default=False)


def main_rules(fn):
    """*fn* wrapped to run with main's recommended-move rules (no tablebase or unproven-ending exit), in whatever
    thread it is submitted to."""

    @functools.wraps(fn)
    def run(*args, **kwargs):
        token = _MAIN_RULES.set(True)
        try:
            return fn(*args, **kwargs)
        finally:
            _MAIN_RULES.reset(token)

    return run


def _tablebase_keeps(board: chess.Board, san: str) -> bool:
    """The endgame tablebase (≤ 7 pieces) says *san* keeps the result of *board* — a win stays a win, a draw a draw:
    no mistake, whatever the engine's number drops by (lucena «Rd1+», +6.1 → +4.3, still the textbook win; stage-2
    integration 31.10). Asked only when the engine would cut; fail-open (unknown → False). Its own switch, the
    detector ``tablebase_keeps``; never inside main_rules() (the lesson tutor)."""
    if _MAIN_RULES.get():
        return False
    try:
        if not _switch_on("tablebase_keeps"):
            return False
        from src import board_rules

        if len(board.piece_map()) > 7 or board.castling_rights:
            return False
        tb = board_rules.tablebase(board)
        keeping = [k.rstrip("+#") for k in ((tb or {}).get("keeping") or []) if k]
        return bool(keeping) and san.rstrip("+#") in keeping
    except Exception:  # noqa: BLE001
        return False


# An ending of ≤ 7 pieces is decided by its result, which the tablebase knows and a 300 ms engine number does not:
# lucena «Rd1+» read +6.5 → +4.4 in one run and +6.1 → +4.3 in another — the textbook win either way. When the
# tablebase cannot be asked (unreachable, switched off, backing off), a move after which the engine still has the
# mover clearly winning is undecided, not a mistake (stage-3 integration 31.10). A move the engine sees dropping the
# win (below ENDING_WON) is still judged, and a tablebase answer always decides (_tablebase_keeps).
ENDING_WON = 2.0


def _ending_unproven(board: chess.Board, before: float, after: float) -> bool:
    """≤ 7 pieces, no tablebase answer, and the mover clearly winning before and after the move (White-side
    pawns *before* / *after*, ≥ ENDING_WON for the mover): the engine's drop proves no mistake. Fail-closed.
    Its own switch, the detector ``ending_unproven`` (COACH_DETECTORS_OFF=ending_unproven: the engine stage judges
    these endings as main did; review-wiring 01.11), and a log line each time it lets a move stand."""
    if _MAIN_RULES.get():
        return False
    try:
        if len(board.piece_map()) > 7 or board.castling_rights:
            return False
        sign = 1 if board.turn == chess.WHITE else -1
        if before * sign < ENDING_WON or after * sign < ENDING_WON:
            return False
        if not _switch_on("ending_unproven"):
            return False
        from src import board_rules

        tb = board_rules.tablebase(board)
        if tb and tb.get("keeping"):
            return False
        logger.info("ending_unproven: %s %+.1f → %+.1f, no tablebase answer: the move is left unjudged", board.fen(),
                    before, after)
        return True
    except Exception:  # noqa: BLE001
        return False


def _switch_on(name: str) -> bool:
    """The detector *name*'s switch (src/config.detector_mode) is not 'off'. A name the config does not list yet
    (the integration adds it to DETECTOR_DEFAULTS) counts as on, its default — unless COACH_DETECTORS_OFF names it."""
    import os

    from src import config

    if name in config.DETECTOR_DEFAULTS:
        return config.detector_mode(name) != "off"
    off = {x.strip().lower() for x in (os.environ.get("COACH_DETECTORS_OFF") or "").split(",")}
    return name not in off


# K3 02.11 (VERDICT §6.1): a verdict on a move is the same on every run, whatever the host's load — the engine stage
# searches each position it judges to a fixed depth from an empty hash (one thread: the same lines every time; the
# exact store of src/tools/stockfish keeps them, and src/engine_precompute searches the likely ones in advance), never
# for a time. A search that cannot reach the depth within VERIFY_MAX_MS says nothing: the sentence stands. A 300 ms
# look reached depth 15–18 by the host's load, so a move near the threshold was cut in one run and shown in the next.
# The /learn lesson tutor (main_rules()) keeps main's timed look.
VERIFY_DEPTH = 16
# A safety valve, not the verdict's clock: the searches are fixed in depth, so their numbers do not move with the load;
# only a host so loaded that a depth-16 pair takes longer leaves the move unjudged (replay 02.11 at load 27–29: a
# depth-16 search took 1.2 s, and a 2.5 s cap left name-caro-adv's Nf6 unjudged in 4 runs of 5). Most positions are
# searched in advance (src/engine_precompute).
VERIFY_MAX_MS = 6000


def _fixed_line(fen: str, deadline: float) -> Optional[dict]:
    """The engine's first line on *fen* at VERIFY_DEPTH (from an empty hash), or None when it cannot be had in time."""
    res = _engine_lines(fen, 1, None, VERIFY_DEPTH, deadline)
    return ((res or {}).get("lines") or [None])[0]


def _look(fen: str, movetime_ms: int, deadline: float) -> Optional[dict]:
    """One judged position's first line: fixed depth, or main's timed look inside main_rules() (the lesson tutor)."""
    if _MAIN_RULES.get():
        res = analyze_timed(fen, movetime_ms, multipv=1, min_depth=MIN_DEPTH)
        return (res.get("lines") or [None])[0] if "error" not in res else None
    return _fixed_line(fen, deadline)


def _given_away(before: float, loss: float) -> str:
    """'about 2.3 pawns given away', or the mate thrown away when the position before was a forced mate."""
    if abs(before) >= MATE_PAWNS - 0.5:
        return "the forced mate is gone"
    return f"about {loss:.1f} pawns given away"


def _white_pawns(line: Optional[dict], turn: chess.Color) -> Optional[float]:
    """A line's score in pawns from White's side; mates as ±MATE_PAWNS."""
    if not line:
        return None
    sign = 1 if turn == chess.WHITE else -1
    if line.get("mate_in") is not None:
        return MATE_PAWNS * sign * (1 if line["mate_in"] > 0 else -1)
    return float(line.get("score") or 0.0) * sign


def _fmt(pawns: Optional[float]) -> str:
    """'+1.2 for White', 'a forced mate for Black'."""
    if pawns is None:
        return "unknown"
    if abs(pawns) >= MATE_PAWNS - 0.5:
        return "a forced mate for " + ("White" if pawns > 0 else "Black")
    return f"{pawns:+.1f} for White"


def _san_line(board: chess.Board, pv: str, plies: int = 4) -> list[str]:
    b = board.copy(stack=False)
    out = []
    for uci in (pv or "").split()[:plies]:
        try:
            mv = chess.Move.from_uci(uci)
        except ValueError:
            break
        if mv not in b.legal_moves:
            break
        out.append(b.san(mv))
        b.push(mv)
    return out


_PIECE_NAMES = {chess.PAWN: ("a pawn", "pawns"), chess.KNIGHT: ("a knight", "knights"), chess.BISHOP: ("a bishop", "bishops"),
                chess.ROOK: ("a rook", "rooks"), chess.QUEEN: ("the queen", "queens")}


def _numbered(board: chess.Board, sans: list[str]) -> str:
    """«6...Nxd5 7.Bxd8 Bb4+» — *sans* from *board*, with the move numbers of that position."""
    out, num, white = [], board.fullmove_number, board.turn == chess.WHITE
    for i, san in enumerate(sans):
        if white:
            out.append(f"{num}.{san}")
        else:
            out.append(f"{num}...{san}" if i == 0 else san)
            num += 1
        white = not white
    return " ".join(out)


def _losses(start: chess.Board, end: chess.Board) -> dict:
    """{color: {piece type: how many it lost}} from *start* to *end* (kings and promotions aside)."""
    out = {}
    for color in (chess.WHITE, chess.BLACK):
        out[color] = {t: max(0, len(start.pieces(t, color)) - len(end.pieces(t, color))) for t in _PIECE_NAMES}
    return out


def _listed(counts: dict) -> str:
    parts = []
    for t in (chess.QUEEN, chess.ROOK, chess.BISHOP, chess.KNIGHT, chess.PAWN):
        n = counts.get(t, 0)
        if n == 1:
            parts.append(_PIECE_NAMES[t][0])
        elif n > 1:
            parts.append(f"{n} {_PIECE_NAMES[t][1]}")
    return " and ".join(parts)


def _was_capture(board: chess.Board, move: chess.Move, reply_sans: list[str]) -> bool:
    """The line's last move takes something that can be taken back at once — a recapture the engine did not show
    («…Kxd8» ends an exchange; «…Nxd5» with a piece still hitting d5 does not)."""
    b = board.copy(stack=False)
    b.push(move)
    last = move
    for san in reply_sans:
        try:
            last = b.parse_san(san)
        except ValueError:
            break
        b.push(last)
    if not b.move_stack:
        return False
    before = b.copy(stack=True)
    before.pop()
    return before.is_capture(last) and b.is_attacked_by(b.turn, last.to_square)


def line_outcome(board: chess.Board, move: chess.Move, reply_sans: list[str], before: Optional[float] = None,
                 after: Optional[float] = None) -> Optional[str]:
    """Where the student's move and the engine's line lead, in words: «at the end of the line White has given a
    knight for a pawn». The coach got «Nxd5 (line Nxd5 Bxd8 Bb4+ Qd2)» cut after four plies and told the Elephant
    trap as «конь f6 бьёт d5, и ты отдаёшь коня» with the queen trick missing (stand run 28.10)."""
    end = board.copy(stack=False)
    mover = end.turn
    end.push(move)
    for san in reply_sans:
        try:
            end.push_san(san)
        except ValueError:
            break
    lost = _losses(board, end)
    side = "White" if mover == chess.WHITE else "Black"
    if not end.is_checkmate():
        # The line stops in the middle of the fight (a check or a capture last — the Blackburne line ended on 5.Bxf7+), or
        # the count says one thing and the engine another (a sacrifice for an attack): no count — the evaluation.
        unsettled = end.is_check() or _was_capture(board, move, reply_sans)
        gained = sum(VALUES[t] * (lost[not mover][t] - lost[mover][t]) for t in _PIECE_NAMES)
        sign = 1 if mover == chess.WHITE else -1
        moved = (after - before) * sign if before is not None and after is not None and abs(after) < MATE_PAWNS - 0.5 else None
        if unsettled or (moved is not None and abs(gained - moved) > 2.0 and (gained > 0) != (moved > 0)):
            return (f"The line is not settled after these moves (exchanges or an attack go on): judge it by the evaluation, "
                    f"not by counting material — {side} is " + ("better" if (after or 0) * sign > 0.3 else
                                                                "worse" if (after or 0) * sign < -0.3 else "about equal")
                    + " at the end.")
    for t in _PIECE_NAMES:  # an exchange cancels out: only the difference is the outcome
        both = min(lost[chess.WHITE][t], lost[chess.BLACK][t])
        lost[chess.WHITE][t] -= both
        lost[chess.BLACK][t] -= both
    mine, theirs = _listed(lost[mover]), _listed(lost[not mover])
    if end.is_checkmate():
        result = f"{'checkmate for ' + side if end.turn != mover else side + ' is checkmated'}"
    elif mine and theirs:
        result = f"{side} has given {mine} for {theirs}"
    elif mine:
        result = f"{side} has lost {mine} for nothing"
    elif theirs:
        result = f"{side} has won {theirs}"
    elif len(end.piece_map()) == len(board.piece_map()):
        # Nothing was taken: «level again» read as «материал равный» with one side a rook up (15.11).
        result = "no material has changed hands"
    else:
        result = "the material is level again"
    tail = [f for f in static_facts(end) if "trapped" in f or "TRAPPED" in f][:1]
    return f"At the end of this line {result}" + (f"; {tail[0]}" if tail else "") + "."


def _piece(board: chess.Board, sq: int) -> str:
    p = board.piece_at(sq)
    return f"the {'white' if p.color else 'black'} {chess.piece_name(p.piece_type)} on {chess.square_name(sq)}"


def _capture_outcome(after: chess.Board, dest: int, mover: chess.Color, captured_type, moved_type,
                     attacked: bool) -> list[str]:
    """What a capture comes to once the other side has its say on that square — counted as a whole exchange
    (src/position_facts.exchange_gain: every capture there, the cheapest piece first, each side stopping when going
    on loses).

    Until 26.11 «it can be taken back» was told as «a trade — a pawn for a pawn, an even trade» whenever the piece
    taken was worth no less than the piece taking: after 4...dxe4 with the pawn guarded by the f6 knight the comment
    said «пешки можно разменять поровну» — the knight that takes back is itself lost, the pawn is simply won (tester
    26.11). A capture nothing can answer was told with no word on it at all."""
    if not captured_type:
        return []
    won = chess.piece_name(captured_type)
    if not attacked:
        return [f"nothing can take it back: the capture wins the {won} outright"]
    try:
        from src.position_facts import exchange_gain

        back = exchange_gain(after, dest)
    except Exception:  # noqa: BLE001 — the attack and the defence are told either way
        back = None
    if back is None:
        return []
    if back == 0:
        return [f"taking it back would lose material — it is defended: the capture wins the {won}, this is NOT a "
                "trade and the material is NOT level after it"]
    net = VALUES[captured_type] - back
    if net == 0:
        # «the balance does not change», not «material stays level»: a knight for a knight with a pawn already
        # down was told «материал остаётся равным» (stand 25.11) — the trade is even, the position need not be.
        return [f"if it is taken back, that is a trade — a {won} for a {chess.piece_name(moved_type)}, an even trade, "
                "the material balance stays as it was before the move; not a loss"]
    if net > 0:
        return [f"if it is taken back, the mover still comes out ahead on this trade (by about {net} pawn"
                f"{'' if net == 1 else 's'}' worth); not a loss"]
    return [f"if it is taken back, the mover loses material on this exchange (about {-net} pawn"
            f"{'' if net == -1 else 's'}' worth more than it took)"]


def moved_piece_facts(board: chess.Board, after: chess.Board, move: chess.Move) -> list[str]:
    """What the moved piece attacks from its new square, and whether it is safe there."""
    mover = board.turn
    dest = move.to_square
    name = f"the {chess.piece_name(after.piece_type_at(dest))} on {chess.square_name(dest)}"
    facts = []
    if after.is_check():
        facts.append(f"{name} gives check")
        # Why it is or is not mate — the replies, by kind («есть мат в один? ладья на d8?», 15.11: with the
        # check alone the coach sent the king to f8, a square the rook covers; the one reply was Kh7).
        if not after.is_checkmate():
            try:
                from src import turn_facts

                facts.extend(turn_facts.texts(turn_facts.collect(after, None, kinds=("check_replies",))))
            except Exception:  # noqa: BLE001 — the check itself is told either way
                pass
    targets = [s for s in after.attacks(dest)
               if (p := after.piece_at(s)) is not None and p.color != mover and p.piece_type != chess.KING]
    if targets:
        facts.append(f"{name} attacks " + ", ".join(_piece(after, s) for s in sorted(targets, key=lambda s: -VALUES[after.piece_type_at(s)])))
    else:
        facts.append(f"{name} attacks nothing")
    attackers = after.attackers(not mover, dest)
    defenders = after.attackers(mover, dest)
    if attackers:
        who = ", ".join(_piece(after, s) for s in attackers)
        cheaper = min(VALUES[after.piece_type_at(a)] for a in attackers) < VALUES[after.piece_type_at(dest)]
        if not defenders:
            facts.append(f"{name} can be taken by {who} and nothing defends it")
        elif cheaper:
            facts.append(f"{name} can be taken by a cheaper piece: {who}")
        else:
            facts.append(f"{name} is attacked by {who} and defended by " + ", ".join(_piece(after, s) for s in defenders))
    else:
        facts.append(f"{name} is not attacked")
    # A capture that can be taken back is a trade, not a loss: «exd6 на проходе — и чёрные
    # заберут её ферзём, отдаёшь пешку» (production 2026-10-07; it takes the d5 pawn first).
    if board.is_capture(move):
        moved_type = after.piece_type_at(dest)
        if board.is_en_passant(move):
            captured_type = chess.PAWN
            taken = chess.square(chess.square_file(dest), chess.square_rank(move.from_square))
            facts.insert(0, f"this is an en passant capture: it takes the pawn on {chess.square_name(taken)}")
        else:
            captured_type = board.piece_type_at(dest)
            # What is taken, said outright: «конь сам забирает пешку на d5» was told of Nxd5 taking a knight — the
            # facts named the square and the trade, never the piece that leaves the board (stand 25.11).
            facts.insert(0, f"it takes {_piece(board, dest)}")
        facts.extend(_capture_outcome(after, dest, mover, captured_type, moved_type, bool(attackers)))
    return facts


def _verdict(loss: Optional[float], after_pawns: Optional[float], mover: chess.Color) -> str:
    if loss is None:
        return ""
    if after_pawns is not None and abs(after_pawns) >= MATE_PAWNS - 0.5:
        winner = chess.WHITE if after_pawns > 0 else chess.BLACK
        return "it walks into a forced mate" if winner != mover else "it keeps the forced win"
    if loss >= BLUNDER:
        return f"a blunder — it gives away about {loss:.1f} pawns' worth against the position before the move"
    if loss >= MISTAKE:
        return f"a serious mistake — about {loss:.1f} pawns worse than the position before the move"
    if loss >= INACCURACY:
        return f"an inaccuracy — about {loss:.1f} pawns worse than before; there is clearly better"
    return "a sound move — it keeps the evaluation"


# An idea within this of the game's own move is its equal: the note's own word for a move that gives up less is
# «a sound move — it keeps the evaluation» (INACCURACY), so the comparison cannot call the other one stronger.
EQUAL_PAWNS = INACCURACY
# The comparison's one search of the two moves (critical_moments._verify_claim): its bound within the turn's wait for
# the idea note (COACH_ENGINE_NOTE_WAIT_MS, after the note's own two short looks).
COMPARE_MS = int(os.environ.get("COACH_IDEA_COMPARE_MS", "1200"))


def _against_played(board: chess.Board, played: Optional[str], items: list) -> Optional[str]:
    """The idea beside the move the game made at that moment (*played*, SAN): which is stronger and by how much, or
    that they are equal — by ONE deeper search of just the two moves, the check the review's moments get
    (critical_moments._verify_claim; its verdicts are kept, so the same question has the same answer). Without it the
    model had the idea's evaluation and nothing of the game's move and chose between them itself — «8.Qxb7 давало
    лучшие шансы, чем 8.Nc3» in the Opera Game, where the two are a few tenths apart (tester 02.12). Two separate short
    looks do not do: on the stand 03.12 they put Qxb7 at +3.0 and at +3.5 against Nc3's +2.6 — «equal» in one answer,
    «stronger by 0.9» in the next. A search that did not get deep enough says so, and the model is told not to choose."""
    if not played:
        return None
    try:
        move = board.parse_san(played)
    except ValueError:
        return None
    san = board.san(move)
    number = f"{board.fullmove_number}{'.' if board.turn == chess.WHITE else '...'}"
    after = board.copy(stack=False)
    after.push(move)
    if after.is_checkmate():
        return f"- The game's own move here, {number}{san}, is checkmate: no other move is better."
    from src.tools.critical_moments import _verify_claim

    said = []
    for item in items:
        idea = item.get("san")
        if not idea or idea == san or item.get("mate") or item.get("draw"):
            continue
        try:
            gain = _verify_claim(board, move.uci(), board.parse_san(idea).uci(), COMPARE_MS)  # the idea over the game's move
        except Exception:  # noqa: BLE001
            logger.debug("hypothetical: comparison of %s with the game's %s failed", idea, san, exc_info=True)
            gain = None
        if gain is None:
            said.append(f"{idea} and the game's {san} have not been compared deeply enough: do not say which of the "
                        f"two is stronger")
        elif abs(gain) <= EQUAL_PAWNS:
            said.append(f"{idea} and the game's {san} are EQUALLY good (within {EQUAL_PAWNS} pawns by a deeper search "
                        f"of the two): do not call either of them stronger, more precise, faster or the better chance "
                        f"— say they are equal and how the two differ in character")
        elif gain > 0:
            said.append(f"{idea} is stronger than the game's {san}, by about {abs(gain):.1f} pawns (a deeper search of "
                        f"the two)")
        else:
            said.append(f"the game's {san} is stronger than {idea}, by about {abs(gain):.1f} pawns (a deeper search of "
                        f"the two)")
    if not said:
        return None
    told = "; ".join(said)
    return f"- The game's own move here was {number}{san}. " + told[0].upper() + told[1:] + "."


def hypothetical_notes(fen: str, moves: list[dict], movetime_ms: int = 300,
                       reveal_best: bool = True, played: Optional[str] = None) -> Optional[dict]:
    """Engine facts for the legal *moves* (items with a ``move``) from *fen*. *played*: the move the game made from
    this position (an earlier moment of a finished game) — the ideas are then compared with it (_against_played).

    Returns {"note": text for the turn context, "fens": positions after the
    moves, "items": per-move data} or None when nothing could be analysed.
    Never raises: a failed analysis leaves that move with board facts only.
    """
    fen = repair_fen(fen)
    try:
        board = chess.Board(fen)
    except ValueError:
        return None
    legal = [m for m in moves if m.get("move") is not None][:MAX_MOVES]
    if not legal or not board.is_valid():
        return None
    try:
        base = analyze_timed(fen, movetime_ms, multipv=1, min_depth=MIN_DEPTH)
        base_line = (base.get("lines") or [None])[0] if "error" not in base else None
    except Exception:  # noqa: BLE001 — the facts below do not need it
        logger.debug("hypothetical: base analysis failed", exc_info=True)
        base_line = None
    before = _white_pawns(base_line, board.turn)
    best_san = _san_line(board, base_line.get("pv", ""), 1) if base_line else []

    lines, fens, items = [], [], []
    mover = board.turn
    for item in legal:
        move = item["move"]
        if isinstance(move, str):
            try:
                move = chess.Move.from_uci(move)
            except ValueError:
                continue
        if move not in board.legal_moves:
            continue
        san = board.san(move)
        after = board.copy(stack=False)
        after.push(move)
        fens.append(after.fen())
        side = "White" if mover == chess.WHITE else "Black"
        words = f" («{item['words']}»)" if item.get("words") and item.get("source") == "prose" else ""
        if after.is_checkmate():
            lines.append(f"- {san}{words} ({side}): checkmate — the game ends.")
            items.append({"san": san, "mate": True})
            continue
        if after.is_stalemate():
            other = "Black" if mover == chess.WHITE else "White"
            lines.append(f"- {san}{words} ({side}): STALEMATE — {other} has no legal move and is not in check, so the "
                         f"game is drawn at once. It is not mate: the king cannot go anywhere, every square around it is "
                         f"covered. Tell the student plainly that this move throws the win away.")
            items.append({"san": san, "draw": True, "headline": f"{san} is stalemate — an immediate draw"})
            continue
        if after.is_insufficient_material():
            lines.append(f"- {san}{words} ({side}): the game is drawn at once (no material left to mate).")
            items.append({"san": san, "draw": True, "headline": f"{san} leaves no material to mate — a draw"})
            continue
        facts = moved_piece_facts(board, after, move)
        after_pawns, reply, reply_line = None, None, []
        try:
            res = analyze_timed(after.fen(), movetime_ms, multipv=1, min_depth=MIN_DEPTH)
            line = (res.get("lines") or [None])[0] if "error" not in res else None
            if line:
                after_pawns = _white_pawns(line, after.turn)
                reply_line = _san_line(after, line.get("pv", ""), 10)
                reply = reply_line[0] if reply_line else None
        except Exception:  # noqa: BLE001
            logger.debug("hypothetical: analysis after %s failed", san, exc_info=True)
        loss = None
        if before is not None and after_pawns is not None:
            loss = (before - after_pawns) if mover == chess.WHITE else (after_pawns - before)
        verdict = _verdict(loss, after_pawns, mover)
        parts = [f"- {san}{words} ({side}'s move)."]
        if after_pawns is not None:
            parts.append(f"Evaluation after it: {_fmt(after_pawns)} (before the move: {_fmt(before)}) — {verdict}.")
        why = None
        if reply:
            parts.append(f"The opponent's best reply: {reply}" + (f" (line {_numbered(after, reply_line)})" if len(reply_line) > 1 else "") + ".")
            why = _reply_point(after, reply)
            if why:
                parts.append(why)
            outcome = line_outcome(board, move, reply_line, before, after_pawns) if len(reply_line) > 1 else None
            if outcome:
                parts.append(outcome + " Explain the idea with this line; never invent another continuation.")
        hanging = [f for f in static_facts(after) if "not defended" in f or "cheaper" in f][:2]
        parts.append("Facts after the move: " + "; ".join(facts + hanging) + ".")
        if reveal_best and best_san and best_san[0] != san and loss is not None and loss >= INACCURACY:
            parts.append(f"The engine prefers {best_san[0]} instead.")
        lines.append(" ".join(parts))
        headline = None
        if loss is not None and loss >= INACCURACY or (verdict and "blunder" in verdict):
            headline = f"{san} is {verdict.split(' — ')[0] if verdict else 'a mistake'}"
            if why and "TRAPPED" in why:
                headline += " — " + why.split("; ")[-1].replace("Why: ", "").rstrip(".")
            elif reply:
                headline += f" — the reply {reply} punishes it"
        items.append({"san": san, "after": after.fen(), "before": before, "eval": after_pawns, "loss": loss,
                      "reply": reply, "facts": facts, "headline": headline})
    if not lines:
        return None
    try:
        compared = _against_played(board, played, items)
    except Exception:  # noqa: BLE001 — the ideas' own facts stand without it
        logger.debug("hypothetical: comparison with the game's move failed", exc_info=True)
        compared = None
    if compared:
        lines.append(compared)
    return {"note": "\n".join(lines), "fens": fens, "items": items}


_VALUE = {chess.PAWN: 1, chess.KNIGHT: 3, chess.BISHOP: 3, chess.ROOK: 5, chess.QUEEN: 9, chess.KING: 0}


def _safe_squares(board: chess.Board, sq: chess.Square) -> list[str]:
    """Where the piece on *sq* (its side to move) can go without being lost."""
    piece = board.piece_at(sq)
    out = []
    for mv in board.legal_moves:
        if mv.from_square != sq:
            continue
        b = board.copy(stack=False)
        b.push(mv)
        attackers = b.attackers(not piece.color, mv.to_square)
        if not attackers:
            out.append(chess.square_name(mv.to_square))
            continue
        cheapest = min(_VALUE[b.piece_type_at(a)] or 100 for a in attackers)
        defended = bool(b.attackers(piece.color, mv.to_square))
        if defended and cheapest >= _VALUE[piece.piece_type]:
            out.append(chess.square_name(mv.to_square))
    return out


def _really_lost(after: chess.Board, reply: chess.Move, sq: chess.Square) -> bool:
    """The piece on *sq* is lost to *reply* whatever its side answers: after each legal answer the replying side still
    comes out ahead by exchange count (its best capture on the piece's square or on the square the answer went to) —
    the count position_facts.fork_holds makes, for one target and any gain. «No safe square» alone is not it: in check
    a piece has no move at all, and the queen that takes the attacking queen back loses nothing (8.Qxb7 Qb4+ 9.Qxb4:
    «the queen on b7 is TRAPPED … lost», stand 03.12). The lesson tutor keeps the earlier reading (turn_facts.suspended)."""
    try:
        from src.position_facts import _best_capture, _material, _vetting

        if not _vetting():
            return True
        mover = after.turn
        start = _material(after, mover)
        b = after.copy(stack=False)
        b.push(reply)
        for answer in b.legal_moves:
            b2 = b.copy(stack=False)
            b2.push(answer)
            if b2.is_checkmate() or b2.is_stalemate():
                return False
            squares = {answer.to_square}
            piece = b2.piece_at(sq)
            if piece is not None and piece.color != mover:
                squares.add(sq)
            if _material(b2, mover) + _best_capture(b2, squares) - start < 1:
                return False
        return True
    except Exception:  # noqa: BLE001 — an outcome that cannot be proved is not told
        logger.debug("hypothetical: trapped-piece check failed", exc_info=True)
        return False


def _reply_point(after: chess.Board, reply_san: str) -> Optional[str]:
    """What the opponent's best reply does, when it is concrete: a fork, an
    attack on a piece that has no safe square left (a trapped piece — 6.b3? b5
    and the bishop a4 cannot retreat, production 2026-10-06)."""
    try:
        move = after.parse_san(reply_san)
    except ValueError:
        return None
    from src.position_facts import describe_move

    described = describe_move(after, move)
    b = after.copy(stack=False)
    b.push(move)
    victim_side = b.turn
    trapped = []
    for sq in b.attacks(move.to_square):
        piece = b.piece_at(sq)
        if piece is None or piece.color != victim_side or piece.piece_type in (chess.PAWN, chess.KING):
            continue
        if _VALUE[piece.piece_type] <= _VALUE[b.piece_type_at(move.to_square)] and b.attackers(victim_side, sq):
            continue  # attacked by an equal or bigger piece and defended: not lost
        if not _safe_squares(b, sq) and _really_lost(after, move, sq):
            trapped.append(f"the {'white' if piece.color else 'black'} {chess.piece_name(piece.piece_type)} "
                           f"on {chess.square_name(sq)}")
    bits = []
    if " — " in described:
        bits.append(f"{reply_san} means {described.split(' — ', 1)[1]}")
    if trapped:
        bits.append(", ".join(trapped) + " is TRAPPED after it — no safe square to go to, so it is lost")
    return ("Why: " + "; ".join(bits) + ".") if bits else None


@_answer_check
def verify_line(board: chess.Board, line: list[str], movetime_ms: int = 300, threshold_cp: int = 150,
                deadline: Optional[float] = None) -> Optional[str]:
    """Why a written line («после Nf7 Kxf7 Qxc5 у тебя перевес») ends badly for
    the side that starts it: the evaluation at its end against the position
    before, by the engine. None when it holds, or the line cannot be played.

    *deadline* (time.monotonic()): the held sentence's budget when the line is checked after its move
    (verify_recommendation) — one budget per sentence; a line checked on its own gets VERIFY_MAX_MS."""
    try:
        end = board.copy(stack=False)
        played = []
        for san in line:
            try:
                mv = end.parse_san(san)
            except ValueError:
                break
            played.append(end.san(mv))
            end.push(mv)
        if len(played) < 2 or end.is_game_over():
            return None
        if deadline is None:
            deadline = time.monotonic() + VERIFY_MAX_MS / 1000.0
        b_line = _look(board.fen(), movetime_ms, deadline)
        e_line = _look(end.fen(), movetime_ms, deadline) if b_line else None
        if not b_line or not e_line:
            return None
        before = _white_pawns(b_line, board.turn)
        after = _white_pawns(e_line, end.turn)
        if before is None or after is None:
            return None
        loss = (before - after) if board.turn == chess.WHITE else (after - before)
        if loss * 100 < threshold_cp or _keeps_decided(before, after, board.turn):
            return None
        side = "White" if board.turn else "Black"
        worse = ("the forced mate is gone" if abs(before) >= MATE_PAWNS - 0.5
                 else f"about {loss:.1f} pawns worse for {side}")
        return f"the line {' '.join(played)} ends at {_fmt(after)} against {_fmt(before)} before it — {worse} (engine)"
    except Exception:  # noqa: BLE001
        logger.debug("verify_line failed", exc_info=True)
        return None


def live_game_note(fen: str, movetime_ms: int = 300) -> Optional[dict]:
    """The engine's look at a live game for the coach — the evaluation and the
    opponent's threat only, never the best move (the coach hints; production,
    2026-10-05: the queen on h5 hung to g6 and the coach proposed a knight fork)."""
    fen = repair_fen(fen)
    try:
        board = chess.Board(fen)
    except ValueError:
        return None
    if not board.is_valid() or board.is_game_over():
        return None
    # An ending of ≤ 7 pieces: the tablebase's result beside the engine's evaluation, asked during the search —
    # the voice coach's game note had none, and the check judged «не догонит» in a game without it (30.10).
    tb_future = None
    if len(board.piece_map()) <= 7:
        try:
            from src.voice_engine_note import _tablebase_result, _threat_pool

            tb_future = _threat_pool.submit(_tablebase_result, board.copy(stack=False))
        except Exception:  # noqa: BLE001 — a bonus on top of the engine
            tb_future = None
    try:
        from src.position_facts import THREAT_MOVETIME_MS, _score, _threat
        from src.voice_engine_note import _at_caller_priority, _passed_fen, _threat_analysis, _threat_pool

        # The threat search needs only the position with the side to move passing, not the evaluation: it runs beside
        # the main search, not after it (stand 17.12: every spoken move of a game waited 0.75 + 0.3 s for this note
        # before the coach's first word — now the longer of the two). The engine line's note does the same (prefetch).
        passed = _passed_fen(board)
        prefetch = _threat_pool.submit(_at_caller_priority(_threat_analysis), passed) if passed else None
        res = analyze_timed(fen, movetime_ms, multipv=1, min_depth=MIN_DEPTH)
        line = (res.get("lines") or [None])[0] if "error" not in res else None
        if not line:
            return None
        white = _white_pawns(line, board.turn)
        if prefetch is not None:
            try:
                prefetch.result(timeout=THREAT_MOVETIME_MS / 1000.0 + 2.0)  # warms the cache _threat reads
            except Exception:  # noqa: BLE001 — _threat searches itself then
                pass
        threat = _threat(board, _score(line), lambda f: analyze_timed(f, THREAT_MOVETIME_MS, multipv=1, min_depth=10))
        side, other = ("White", "Black") if board.turn else ("Black", "White")
        parts = [f"- Evaluation: {_fmt(white)}."]
        if threat:
            parts.append(f"- {other} threatens {threat} if {side} ignores it.")
        tb = None
        if tb_future is not None:
            try:
                tb = tb_future.result(timeout=0.5)  # the lookup ran during the search; a slow one is left out
            except Exception:  # noqa: BLE001
                tb = None
        if tb:
            # The result only, no move: the coach hints in a game.
            parts.append(f"- Endgame tablebase (exact, perfect play): {tb.upper()} — whatever the evaluation shows.")
        return {"eval": white, "threat": threat, "note": "\n".join(parts), "tablebase": tb}
    except Exception:  # noqa: BLE001
        logger.debug("live_game_note failed", exc_info=True)
        return None


@_answer_check
def verify_recommendation(board: chess.Board, move: chess.Move, san: str, movetime_ms: int = 300,
                          threshold_cp: int = 150, reveal_best: bool = True, line: Optional[list] = None,
                          deadline: Optional[float] = None) -> Optional[str]:
    """Why the move the coach recommends is wrong on *board*, by the engine.

    None when the move holds the evaluation (gives away less than
    *threshold_cp*), mates, or the engine cannot say. The text names the
    reply, the evaluation against the position before, and what the moved
    piece really does — the rewrite is written from it. *reveal_best* off (a
    live game) keeps the engine's own move out of it. *deadline* (time.monotonic()): the caller's own bound when it is
    tighter than VERIFY_MAX_MS (the voice check: what the site waits for); past it the move says nothing.
    """
    line_moves = list(line or [])
    try:
        if move not in board.legal_moves:
            return None
        # One budget for the held sentence (verify 06.11): the move's pair and the end of a written line after it share
        # it. With the searches no longer cut at STOCKFISH_MAX_MS, a fresh budget for the line held a sentence ~12 s.
        own = time.monotonic() + VERIFY_MAX_MS / 1000.0
        deadline = own if deadline is None else min(own, deadline)
        base_line = _look(board.fen(), movetime_ms, deadline)
        if not base_line:
            return None
        before = _white_pawns(base_line, board.turn)
        best = _san_line(board, base_line.get("pv", ""), 1)
        if best and best[0] == san:
            return verify_line(board, line_moves, movetime_ms, threshold_cp, deadline) if line_moves else None
        after = board.copy(stack=False)
        after.push(move)
        if after.is_game_over():
            return None
        line = _look(after.fen(), movetime_ms, deadline)
        if not line:
            return None
        after_pawns = _white_pawns(line, after.turn)
        if before is None or after_pawns is None:
            return None
        loss = (before - after_pawns) if board.turn == chess.WHITE else (after_pawns - before)
        if loss * 100 < threshold_cp or _keeps_decided(before, after_pawns, board.turn) \
                or _tablebase_keeps(board, san) or _ending_unproven(board, before, after_pawns):
            # The move itself holds; a written line after it may still end badly.
            return verify_line(board, line_moves, movetime_ms, threshold_cp, deadline) if line_moves else None
        reply = _san_line(after, line.get("pv", ""), 3)
        facts = moved_piece_facts(board, after, move)
        mated = abs(after_pawns) >= MATE_PAWNS - 0.5 and (after_pawns > 0) != (board.turn == chess.WHITE)
        if mated:
            why = f"{san} is a blunder on this board (engine): it walks into a forced mate — {san} {' '.join(reply)}"
        else:
            why = (f"{san} is a mistake on this board (engine): after {san} {' '.join(reply)} the evaluation is "
                   f"{_fmt(after_pawns)} against {_fmt(before)} before the move — {_given_away(before, loss)}")
        why += "; " + "; ".join(facts[:2])
        if reveal_best and best:
            why += f". The engine's move here is {best[0]}"
        return why
    except Exception:  # noqa: BLE001 — a failed check never blocks the answer
        logger.debug("verify_recommendation failed", exc_info=True)
        return None


def site_solution_note(fen: Optional[str], solution, movetime_ms: int = 250) -> Optional[str]:
    """Why the site's listed solution of a task cannot be taught, by the board and the engine, or None.

    A sweep of all 1896 tasks of the site's programme (2026-10-08) found 21 broken ones: the listed
    solution loses or misses the mate the set is about («Мат в 3 хода — Набор 27, №1»: Rxf5+ loses, Rd6+
    mates), is not a legal move, or the position itself is impossible. The coach and the lesson tutor
    were handed such a solution as the answer. Never raises.
    """
    from src.fen_repair import repair_fen

    first = (solution[0] if isinstance(solution, (list, tuple)) and solution else solution) or None
    if not fen or not first:
        return None
    try:
        board = chess.Board(repair_fen(fen))
    except ValueError:
        return "the lesson's position (FEN) cannot be read: do not analyse it, explain the lesson's idea in words."
    if not board.is_valid():
        return ("the lesson's position is not a legal chess position (a data error of the site): do not analyse it "
                "or name moves in it; explain the lesson's idea in words.")
    move = None
    try:
        move = board.parse_san(str(first))
    except ValueError:
        try:
            cand = chess.Move.from_uci(str(first))
            move = cand if cand in board.legal_moves else None
        except ValueError:
            move = None
    try:
        base = analyze_timed(board.fen(), movetime_ms, multipv=1, min_depth=MIN_DEPTH)
        best = _san_line(board, (base.get("lines") or [{}])[0].get("pv", ""), 1) if "error" not in base else []
    except Exception:  # noqa: BLE001
        best = []
    instead = f" The engine's move here is {best[0]} — teach that one." if best else ""
    if move is None:
        return (f"the site lists {first} as the solution, but it is not a legal move in this position (a data "
                "error): do not teach it or guess what was meant; explain the lesson's idea in words.")
    try:
        issue = verify_recommendation(board, move, board.san(move), movetime_ms, 150, True)
    except Exception:  # noqa: BLE001
        issue = None
    if issue:
        tail = "" if "engine's move" in issue else instead
        return f"the site lists {board.san(move)} as the solution, but it is wrong here ({issue}).{tail} Do not call the site's move correct."
    return None


# A forced reply claimed in the answer («после Nxe5 чёрные обязаны ответить dxe5», prod 29.10 trap-legal: 5...Be6
# is +2.9 against +2.6 after dxe5 at depth 24) is judged on the scale of the verdicts above: another reply within
# an inaccuracy of the named one is as playable, so the named one is not forced; a named reply a mistake worse than
# the best is not the reply at all. A won or lost position (beyond FORCED_DECIDED) is too coarse at this depth to
# call two replies equal, and a mate is never «as good» as another reply.
FORCED_DECIDED = 4.0
FORCED_MOVETIME_FACTOR = 2
# The gap between two replies moves with the depth: trap-legal's was 0.69–0.72 at 600 ms (depth 16–17, by the
# host's load), so the same sentence was cut in one run and shown in the next (review 30.10). A timed look only
# clears a claim far from the lines; a verdict against it, or a gap near a line, is settled by a search to a fixed
# depth — the same numbers on every run (the engine server caches by depth; trap-legal: 0.50 at depth 17), and a
# search that does not reach that depth says nothing.
FORCED_CONFIRM_DEPTH = 17
# …bounded in time all the same (review 30.10: 1.6 s alone, 2.5 s with a second turn running, on top of the timed
# look): the confirming searches of one reading share this budget, and a search that runs out of it says nothing —
# the sentence stands. An unloaded host reaches depth 17 for trap-legal in about 0.9 s.
# K3 02.11: was 1000, then 3000 — a safety valve only: at load 27–29 trap-legal's depth-17 search alone took 2.9 s and the
# claim stood in 4 runs of 5. The search after the student's idea move starts when the question arrives
# (src/engine_precompute.after_ideas), so a held sentence usually joins it already under way.
FORCED_CONFIRM_MAX_MS = 8000
# …and one sentence's whole check — the timed look and the confirming search of each of its readings — shares this
# budget (review 30.10, interplay: 1.1–2.4 s per sentence, two readings looked at one after another). A reading
# that finds no time left says nothing, and since a claim is wrong only when it is wrong in every reading, the
# sentence stands: a miss rather than a long silent hold.
FORCED_TOTAL_MAX_MS = 10000
FORCED_CONFIRM_BAND = (0.35, 1.1)
FORCED_MISTAKE_BAND = 1.0


def _mover_value(line: dict) -> tuple:
    """(pawns for the side to move, mate distance or None) of an engine line; mates as ±MATE_PAWNS."""
    if line.get("mate_in") is not None:
        return (MATE_PAWNS if line["mate_in"] > 0 else -MATE_PAWNS), line["mate_in"]
    return float(line.get("score") or 0.0), None


def _engine_lines(fen: str, multipv: int, movetime_ms: Optional[int], depth: Optional[int],
                  deadline: Optional[float] = None) -> Optional[dict]:
    """A timed look (*movetime_ms*), or one to a fixed *depth* — None when a line of it stopped short of that
    depth (the host's time cap under load: its lines mix depths, and their gaps with them); a line that found a
    mate ends early and counts."""
    if depth is None:
        res = analyze_timed(fen, movetime_ms, multipv=multipv, min_depth=MIN_DEPTH)
        return None if "error" in res else res
    # Never the analysis cache: a timed look that happened to reach the depth served it before, with its gaps
    # (trap-legal: 0.72 from the cache against 0.50 searched to depth 17 — the verdict flipped by what had been
    # looked at first; merge 30.10). Only the exact store (src/tools/stockfish.exact_get: searches to this depth
    # from an empty hash, the same lines every run) answers it, so the sentence keeps its verdict in voice and later.
    # analyze_position on the pool searches from an empty hash and keeps a complete result in that store; a search
    # of the same position to this depth already at work (computed in advance after the student's idea moves or the
    # engine line, src/engine_precompute.py) is joined within this search's time.
    res = exact_get(fen, depth, multipv) if pool_on() else None
    if res is None and pool_on():
        left_s = (deadline - time.monotonic()) if deadline is not None else FORCED_CONFIRM_MAX_MS / 1000.0
        res = exact_join(fen, depth, multipv, left_s)
    if res is not None:
        pass
    elif deadline is None:
        res = analyze_position(fen, depth=depth, multipv=multipv)
    else:
        left = int((deadline - time.monotonic()) * 1000)
        if left < 100:
            return None  # the confirming search's time is spent: it says nothing
        res = analyze_position(fen, depth=depth, multipv=multipv, max_ms=left)
    lines = (res.get("lines") or []) if "error" not in res else []
    if not lines or any(int(ln.get("depth") or 0) < depth and ln.get("mate_in") is None for ln in lines):
        return None
    return res


def _reply_rows(board: chess.Board, movetime_ms: Optional[int] = None, depth: Optional[int] = None,
                deadline: Optional[float] = None) -> list:
    """The engine's three best replies on *board*: [(move, pawns for the mover, mate, pawns for White)]."""
    res = _engine_lines(board.fen(), 3, movetime_ms, depth, deadline)
    rows = []
    for ln in (res or {}).get("lines") or []:
        try:
            mv = chess.Move.from_uci((ln.get("pv") or "").split()[0])
        except (ValueError, IndexError):
            continue
        if mv in board.legal_moves:
            rows.append((mv, *_mover_value(ln), _white_pawns(ln, board.turn)))
    return rows


def _forced_verdict(claim: dict, rows: list, reveal_best: bool, movetime_ms: Optional[int], depth: Optional[int],
                    deadline: Optional[float] = None) -> tuple:
    """(why the claim is wrong or None, whether a gap sits near a line) on one engine look *rows*."""
    board, claimed = claim["board"], set(claim["moves"])
    inside = [r for r in rows if r[0] in claimed]
    outside = [r for r in rows if r[0] not in claimed]
    if not rows or not outside:
        return None, False  # every reply the engine looks at is one the claim names
    bound = False
    if inside:
        named_value, named_mate, named_white = inside[0][1], inside[0][2], inside[0][3]
    elif len(rows) == 3 and rows[0][1] - rows[-1][1] >= MISTAKE and rows[-1][2] is None:
        # Not among the engine's three best: each claimed reply is at least as bad as the third one.
        named_value, named_mate, named_white, bound = rows[-1][1], None, None, True
    elif claim.get("named") and len(claimed) == 1:
        after = board.copy(stack=False)
        after.push(next(iter(claimed)))
        if after.is_game_over():
            return None, False
        res = _engine_lines(after.fen(), 1, movetime_ms, None if depth is None else depth - 1, deadline)
        line = ((res or {}).get("lines") or [None])[0]
        if not line:
            return None, False
        value, mate = _mover_value(line)
        named_value, named_mate, named_white = -value, (-mate if mate is not None else None), _white_pawns(line, after.turn)
    else:
        return None, False
    best = rows[0]
    side = "White" if board.turn == chess.WHITE else "Black"
    after_txt = f"after {claim['after']}" if claim.get("after") else "here"
    label = claim.get("named") or claim.get("kind") or "that reply"
    head = f"{after_txt} {side} is not forced to {'play' if claim.get('named') else 'make'} {label}"
    shown = claim.get("named") or (board.san(inside[0][0]) if inside else None)
    named_eval = f" against {_fmt(named_white)} after {shown}" if shown and named_white is not None else ""
    near = False
    # The named reply a mistake worse than the best: not the reply at all. Two mates for the mover, or the best
    # only a longer road to the same mate against it, are left alone.
    if best[0] not in claimed:
        mover_wins = best[2] is not None and best[2] > 0 and named_mate is not None and named_mate > 0
        both_mated = best[2] is not None and best[2] < 0 and named_mate is not None and named_mate < 0
        if not mover_wins and not both_mated:
            if best[1] - named_value >= MISTAKE:
                if not reveal_best:
                    return f"{head}: another reply is much better (engine) — do not call it forced or the only reply", near
                return (f"{head}: the best reply is {board.san(best[0])} ({_fmt(best[3])}{named_eval}, engine) — do "
                        "not call it forced or the only reply"), near
            near = best[1] - named_value >= FORCED_MISTAKE_BAND
    if bound or not claim.get("strict", True):
        return None, near  # «должны ответить dxe5» claims the best reply, and it is good enough
    for mv, value, mate, white in outside:
        # Mates are left alone here: in a mating line every reply may lose the same way, and the line the
        # coach tells is the main one («король вынужден взять, и Лh8#»).
        if mate is not None or named_mate is not None or abs(named_value) > FORCED_DECIDED:
            continue
        if abs(value - named_value) > INACCURACY:
            near = near or abs(value - named_value) <= FORCED_CONFIRM_BAND[1]
            continue
        if not reveal_best:
            return f"{head}: another reply is about as good (engine) — it is one good reply, not the only one", near
        return (f"{head}: {board.san(mv)} is about as good ({_fmt(white)}{named_eval}, engine) — it is one good "
                "reply, not the only one"), near
    return None, near


def _verify_one_reading(claim: dict, movetime_ms: int, reveal_best: bool, until: float) -> Optional[str]:
    board, claimed = claim["board"], set(claim["moves"])
    if board.is_game_over() or not claimed or all(mv in claimed for mv in board.legal_moves):
        return None  # forced by the rules themselves
    # K3 02.11: only the fixed-depth search decides, for and against the claim — a timed look let trap-legal's claim stand
    # in 1 run of 3 (its gap read 0.69–0.72 at 600 ms, 0.50 at depth 17), whatever the confirming search would have said.
    deadline = min(time.monotonic() + FORCED_CONFIRM_MAX_MS / 1000.0, until)
    return _forced_verdict(claim, _reply_rows(board, depth=FORCED_CONFIRM_DEPTH, deadline=deadline), reveal_best,
                           None, FORCED_CONFIRM_DEPTH, deadline)[0]


@_answer_check
def verify_forced_reply(claim: dict, movetime_ms: int = 300, reveal_best: bool = True,
                        until: Optional[float] = None) -> Optional[str]:
    """Why the reply *claim* says is forced is not, by the engine; None when it holds or the engine cannot say.

    *claim* comes from src/answer_check_rules.forced_reply_claim: the board, the move it follows, the replies
    claimed (one named move, or every king move / capture for «король обязан отойти», «вынуждены взять»),
    and *strict* — forced, not merely best («должны ответить»). Its *also* are the other readings of the same
    sentence (the line the sentences before built, where the moves of this one are legal too): the claim is
    wrong only when it is wrong in each of them, and then the line's own reading speaks. *reveal_best* off (a
    live game) keeps the engine's own reply out of the text. *until* (time.monotonic()): the caller's own bound when it
    is tighter than FORCED_TOTAL_MAX_MS (the voice check: what the site waits for). Never raises.
    """
    try:
        own = time.monotonic() + FORCED_TOTAL_MAX_MS / 1000.0  # every reading of the sentence within one budget
        until = own if until is None else min(own, until)
        issue = _verify_one_reading(claim, movetime_ms, reveal_best, until)
        for other in claim.get("also") or []:
            if issue is None:
                break
            if (until - time.monotonic()) * 1000 < movetime_ms * FORCED_MOVETIME_FACTOR:
                return None  # the sentence's time is spent: this reading says nothing, so the claim stands
            issue = _verify_one_reading(other, movetime_ms, reveal_best, until)
        return issue
    except Exception:  # noqa: BLE001 — a failed check never blocks the answer
        logger.debug("verify_forced_reply failed", exc_info=True)
        return None
