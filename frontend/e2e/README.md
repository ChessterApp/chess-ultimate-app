# Smoke suite

Fast Playwright pass over a deployment: public pages logged out, plus the main signed-in
pages as the dedicated Clerk user **e2e-bot** (see [Logged-in checks](#logged-in-checks-e2e-bot)).
Read-only: no sign-ups, no form submits — the only interaction is a move on the `/editor` board.

```bash
cd frontend
npm run smoke                                   # localhost:3000 (PM2 build)
SMOKE_BASE_URL=https://staging.chesster.io \
SMOKE_CE_BASE_URL=https://staging-ce.chesster.io \
SMOKE_WORKERS=4 npm run smoke                   # any remote deployment
npm run smoke:auth                              # only the logged-in checks
```

Uses the Chromium already in `~/.cache/ms-playwright` (`@playwright/test` is pinned to
1.60.0 → chromium-1223); never run `playwright install`.

| Env var | Default | |
|---|---|---|
| `SMOKE_BASE_URL` | `http://localhost:3000` | apex host (`apex` project) |
| `SMOKE_CE_BASE_URL` | `http://localhost:3000/?org=chess-empire` | Chess Empire host (`ce` project); base-URL query params are kept on every page |
| `SMOKE_OUT` | `/tmp/smoke-local` | traces + screenshots of failures, `report.json` |
| `SMOKE_WORKERS` | `2` | parallel browsers; 4 saturates the VPS when the server is local |
| `CLERK_SECRET_KEY` | parsed from `frontend/.env.local` | signs e2e-bot in; set it empty (`CLERK_SECRET_KEY=`) to skip the logged-in checks |

## Deploy gate (`deploy.sh`)

`bash deploy.sh` ships a commit to chesster.io / chess-empire.chesster.io only after this suite
passes against that exact Vercel build:

1. push, restart the Flask backend (VPS; not gated);
2. wait for the newest production build of HEAD to be READY. If it ERRORs with the Turbopack
   font/cache signature (`Can't resolve '@vercel/turbopack-next/internal/font/google/font'`), redeploy
   that commit once without build cache; any other ERROR fails;
3. alias `staging.chesster.io` + `staging-ce.chesster.io` to it and wait until their `/api/version`
   returns HEAD;
4. `npm run smoke` against staging (`SMOKE_WORKERS=4`, `--retries=1`, `SMOKE_OUT=/var/tmp/smoke-gate`,
   overwritten each run). Failure → exit 1, "Production NOT changed, still on <sha>" + report path;
5. promote the deployment (Vercel promote API) and wait until both production domains serve HEAD;
6. only then rebuild the VPS mirror (PM2 `chess-frontend`, localhost:3000).

| Flag | |
|---|---|
| `--dry-run` | no push, no backend restart; runs steps 2–4 (on origin's tip if HEAD is unpushed), stops before promote/VPS |
| `--skip-gate` | emergencies: skips staging + smoke, promotes with a loud warning |

The Vercel calls live in `scripts/vercel-gate.mjs` (unit tests: `scripts/vercel-gate.test.mjs`).
**The gate only holds while the project's "auto-assign custom production domains" is OFF** —
while it is ON, Vercel moves production at READY and `deploy.sh` warns that the gate is advisory
(and, on failure, reports that production already serves the failing build).
`bash scripts/vercel-auto-assign.sh status|on|off` shows/toggles it.

## What each check catches

- **HTTP status < 400** — route missing, server error, broken redirect.
- **No page errors** — uncaught exceptions and `console.error` (hydration errors such as
  React #418 included) fail the test, `Failed to load resource` 4xx/5xx included.
  Allowlist in `smoke/helpers.ts`, empty for now.
- **`main` landmark / heading visible** — page stuck on a loading state or blank.
- **`expectStyled`** — CSS silently not applied (the Turbopack bug): body font must not be
  the UA serif default and a probe `.hidden` element must compute to `display: none`.
- **Per page**: landing CTA, Clerk sign-in field, signed-out prompts on `/puzzle` and
  `/learn`, tug-of-war shell, editor board with a dragged e2-e4 updating the FEN, and the
  Chess Empire–branded sign-in on the CE host.

Off chesster.io (localhost) the production Clerk instance and the Flask API
(`api.chesster.io`, CORS) reject the page's Origin, so `helpers.ts` proxies both with a
chesster.io Origin for those runs only (preflights answered locally).

## Logged-in checks (e2e-bot)

e2e-bot is a Clerk user on the live instance (`user_3N3ayq56mMSLGIMuSQW1NZjd5l8`,
e2e-bot@chesster.io, no password, `public_metadata {e2e: true}`).

- The `auth-setup` project (`smoke/auth/auth.setup.ts`, sign-in logic in `smoke/auth/sign-in.ts`,
  shared with the `verify-chesster` skill in `.claude/skills/`) runs once per run: it mints a
  5-minute sign-in token with the Clerk Backend API (`POST /v1/sign_in_tokens`), signs in
  on `/sign-in` with the `ticket` strategy and saves the browser state to
  `$SMOKE_OUT/.auth/e2e-bot.json`. That file holds a live session for the bot — keep
  `SMOKE_OUT` out of anything you publish. The secret key itself is only used from Node and
  never reaches the browser, logs or report.
- The `auth` project runs `smoke/auth/*.spec.ts` with that state. No key → setup and specs
  skip with a reason; the logged-out projects run as usual.
- Checked: `/dashboard` greets the bot and `Clerk.user.id` is the bot; `/settings` heading;
  `/profile` stays on /profile with the bot's name + email; `/play` lists bot cards;
  `/games` hub cards; `/learn` shows the course path, not the signed-out card.
- **Read-only rule:** these specs share one real account. Never save games, buy, change
  settings, send messages or click anything that writes; add only checks that look.

On localhost the session is restored client-side only: the Next server's Clerk middleware
would bounce a stale 60 s session JWT to Clerk's handshake, which rejects localhost, so
`openPage` loads each document without the host's Clerk cookies. Server-side `auth()` in
page renders is therefore exercised only against real chesster.io hosts; `/api/*` calls
made after Clerk loads are authenticated.

## Nightly / weekly

Regressions that slip past the deploy gate (data changes, third-party breakage, flaky
hydration) are caught by a nightly run against production; a weekly report shows whether we
fix more than we build. Both live in the repo-root `scripts/`, parsing in
`scripts/nightly-report.mjs` (unit tests: `node --test scripts/nightly-report.test.mjs`).

- **`scripts/nightly-check.sh`**: `npm test` (vitest), `npm run smoke` against chesster.io +
  chess-empire.chesster.io, the verify-chesster doctor and the read-only journeys
  (puzzle-rush, tug-of-war, play-vs-bot, learn-course; coach is skipped, e2e-bot has no
  subscription). Each step runs even if an earlier one failed, under its own `timeout` and a
  19-minute total budget. Under 5 GB free disk the browser steps are skipped and reported as
  failures. Writes `/var/tmp/nightly-check/<UTC date>/summary.{json,md}` (per-step status,
  counts, durations, failing tests, flaky-on-retry tests, served `/api/version` sha) plus logs,
  the smoke `report.json` and failure screenshots/traces (never `.auth`), and the journeys'
  `result.json` (full evidence stays in `/var/tmp/verify-chesster/`). 50 MB cap per night
  (traces dropped first), 14 nights kept. Exit 0 only if every step passed; on failure it sends
  `openclaw system event "Nightly check FAILED: …"`, on success it only logs one line.
- **`scripts/weekly-fix-feat.sh`**: conventional commits on `origin/main` over the last 7 days
  by type (fix, feat, chore, test, refactor, docs, other; scoped and `!` types count under
  their type, merge commits are excluded), the fix:feat ratio, every fix commit, and the
  nightly pass rate of the 7 nights before. Writes `/var/tmp/nightly-check/weekly-<UTC date>.md`
  and sends the one-line version via `openclaw system event`.

Cron (UTC; installed by hand, not by these scripts):

```cron
# 02:00 Almaty
0 21 * * * /root/chess-app/scripts/nightly-check.sh >> /var/log/chesster-nightly.log 2>&1
# Mon 08:00 Almaty
0 3 * * 1 /root/chess-app/scripts/weekly-fix-feat.sh >> /var/log/chesster-nightly.log 2>&1
```
