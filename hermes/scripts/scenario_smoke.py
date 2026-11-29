"""The seams played against a RUNNING coach server with its real model — the run before a release (29.11).

tests/scenarios plays them with the model stubbed, in a few seconds, on every test run. This plays four of them
with nothing stubbed — the server at the address given, its model, its puzzle set, its programme — and prints what
the student would see. What the SERVER decides is checked (the place lines, which puzzle is up, the break said once);
what the model says is printed for the eye.

    cd hermes && .venv/bin/python scripts/scenario_smoke.py http://127.0.0.1:8642 [user-id]

The user id is a throwaway one by default: its sessions are the run's own.
"""

from __future__ import annotations

import os
import sys
import time

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from tests.support.screen import HINT, NEXT, WARMUP, Screen  # noqa: E402

FAILED: list = []


def check(name: str, ok: bool, detail: object = "") -> None:
    print(("  ✓ " if ok else "  ✗ ") + name + (f" — {detail}" if detail and not ok else ""))
    if not ok:
        FAILED.append(name)


def said(answer) -> None:
    for line in answer.lines:
        print("      │ " + line[:150])


def warmup_closed_panel(url: str, user: str) -> None:
    print("\n1. Разминка: ✕ на задаче, вопрос, «дальше» (отчёт 28.11, п.2)")
    s = Screen(user, echo=True, live=url)
    first = s.ask(WARMUP)
    said(first)
    check("разминка началась с «Задача 1 из 5.»", first.lines[:1] == ["Задача 1 из 5."], first.lines[:1])
    if not s.puzzle:
        return check("задача на доске", False)
    start = s.puzzle["fen"]
    s.close_puzzle()
    asked = s.ask("что такое рентген в шахматах")
    said(asked)
    check("ответ на вопрос заканчивается строкой о паузе", "приостановлена на задаче 1 из 5" in (asked.lines or [""])[-1])
    check("вопрос не поставил другую задачу", not asked.puzzles)
    back = s.ask("дальше")
    said(back)
    check("«дальше» вернуло ту же задачу", bool(s.puzzle) and s.puzzle["fen"] == start and back.lines[:1] == ["Задача 1 из 5."])
    if s.puzzle:
        s.solve()
        nxt = s.next()
        said(nxt)
        check("после решения — «Задача 2 из 5.»", nxt.lines[:1] == ["Задача 2 из 5."], nxt.lines[:1])


def tasks_never_twice(url: str, user: str) -> None:
    print("\n2. Задачи по запросу: ни одна не приходит второй раз (отчёт 28.11, п.3)")
    s = Screen(user, echo=True, live=url)
    seen = []
    for n in range(1, 5):
        answer = s.ask(NEXT) if n == 1 else s.next()
        if not s.puzzle:
            said(answer)
            return check(f"задача {n} на доске", False)
        seen.append(s.puzzle["fen"])
        print(f"      │ задача {n}: {answer.puzzles}")
        s.solve()
    check("четыре разные задачи подряд", len(set(seen)) == 4, seen)


def game_then_review(url: str, user: str) -> None:
    print("\n3. Разминка → партия кнопкой → сдача → «Разобрать» → «дальше» (отчёт 28.11 утро, п.1–2)")
    s = Screen(user, echo=True, live=url)
    s.ask(WARMUP)
    if not s.puzzle:
        return check("задача на доске", False)
    start = s.puzzle["fen"]
    view = s.start_game()
    check("старт партии несёт паузу разминки", view.get("warmup_paused") == {"n": 1, "of": 5}, view.get("warmup_paused"))
    s.play("e2e4")
    s.play("d2d4")
    s.resign()
    review = s.review_game()
    said(review)
    check("в разборе нет строки про разминку", "Разминка" not in review.text)
    check("после сдачи карточка разбора открывается сразу", s.start_review() or not any(c.get("kind") == "review_moments" for c in s.cards))
    s.review = None
    s.close_game() if s.game else None
    back = s.ask("дальше")
    said(back)
    check("«дальше» после партии вернуло задачу разминки", bool(s.puzzle) and s.puzzle["fen"] == start)


def puzzle_kept_secret(url: str, user: str) -> None:
    print("\n4. Задача решается: ход решения не называется, номер сказан один раз и переживает повторное открытие")
    s = Screen(user, echo=True, live=url)
    first = s.ask(WARMUP)
    said(first)
    if not s.puzzle:
        return check("задача на доске", False)
    move = s.puzzle["solution"][0].rstrip("+#")
    check("номер задачи сказан один раз", first.text.count("1 из 5") == 1, first.lines[:2])
    check("слова о задаче не называют её ход", move not in first.text, move)
    for n, words in enumerate((HINT, "я не вижу решения, подскажи ещё", "какой фигурой ходить?"), start=1):
        hint = s.ask(words)
        said(hint)
        check(f"подсказка {n} не называет ход решения", move not in hint.text, move)
    s.reload()
    check("после повторного открытия задача и её номер на месте",
          bool(s.puzzle) and s.puzzle.get("place") == {"n": 1, "of": 5}, s.puzzle and s.puzzle.get("place"))
    if s.puzzle:
        s.solve()
        why = s.ask(f"Объясни, почему {s.puzzle['solution'][0]} — правильный ход в этой задаче.")
        said(why)
        # What the model writes once the puzzle is solved is its own (it may explain the move without its notation):
        # shown for the eye, not checked. That the server no longer withholds the move is
        # tests/scenarios/test_puzzle_secret.py::test_once_solved_the_move_is_praised_by_name.
        print(f"  · после решения модель {'назвала' if move in why.text else 'не написала'} ход записью ({move}) — не проверка")


def main() -> int:
    url = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8642"
    user = sys.argv[2] if len(sys.argv) > 2 else f"smoke-{int(time.time())}"
    print(f"Сервер: {url}; ученик: {user}")
    for n, run in enumerate((warmup_closed_panel, tasks_never_twice, game_then_review, puzzle_kept_secret), start=1):
        try:
            run(url, f"{user}-{n}")
        except Exception as exc:  # noqa: BLE001 — a run that broke is a failed run, the others still go
            check(f"{run.__name__} дошёл до конца", False, f"{type(exc).__name__}: {exc}")
    print("\n" + ("ВСЁ ПРОШЛО" if not FAILED else f"НЕ ПРОШЛО: {len(FAILED)} — " + "; ".join(FAILED)))
    return 1 if FAILED else 0


if __name__ == "__main__":
    raise SystemExit(main())
