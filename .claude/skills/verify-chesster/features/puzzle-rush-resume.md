# puzzle-rush-resume

Leaving Puzzle Rush mid-run pauses it: coming back shows a **"Run paused"** card (mode, solved,
hearts left, time left / time used) with **Resume** and **End run**. The clock is stopped while
away. Same device only (localStorage `puzzleRush.savedRuns`).

- Source: `frontend/src/lib/puzzle-rush/savedRun.ts` (store, owner, tab lease, 24 h expiry),
  `runReducer.ts` (`snapshotRun`, `RUN_RESTORED`, `RUN_CLOSED`, GO rebases the clock),
  `src/hooks/usePuzzleRush.ts` (save on change / heartbeat / unmount / pagehide, `resume`,
  `endPaused`), `src/components/puzzle-rush/PausedCard.tsx`.

## How to get to it (user POV)
Start a rush on `/games/puzzlerush` (or `/puzzle`), then open another section (sidebar), reload,
or close the tab. Back on the page, the card replaces the mode select.

## Preconditions
None. Guest journey (`puzzle-rush-resume.guest.spec.ts`); backend for `GET /api/puzzlerush/pack`.

## Driving it with Playwright
1. `openPage('/games/puzzlerush')`, close the rules dialog, `[data-mode="3min"]`, Start.
2. Solve two puzzles (`findOnBoard` + `solveLine`, as in puzzle-rush), wait for the next
   puzzle's setup move, record score / `[data-testid=heart]` count / `rush-timer` / `readBoard`.
3. Leave: sidebar `nav a[href="/learn"]` (client-side nav, the page unmounts), wait 6 s,
   `page.goBack()`.
4. `[data-testid=rush-paused]`: `rush-paused-solved`, `rush-paused-hearts` (`2 / 3` style),
   `rush-paused-time` (m:ss). Click `puzzleRush.paused.resume`.
5. After the 3-2-1: same score, hearts and board placement; timer within 3 s of the value before
   leaving (not 6 s+ less). Quit → `rush-results`.
6. Play Again, solve two more, `page.reload()`, wait 6 s, same checks, Quit.

## End state that proves it works
Both times: the card shows the left run, and the resumed run has the same score / hearts /
position with the time away not charged. Notes `nav.before/card/after`, `reload.before/card/after`
hold the clock values. Screenshots: `paused-nav`, `resumed-nav`, `paused-reload`.

## Side effects / read-only rule
Guest only: finishing writes `localStorage['puzzleRush.guestBests']` in the throwaway profile;
no `/api/` write. Never run this signed in as e2e-bot (finishing a signed-in run POSTs
`/runs/finish`).

## Gotchas
- The card appears only after Clerk has loaded (the owner must be known).
- The run clock keeps running if the tab is merely hidden; only leaving the page pauses it.
- Labels: match with `inAnyLocale` (site serves ru by default).
