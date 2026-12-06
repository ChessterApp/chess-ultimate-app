# coach

Hermes AI chess coach: a chat with board context, voice mode, attachable games/positions.

- Source: `frontend/src/app/coach/page.tsx`, `src/components/coach/` (`CoachChat.tsx`,
  `Composer.tsx`), `src/lib/coach/session-storage.ts`, `src/components/UpgradePrompt.tsx`.

## Sub-features
Text chat (streaming), voice (Gemini Live, `voice-toggle`), modes / step flows, tool-result cards,
boards per session, 👎 feedback sheet.

## How to get to it (user POV)
Sidebar "AI Coach" (ru "ИИ Тренер") → `/coach`.

## Preconditions
- Signed in (signed out → redirected to `/sign-in`). Journey runs as **e2e-bot** (`coach.bot.spec.ts`).
- An **active subscription** (e2e-bot has none as of 2026-12-06, so the journey reports `blocked`). Without one, `UpgradePrompt` ("Unlock Full Access",
  `upgradePrompt.title`) replaces the chat and the journey fails at its first step. That is a
  missing precondition for the bot, not an app bug.
- `requireAccess('/coach')` redirects frozen/expired members to `/dashboard?locked=…`.

## Driving it with Playwright
1. `openPage('/coach')`. Composer: `[data-testid=coach-composer]`. Textarea:
   `getByRole('textbox', { name: inAnyLocale(m => m.coach.inputPlaceholder) })`.
2. With an empty field and voice support (Chromium), the right button is the mic
   `[data-testid=voice-toggle]` and `composer-send` isn't rendered.
3. Type a question, then `[data-testid=composer-send]` is enabled.
4. Clear the input. **Never press Enter or click send.**

## End state that proves it works
The chat UI renders for a signed-in, subscribed user. The input is enabled, the send button is
enabled after typing, and the input is cleared without sending. Screenshots: `coach-ready`,
`send-enabled`.

A full journey (send → streamed reply → tool cards) needs a **write-allowed test account**. Each
message costs LLM money and creates a session (`POST /api/coach/chat`), so it is out of scope for
the shared e2e-bot.

## Side effects / read-only rule
- On load, `coachApi.prewarmEngine` POSTs `/api/coach/voice/engine-note` (Hermes cache warm-up).
  The write guard aborts it, so expect it under `blockedWrites`.
- No session is created on mount. With a stored `coach-session-id:<userId>` in localStorage, the
  page would read boards and could `PATCH` board positions. Fresh storage state avoids that, and
  the guard would block it anyway.

## Gotchas
- `composer-send` only exists once there is text, while voice is supported.
