# play-vs-bot

Play a casual game against a rated bot (Maia ≤ 2000, Stockfish above).

- Source: `frontend/src/app/play/page.tsx`, `src/components/play/` (`BotGrid.tsx`, `BotCard.tsx`,
  `GameSetup.tsx`, `GameHeader.tsx`, `GameDock.tsx`, `LeaveGameDialog.tsx`),
  `src/hooks/useLeaveGameGuard.ts`, `src/lib/maia/serverFallback.ts`.

## Sub-features
Bot roster by world (`[data-testid=roster-section-<key>]`), colour pick (white/random/black),
hints, takeback, resign, flip board, game-end modal with "Start review" (`POST /api/review`),
play-a-friend (flag `NEXT_PUBLIC_ONLINE_PLAY_ENABLED`, not covered).

## How to get to it (user POV)
Sidebar "Play" (ru "Играть") → `/play`, then click a bot card. The URL becomes
`/play?phase=setup&bot=<id>` (deep-linkable). Click "Play against {name}"
(`bots.play.playAgainst`).

## Preconditions
Signed in as **e2e-bot** (`play-vs-bot.bot.spec.ts`). `/play` is public, but the journey covers
the signed-in path that the smoke `auth/play.spec.ts` lobby check already exercises.

## Driving it with Playwright
1. `openPage('/play')`. First card: `section[aria-labelledby="play-bots-heading"] [role="button"]`
   (div with role=button, no testid). Its `img[alt]` is the bot's name.
2. Setup: the colour radios default to white. Click `getByRole('button', { name: inAnyLocale(m => m.bots.play.playAgainst) })`.
3. Board: `getByTestId('game-screen').locator('cg-board')`. Wait for the start position
   (`board.ts expectPosition`), then `clickMove('e2e4')`.
4. Bot reply arrives ~500 ms + engine time later. Poll `readBoard` until it differs from the
   position after e4.
5. Abandon: accept the `beforeunload` dialog (leave-game guard, armed after the first move) and
   `goto('/games')`.

## End state that proves it works
The rendered position changes twice: start → after e2-e4 → after the bot's reply.
`notes.squaresChangedByBot` lists the reply's squares. Screenshots: `game-started`, `bot-replied`.

## Side effects / read-only rule
- **No game row is created on start, per move, or on leave.** `startGame` resets local chess.js
  state and calls `track(BOT_GAME_STARTED)`, which is PostHog only. Game end and resign are local
  plus PostHog. Nothing under `components/play` calls `/api/games`, Supabase or PowerSync.
- The only server write is "Start review" in the end modal (`POST /api/review`). The journey
  never finishes a game.
- Allowed through the write guard: `POST /api/maia/move`, Maia's stateless server fallback
  while the in-browser ONNX model loads.

## Gotchas
- The first load downloads Maia ONNX and Stockfish wasm. Bot replies can take 10–30 s on a cold
  VPS (timeout 60 s).
- `page.goto` after a move hits the leave guard's `beforeunload`. Without a dialog handler,
  Playwright dismisses it and navigation is cancelled.
