# ADR-0006: The coach's server owns what the student is doing; the screen tells it what it shows

- **Status:** Proposed
- **Date:** 2026-11-29
- **Deciders:** Asan Sabitov
- **Tags:** `coach, hermes, frontend, mobile, state`

## Context

Eleven tester reports in thirteen days (16–28.11), 142 items. What the coach says about chess converged (two reports
with no chess error). What did not converge is what happens *between* the things a student does in one chat — a warm-up,
a question, a game, its review, a lesson's task: 44 of the 142 items, and the same seams came back in five reports each
(the warm-up's pause and return; the review after a game).

Three facts of the code explain it:

1. **A task reached the board through six doors, and each kept its own books.** The request in words (the turn's step or
   the model's `get_puzzle`), a lesson opened with its first task (`get_lesson`), the model's own `board_control
   set_puzzle`, a warm-up, the queue of «дай три задачи», the voice tools. Only `get_puzzle` wrote the list of shown
   puzzles; only the warm-up knew solved from shown. A task that came in by one door was a stranger at the next: the
   lesson «Слон» put its first task up, the student solved it, pressed «Дальше», and got it again as «the first task of
   the set» (28.11).
2. **Where the student is was read off the board's position.** A puzzle panel closed with ✕ leaves the pieces where they
   were, so the puzzle was «still being solved» and «дальше» skipped it (28.11).
3. **The mode lives on the screen** — `explore | puzzle | play | moments | viewer` in the site's page and the app's
   screen — **and was never sent.** The two clients hold the same state under the same protocol; neither tells the
   server when it changes without a request (✕, a review started, a card's «Решить»).

Each report was answered with a correct fix for its case, at its door. The cases are instances of these three.

## Options considered

1. **Keep fixing per case** — fastest per report. The warm-up alone had grown to eight flags over five fixes; the
   twelfth report would bring the neighbouring cases.
2. **Server-driven screen** — the server sends the whole activity and the clients only render it. Removes the class, but
   rewrites both clients' coach screens (≈4 000 lines) under a tester who reports daily; old app builds on phones would
   need a second protocol anyway.
3. **One record on the server, written where every door passes, and an echo of the screen with every question** — the
   server keeps the state; the screen keeps drawing as it does and says what it shows.

## Decision

Option 3.

- **One record of tasks per session** (`hermes/src/tasks.py`). A task is known by its position (its id is kept when a
  door gives one) and is in one state: `up`, `solved`, `shown`, `left`. It is written at the two places every door
  passes — a `set_puzzle` applied to a board, a board saved — not at the doors. Solved is read off the position the
  page saves, for every task. «Seen» for the next request is asked of the record, so no door can hand out a task
  another door has shown; a task named in the student's words goes up again from it.
- **«Where the student is» is asked of the puzzle board and the record**, not of the position: a board that merely shows
  a puzzle's position is not that puzzle being solved.
- **The screen says what it shows** — `screen: {mode, puzzle: {fen, solved, step}}` in `POST /api/coach/chat` — and saves
  the board when the puzzle panel is closed. `tasks.reconcile` checks the record against it at the start of the turn
  (panel closed → the task is left; solved before the board's save arrived → solved; a puzzle the page re-opened by
  itself → the board is that puzzle again). A client that sends no `screen` is read as before.
- **A lesson on the board is what «Дальше» goes on with**: its other tasks are lined up, under the ids every other door
  knows them by.
- **The warm-up's break is said at the end of the turn that replaced its puzzle**, whatever replaced it — one rule
  where every door ends, instead of a note at each door.
- **The scenarios are code** (`hermes/tests/scenarios`, `tests/support/screen.py`): the student's side of every seam,
  request for request as the two clients make them, against the real server with the model stubbed, for the client of
  today and for one before it. Of the 28 flow items of the eleven reports that the server decides, 22 are played
  there; the rest are named with what holds them instead (`hermes/tests/scenarios/COVERAGE.md`).

## Consequences

- **Positive:** the two findings of 28.11 and their neighbours are closed as a class (any door, any way of leaving a
  puzzle). The scenarios found three more before a tester did: the coach's own position over a warm-up's puzzle went
  unsaid until the next turn; the app's card «Решить» got a new puzzle instead of the one named; in voice a puzzle was
  never a puzzle board (no solution to guard, no task to count). A release is preceded by the seams being played, not
  only the parts being tested.
- **Negative:** one more field on the chat request, to be kept by both clients and the site's proxy (the contract test
  `frontend/src/app/api/coach/__tests__/seam.contract.test.ts` holds it). `tests/support/screen.py` is a third
  description of the clients' protocol: it reads the buttons' words from `frontend/messages/ru.json`, but its reducer
  must be kept in step with `useCoachBoard.ts` / `coach-board.ts` by hand.
- **Old clients:** an app build before 29.11 cannot say its panel is closed — that one run (✕, a question, «дальше»)
  stays as it was until the build is updated; everything decided by the record alone works for it too.
- **Found by the first live run of the scenarios (29.11) and closed with the same record:** the coach's words named a
  move of the puzzle the student was still solving («ищи жертву ладьи: Rf1+») — the board's arrows had a guard, the
  words had the prompt. `solution_guard.solution_split` gives the answer check the moves still to be found, and a
  sentence that names one (in notation or in words) is not shown (`answer_check_more._solution_told_issues`).
- **Follow-ups (not done here):**
  - ~~the record, the queue and the warm-up live in the process and are lost when Hermes restarts~~ — done the same
    day: `coach_sessions.coach_state` (migration `020`, optional: without the column the state stays in memory);
  - the step-by-step review («moments») is still the screen's alone — the server does not know a review is being
    walked, which moment is shown, or its score;
  - ~~the board's save echoes positions the server itself has just set, and a stale echo can undo the server's next
    position~~ — done the same day: the clients take such a position as saved (`positionAfter`), and the server
    passes over a save that belongs to a task the board no longer holds (`tasks.late_save`);
  - ~~the Live voice page sends no `screen`~~ — done the same day: its intent and tool requests carry it;
  - ~~a lesson's task solved at the coach is not credited in the lesson~~ — done 30.11 by the owner's word:
    `hermes/src/lesson_credit.py` writes the row the lesson page writes (`user_puzzle_progress`) when the record says
    a lesson's task was solved, and reads it so that a task solved in the lesson is not handed out; the lesson's own
    completion and XP stay the lesson page's. Off with `COACH_LESSON_CREDIT=0`.

## Notes

- Catalogue of the reports and their scenarios: `ChessApp/docs/tester-reports/` (outside this repository).
- Maps of the two clients' state (29.11) are summarised in `hermes/tests/support/screen.py`.
