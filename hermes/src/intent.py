"""What the student wants from their words — decided in one place for text and voice (2026-10-15).

The voice coach's browser kept its own copies of the server's word rules (src/game_intent.py,
src/board_lock.py, the opening book's names) and they drifted: «Дай мне тактическую задачу» was a
puzzle for the text coach and nothing for the voice one, the voice board lock missed the strict level,
the order «opening, then famous game» was reversed (inventory 2026-10-15). Now the browser asks
here (POST /api/coach/voice/intent) and does what the answer says; the server's own steps use the same
readers. Every reader below ends on data — the board, the game, the opening book, the famous games —
where it can; the words only say which question to ask of them.
"""

from __future__ import annotations

import re
from typing import Optional

import chess

# «задачу на вилку», "a puzzle on pins", «реши задачу» with no puzzle on the board, "let's solve"
_PUZZLE_ON = re.compile(r"(?<![\w-])(?:задач(?:у|и|ку|ки)|упражнени[ея]|puzzles?)\s+(?:на|про|по|on|about|for)\s+(?P<theme>[^,.!?]+)",
                        re.IGNORECASE)
# «поставь позицию на связку», «покажи пример на вилку», "put up a position on pins": a position or an example
# asked for BY THEME is a puzzle of that theme — Alexander's voice test 23.10: «Да, поставь, пожалуйста, позицию на
# связку» was nobody's request (the model only said «посмотри на эту позицию», the board stayed). A request word
# must come first («в этой позиции на доске» is not one), and the theme is never the board itself.
_POSITION_ON = re.compile(
    r"(?<![\w-])(?:поставь\w*|поставить|покажи\w*|показать|дай\w*|давай(?:те)?|хочу|хотел\w*|хотим|загрузи\w*|выведи\w*|"
    r"подбери\w*|найди\w*|нужн\w+|можно|можешь|show|give|put|set\s+up|load|want|find|need|көрсет\w*|қой\w*|бер\w*)"
    r"(?:[\s,]+[\w-]+){0,4}?[\s,]+(?:позици[юия]|положени[ея]|пример\w*|example|position)\s+"
    r"(?:на|про|по|с|со|on|about|for|with)\s+(?!(?:доск|экран|board|screen))(?P<theme>[^,.!?]+)", re.IGNORECASE)
_SOLVE = re.compile(r"(?<![\w-])(?:реши\w*\s+(?:мне\s+)?задач\w*|давай\s+решать|solve\s+a\s+puzzle|let'?s\s+solve|"
                    r"есеп\s+шығар\w*)(?![\w-])", re.IGNORECASE)
_REVIEW = re.compile(
    r"(?<![\w-])(?:разбер[иё]\w*|разбор|проанализир\w*\s+(?:мою\s+|эту\s+)?парти\w*|где\s+я\s+ошиб\w*|мои\s+ошибк\w*|"
    r"что\s+я\s+сделал\s+не\s+так|(?:ойын|парти)\w*\s+талда\w*|review\s+(?:my\s+|the\s+|this\s+|our\s+)?(?:last\s+|latest\s+)?(?:saved\s+)?game|"
    r"analy[sz]e\s+(?:my\s+|the\s+|this\s+)?game|where\s+did\s+i\s+go\s+wrong|my\s+mistakes|"
    # the chip after a review, «Главная ошибка» (tester 20.11: after «Реванш» the coach asked for the game's record)
    r"главн\w*\s+ошибк\w*|решающ\w*\s+ошибк\w*|(?:biggest|main|decisive)\s+mistake|басты\s+қате\w*|ең\s+үлкен\s+қате\w*)",
    re.IGNORECASE)
_REVIEW_SIDE = re.compile(r"(?P<black>ч[её]рными|за\s+ч[её]рных|as\s+black|with\s+black)|"
                          r"(?P<white>белыми|за\s+белых|as\s+white|with\s+white)", re.IGNORECASE)
REVIEW_MIN_PLIES = 10
# The review word about one position, one move or one moment is a question about it, not the whole game's review:
# «разбери эту позицию», «разбор хода Nxe5», «где я ошибся на 20-м ходу», "review this move" (the turn then keeps the
# engine line of the position shown, which a game's review would replace).
_REVIEW_OF_A_PART = re.compile(
    r"(?<![\w-])(?:позици\w*|положени\w*|ход(?:а|у|ом|е)?|момент(?:а|е|ом)?|вариант\w*|лини[июя]|задач\w*|урок\w*|"
    r"position|move|moment|line|puzzle|lesson|позиция|жүріс\w*)(?![\w-])|"
    r"(?<![\w.])\d{1,3}\s*(?:\.|-?(?:м|й|ом|ого|th|st|nd|rd)(?![\w-]))", re.IGNORECASE)


def asks_game_review(text: str, pgn: Optional[str] = None) -> bool:
    """«Разбери партию», «где я ошибся?», "review my game" about the game in hand (*pgn*, when given, at least
    REVIEW_MIN_PLIES long) — not a question about one of its positions or moves. The server's review step then takes
    the game on the board (src/server.coach_chat, COACH_REVIEW_BOARD)."""
    t = text or ""
    if not _REVIEW.search(t) or _REVIEW_OF_A_PART.search(t):
        return False
    return pgn is None or _plies(pgn) >= REVIEW_MIN_PLIES
# A concept asked about: «что такое связка», «объясни вилку», «покажи пример», "what is a pin"
_CONCEPT = re.compile(
    r"(?:что\s+так(?:ое|ая|ой|ие)|объясни|расскажи\s+(?:мне\s+)?(?:про|о|об)(?![\w-])|покажи\s+(?:мне\s+)?(?:пример|как)|"
    r"пример\w*\s+\w+|что\s+значит|как\s+(?:играть|использовать|работает)|деген\s+не|түсіндір|мысал|what\s+is|"
    r"what's\s+an?(?![\w-])|explain|show\s+me\s+(?:an?\s+)?example|example\s+of)", re.IGNORECASE)


# «Покажи рокировку», «покажите мне на доске связку»: a thing asked to be shown is a concept request when it is a
# topic by its own name — a module or a lesson of the site's programme, a topic of the base (the lookup decides, not
# a list of words: «покажи лучший ход», «покажи план» name none and stay questions). Real-page run 11.11: «Покажи
# рокировку» was nothing here, and the lesson's diagrams stayed unseen.
_SHOW_THING = re.compile(r"(?<![\w-])(?:покажи(?:те)?|show\s+me|көрсет(?:ші|іңіз)?)(?![\w-])", re.IGNORECASE)


def _shows_a_topic(text: str) -> bool:
    if not _SHOW_THING.search(text) or len(text.split()) < 2:
        return False
    try:
        from src.tools.knowledge_topics import names_a_topic

        return names_a_topic(text)
    except Exception:  # noqa: BLE001 — the lookup is a bonus: the words stay what they were
        return False


def _plies(pgn: Optional[str]) -> int:
    from src.openings_book import _split_moves

    try:
        return len(_split_moves(re.sub(r"\[[^\]]*\]|\{[^}]*\}", " ", pgn or "")))
    except Exception:  # noqa: BLE001
        return 0


# «Ну, с шесть», «я пойду конь за шесть»: the words are one move, once the fillers in front are dropped — the
# text path's move_attempt (src/game_intent.py), so a question about a square or «ладно» is never read as one.
_MOVE_LEAD = re.compile(r"^(?:(?:ну|так|хорошо|ладно|давай|тогда|я|пойду|хожу|сыграю|играю|ход|ставлю|мой|пожалуй|наверное|"
                        r"может|быть|эм|ээ|ok|okay|i|play|go|let's|lets|move)\s+)+", re.IGNORECASE)


def _looks_like_a_move(text: str) -> bool:
    from src.game_intent import move_attempt
    from src.move_text import spoken_squares

    t = spoken_squares((text or "").strip().rstrip(".!?"))
    t = re.sub(r"\s+", " ", re.sub(r"[,—–-]+", " ", t)).strip()
    return move_attempt(_MOVE_LEAD.sub("", t))


def read_intent(text: str, *, fen: Optional[str] = None, pgn: Optional[str] = None,
                live_game: bool = False, finished_game: bool = False, puzzle_on_board: bool = False,
                puzzle_queue: bool = False, just_played: Optional[tuple[str, str]] = None) -> dict:
    """{"kind": …, …} — what *text* asks for, in the order a coach would hear it:

    game_command (resign / takeback / draw / restart), game_request (color, elo), move (san) or idea (in a
    game), fact (the present state of the chess world — champion, ratings), puzzle (theme), review (side),
    famous_game (key), opening (name), board (a question about the position in front of the student —
    nothing replaces it), concept (topic), none.
    """
    from src.board_lock import _board_lock_level, wants_new_puzzle
    from src.game_intent import game_command, game_request, game_wish, is_idea

    t = (text or "").strip()
    if not t:
        return {"kind": "none"}
    command = game_command(t)
    asked = game_request(t) if live_game else None
    if asked and not asked.get("from_here"):
        # A new game asked for while one is on («хочу сыграть с самым сильным ботом 2500», voice 2026-10-15):
        # the game's «New game», with the named colour and strength — not a level change, not a refusal. «Давай
        # сыграем с этой позиции» during a game is no new game: the position on the board is the game's (04.12).
        command = "restart"
    from src.tools.game_play import POST_GAME_COMMANDS

    if command and (live_game or (finished_game and (command == "restart" or command in POST_GAME_COMMANDS))):
        out = {"kind": "game_command", "command": command}
        if command in ("restart", "level"):
            out.update(game_wish(t))  # «сыграем ещё раз чёрными», «играй посложнее»
        return out
    if not live_game:
        req = game_request(t)
        if req:
            return {"kind": "game_request", **req}
    if live_game:
        board = None
        try:
            board = chess.Board(fen) if fen else None
        except ValueError:
            board = None
        if board is not None:
            from src.move_text import moves_in, one_move

            if is_idea(t):
                named = moves_in(t, board)
                return {"kind": "idea", "moves": [m["san"] for m in named]} if named else {"kind": "none"}
            if len(t.split()) <= 8:
                san = one_move(t, board)
                if not san and just_played:
                    # The model's own make_game_move played these words a moment before this reading (prod Live run
                    # 28.10: «конь f3» was then read on the new position, came out «unclear», and the coach was told
                    # NOTHING was played while it had been): the same move, so the game answers «already played».
                    try:
                        before = chess.Board(just_played[0])
                        if one_move(t, before) == just_played[1]:
                            return {"kind": "move", "san": just_played[1]}
                    except ValueError:
                        pass
                if not san and _looks_like_a_move(t):
                    # «с шесть», «конь за шесть» that no reading turns into a legal move: say so, do not pretend
                    # (Alexander's phone, 25.10 — the model answered «отличный ход» to nothing).
                    return {"kind": "unclear_move", "text": t}
                if san:
                    return {"kind": "move", "san": san}
        return {"kind": "none"}  # the board is the game's: no example, no puzzle goes up
    from src.current_facts import asks_current_facts

    if asks_current_facts(t):
        # «кто сейчас чемпион мира?»: the site fetches the facts now (current_facts) — the voice model's
        # memory ends before Gukesh (Alexander's screenshot, 20.10).
        return {"kind": "fact"}
    theme_m = _PUZZLE_ON.search(t) or _POSITION_ON.search(t)
    if wants_new_puzzle(t) or theme_m or (_SOLVE.search(t) and not puzzle_on_board):
        return {"kind": "puzzle", "theme": theme_m["theme"].strip() if theme_m else None}
    if puzzle_queue:
        from src.tools.puzzles import NEXT_IN_QUEUE

        if NEXT_IN_QUEUE.search(t):
            # «Дальше» after «дай три задачи»: the next one of the queue (src/tools/puzzles, 21.10) — or, after the
            # last puzzle of a warm-up, its ending (Session.next_puzzle_due, src/warmup.py, 18.11).
            return {"kind": "puzzle", "theme": None}
    if puzzle_on_board:
        from src.tools.puzzles import asks_solution

        if asks_solution(t):
            # «Сдаюсь, покажи решение» on the puzzle: the solution is the system's to show (src/tools/puzzles
            # puzzle_solution, 23.10 — the model told Qh1# for a puzzle solved by Nh3#).
            return {"kind": "solution"}
    if _REVIEW.search(t) and _plies(pgn) >= REVIEW_MIN_PLIES:
        side = _REVIEW_SIDE.search(t)
        return {"kind": "review", "side": (None if not side else "black" if side["black"] else "white")}
    from src.famous_games import famous_game

    famous = famous_game(t)
    if famous:
        return {"kind": "famous_game", "key": famous["key"], "name": famous["name"]}
    from src.openings_book import named_opening

    opening = named_opening(t)
    if opening:
        return {"kind": "opening", "name": opening}
    keep, _strict, _why = _board_lock_level(t, bool(fen), False, fen)
    if keep:
        return {"kind": "board"}
    from src.question_position import endgame_theory

    if endgame_theory(t):
        # «ферзь против ладьи — это выигрыш?», «как поставить мат двумя слонами»: a textbook endgame named by
        # its material — get_topic builds its position on the hidden board (2026-10-20).
        return {"kind": "concept", "topic": t}
    if _CONCEPT.search(t) and len(t.split()) >= 2:
        return {"kind": "concept", "topic": t}
    if _shows_a_topic(t):
        return {"kind": "concept", "topic": t}
    return {"kind": "none"}
