# IMPOSSIBLE.md

Things we have treated as impossible, too expensive or "not now" for Chesster.
Each one is a bet that can go stale. Agents and models get better every month, so we
re-test every entry instead of trusting the old "no".

**Rules**
- Each entry needs: the assumption, why we believe it, the cheapest test that could prove it wrong, and when to re-test.
- Re-test every entry once a month, and whenever a new model or a new platform feature ships.
- If a test proves an entry wrong, move it to "Disproved" with the commit or evidence. Don't delete it: the list of things we were wrong about is the useful part.
- New "we can't do X" claims made in chat or in a Ralph report go here, not into memory notes.

Last full review: 2026-12-07 (first draft, from code and notes)

---

## Open

### 1. Importing a chess.com game from its link
- **Assumption:** the server can't load chess.com games, so Hermes refuses chess.com links (`unreachable:Chess.com`).
- **Why we believed it:** chess.com's website returns 403 (Cloudflare) to this server, even with login cookies.
- **New evidence (2026-12-07):** the website still returns 403, but the public API (`api.chess.com/pub/player/<user>/games/<yyyy>/<mm>`) returns 200 from the same server. Those monthly archives include each game's PGN and URL.
- **Cheapest test:** for a pasted game link, get the players from the page title or ask the user for their username, fetch that month's archive from the public API and match the game by URL. One script, one real link.
- **Re-test:** now. This looks like it can be disproved.

### 2. Sign-in with a Kazakh phone number (+7) or WhatsApp codes
- **Assumption:** users can't sign in with a +7 phone number or get codes over WhatsApp.
- **Why we believe it:** Clerk blocks +7 phone sign-in for all apps, and WhatsApp isn't enabled for our instance. Neither can be changed from the CLI or config; it needs Clerk support.
- **Cheapest test:** ask Clerk support about both, with the +7 WhatsApp price. Separately, check whether the Telegram sign-in branch (`feat/phone-telegram-auth`) already covers the same users.
- **Re-test:** when Clerk replies, or every month.

### 3. Fully automated testing of the AI coach
- **Assumption:** an automated check can't prove the coach works from start to finish.
- **Why we believe it:** e2e-bot has no subscription and is read-only on purpose, so the verify-chesster coach walkthrough stops when the chat is ready to send.
- **Cheapest test:** a second test account with `plan_type='vip'`, allowed to send one coach message per run, with its own data deleted after each run.
- **Re-test:** when Alex decides on the write-enabled test account.

### 4. Testing actions that save data (saving a game, finishing a lesson) without a staging database
- **Assumption:** checking save actions needs a separate staging database, which we don't have.
- **Why we believe it:** the smoke tests and walkthroughs run against production, so any data they save is real data.
- **Cheapest test:** the same write-enabled test account as #3, plus one cleanup function that deletes only that account's rows. Prove it on one walkthrough, such as finishing a Learn lesson.
- **Re-test:** together with #3.

### 5. Rated, themed puzzles from our own lesson puzzles
- **Assumption:** Puzzle Rush can't use our own `lesson_puzzles`, because they have no rating or theme.
- **Why we believe it:** the table is imported Lichess studies with no rating or theme columns, so Puzzle Rush uses the external puzzle API.
- **Cheapest test:** rate 100 lesson puzzles with the engine (solution depth and how many moves only work once) and compare against the external API ratings for similar puzzles.
- **Re-test:** next time Puzzle Rush changes.

### 6. Voice coaching through Hermes
- **Assumption:** routing voice through Hermes means re-architecting the whole thing, so it's out of scope.
- **Why we believe it:** it was listed as "Phase 5+, out of scope" in the Hermes plans and never sized.
- **Cheapest test:** a divide-by-30 pass (plan item #5): cut it into about 30 pieces and see whether the first 3 can each ship on their own.
- **Re-test:** when we do the divide-by-30 exercise.

### 7. Browser writes to the 3 remaining tables without the open anon key (security Phase 2b)
- **Assumption:** we can't lock down `analysis_conversations`, `opening_repertoires` and `opening_nodes` without breaking saving from the browser.
- **Why we believe it:** the browser writes to them through PowerSync using the plain anon Supabase client.
- **Cheapest test:** move one table's writes (`opening_repertoires`) to a Next API route that uses the Clerk user, then turn on RLS for that table only.
- **Re-test:** next security pass. This touches access, so it needs Alex's go-ahead before the change.

---

## Disproved

| Was "impossible" | What proved it wrong | When |
|---|---|---|
| Two players on one touchscreen in Tug of War | Per-board pointer tracking, `8219f70b` | 2026-10-19 |
| Blocking a bad deploy before it goes live | Smoke gate in `deploy.sh` + Vercel auto-assign off, `cd63c5ec` | 2026-12-06 |
| Logged-in browser tests on the live Clerk instance | e2e-bot + Clerk sign-in tokens, `428ffea4` | 2026-12-06 |
| Knowing which commit production is actually serving | `/api/version`, `deb43a44` | 2026-12-06 |
| YouTube transcripts from the server | Download actor + local Whisper works when captions are blocked | 2026-11 |
