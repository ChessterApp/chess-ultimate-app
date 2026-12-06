# tug-of-war

Puzzle race with a rope: two teams on a smartboard, or **You vs Chesster** (the zebra bot).

- Source: `frontend/src/components/tug-of-war/` (`SetupScreen.tsx`, `MatchScreen.tsx`,
  `ArenaMatch.tsx`, `ArenaRope.tsx`, `TugBoard.tsx`, `matchParts.tsx`), `src/lib/tug-of-war/`
  (`prefetch.ts`, `queues.ts`, `gameReducer.ts`, `bot.ts`, `adaptive.ts`).

## Sub-features
Team vs Team ("Start match"), You vs Chesster with fixed zebra ranks (`zebra-baby` … `zebra-grandmaster`)
or Adaptive (`zebra-adaptive`, level meter), side prompt, leave dialog, result card with Rematch.

## How to get to it (user POV)
`/games` → Tug of War, or `/games/tug-of-war` directly. Public route (smartboard use without
sign-in).

## Preconditions
None. Journey runs **signed out** (`tug-of-war.guest.spec.ts`). Desktop viewport (≥ 768 px)
renders the bot match as `ArenaMatch` (`[data-testid=tug-arena]`), which the journey relies on.

## Driving it with Playwright
1. `openPage('/games/tug-of-war')`, then check `[data-testid=tug-back]` is visible.
2. Click the radio `tugOfWar.mode.bot.title` ("You vs Chesster" / "Ты против Chesster").
3. Click `[data-testid=zebra-baby]` (rated 500, slow enough not to move the rope first). In bot
   mode a card click starts the match; there is no Start button.
4. My board is the **first** `cg-board` in `tug-arena`; the zebra's view-only board is inside
   `tug-bot-board`. The journey records every `GET /api/puzzles/tug/pack` response (the queues are
   shuffled, so the response order doesn't tell which puzzle is mine). It matches the board via
   `cgKey` (`fen` here already has the solver to move) and plays `moves[0], moves[2]…`.

## End state that proves it works
`[data-testid=tug-rope-knot]` `data-rope` rises above its value before the solve (−5…+5,
positive = me ahead). Screenshots: `match-started`, `rope-moved`.

## Side effects / read-only rule
No server writes: only `GET /api/puzzles/tug/pack`, plus localStorage (adaptive estimate, mute)
and analytics. The journey leaves the match running; the browser closes with it.

## Gotchas
- A legal but wrong move counts as a wrong attempt; after 3 the puzzle is skipped and the rope
  does not move.
- The zebra solves on its own clock and can pull the rope negative. Against Baby Zebra this is
  rare within the few seconds the solve takes.
- On mobile widths there are no arena testids; the rope is plain `+N` text.
