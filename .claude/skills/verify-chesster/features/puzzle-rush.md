# puzzle-rush

Timed tactics run. `/puzzle` **is** Puzzle Rush (92c8214d replaced the classic trainer;
d842ea90 relabelled the back link). `/games/puzzlerush` renders the same `<PuzzleRush />`.

- Source: `frontend/src/app/puzzle/page.tsx`, `src/components/puzzle-rush/` (`PuzzleRush.tsx`,
  `ModeSelect.tsx`, `RushBoard.tsx`, `RunTiles.tsx`, `ResultsModal.tsx`),
  `src/lib/puzzle-rush/` (`usePuzzleRush.ts`, `runReducer.ts`, `storage.ts`, `api.ts`).

## Sub-features
Modes `3min` / `5min` / `survival`, guest vs signed-in scoring, leaderboard tab, rules dialog,
results modal, school rank (family accounts).

## How to get to it (user POV)
Sidebar "Puzzles" (ru "Задачи"), or open `/puzzle` directly. Public route: guests can play, and
their scores stay in localStorage.

## Preconditions
None. Journey runs **signed out** (`puzzle-rush.guest.spec.ts`). Needs the backend for
`GET /api/puzzlerush/pack` (fetched on mount, before Start).

## Driving it with Playwright
1. `openPage('/puzzle')`. A fresh profile always gets the rules `role=dialog`: click its
   `puzzleRush.rules.close` button ("Close" / "Закрыть").
2. Click `[data-mode="3min"]` (`button[role=radio]` inside the `tabs.play` radiogroup).
3. Click the `puzzleRush.start` button ("Start Rush →" / "Начать →"). A ~3.75 s countdown runs,
   then the opponent's setup move `moves[0]` is applied (`square.last-move` appears).
4. Board: `getByTestId('rush-board').locator('cg-board')`, chessground with no FEN in the DOM.
   The journey records every `GET /api/puzzlerush/pack` response, reads the board via `cgKey`
   (`board.ts readBoard`) and finds the puzzle whose `fen` + `moves[0]` matches. It then plays
   `moves[1], moves[3]…` click-click, waiting for each auto-reply.

## End state that proves it works
`[data-testid=rush-score]` goes `0 → 1`, `rush-grid` has one `[data-result=solved]`, three
`[data-testid=heart]` remain, and `[data-testid=rush-timer]` has ticked down from `3:00`.
Screenshots: `run-started`, `puzzle-solved`.

A wrong move would show `badge-fail` and leave one `heart-gone`. That also proves the UI reacts,
but the journey plays the real solution.

## Side effects / read-only rule
- No request per move: moves are judged client-side.
- The run **ends** on 3 strikes, timeout or "⚑ Quit". A guest's best then goes to
  `localStorage['puzzleRush.guestBests']` (throwaway profile). A **signed-in** run POSTs
  `/api/puzzlerush/runs/finish`, and the localStorage outbox re-sends unsent runs on the next load.
  Never finish a run as e2e-bot. The journey stops mid-run, with ~2:59 left.

## Gotchas
- Locale defaults to ru on the VPS/Vercel, so match labels with `inAnyLocale`. "Start" carries a
  trailing "→", so the anchored `anyLocale` won't match.
- Black-to-move puzzles flip the board; `clickMove` reads `.orientation-black`.
- A promotion in the solution line is unsupported by `clickMove`; the journey fails with that
  message (rare in the first, easiest puzzle).
