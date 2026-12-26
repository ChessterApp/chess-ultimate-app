---
name: verify-chesster
description: Verify / prove a Chesster feature works by driving it like a user in a real browser and saving evidence (result.json + screenshots). Use when asked to "verify", "prove it works", "attach evidence", "check the deploy", or before claiming a Chesster UI change is done. Targets localhost:3000 (VPS mirror) or https://chesster.io / https://chess-empire.chesster.io (Vercel production).
---

# verify-chesster

The smoke suite (`frontend/e2e/`, `npm run smoke`) proves pages **load**. This skill proves a
feature **works**: a Playwright journey drives it like a user, and every run leaves evidence
under `/var/tmp/verify-chesster/`. Read `frontend/e2e/README.md` for the shared plumbing
(Clerk/API CORS shim for localhost, e2e-bot sign-in, `expectStyled`). This skill imports it.

```bash
.claude/skills/verify-chesster/scripts/doctor.mjs https://chesster.io        # is the target worth driving?
.claude/skills/verify-chesster/scripts/run.sh puzzle-rush https://chesster.io # doctor + drive + evidence
```

Run from anywhere in the repo. A journey takes 20–90 s, and `run.sh` runs the doctor first. If
you drive several journeys in one turn, run them detached in tmux (the 200 s proxy watchdog, see
`~/.claude/CLAUDE.md`):

```bash
export HOME=/root
tmux -S ~/.tmux/sock new -d -s verify-run "cd /root/chess-app && for f in puzzle-rush play-vs-bot; do \
  .claude/skills/verify-chesster/scripts/run.sh \$f https://chesster.io; done > /tmp/verify-run.log 2>&1; echo EXITED: \$?"
```

## 1. Launch

There is **no separate dev instance**, so there is nothing to launch:

| Target | What it is | Use when |
|---|---|---|
| `http://localhost:3000` | PM2 `chess-frontend`, the standalone build of whatever `deploy.sh` last built, on the VPS | quick checks; it is a mirror, not production |
| `https://chesster.io`, `https://chess-empire.chesster.io` | Vercel production, deployed from GitHub `main` | "is it live", post-deploy checks; this is the real product |

Both use the same backend: Flask/gunicorn on `:5001` (systemd `chess-backend`), which is
`https://api.chesster.io`.

- **Never** start a second Next server, `pm2 restart`, `npm run build` in `frontend/`, or
  write into `frontend/.next`. Any of these takes the mirror down (500s); see the
  never-build-in-place memory. To verify unbuilt code you need a deploy, so say so and stop.
- **Ready** means `/` answers HTTP 200 **and** the doctor passes.
- On localhost the journeys reuse the smoke shim: Clerk FAPI and `api.chesster.io` are
  proxied with a chesster.io Origin. Server-side `auth()` is therefore only exercised on the real
  domains.

## 2. Doctor

`scripts/doctor.mjs [target]` is read-only. It prints one `OK`/`WARN`/`FAIL` line per check and
exits 1 on any FAIL. Run it first, after any failed journey, and whenever something looks off.

| Check | FAIL / WARN means |
|---|---|
| `/` → 200 | FAIL: target down or erroring |
| `/api/version` sha vs `git rev-parse HEAD` | WARN `serving abc123, HEAD is def456`: the results won't include your change. `404`: route not deployed (pre-`deb43a44` build), unknown build |
| backend `GET /` ("…Backend is running!") on `localhost:5001` (localhost target) and `api.chesster.io` | FAIL: API down; every data-driven journey will fail |
| `backend/.env` `CLERK_SECRET_KEY` starts with `sk_live_` (prefix check only, never printed) | FAIL: signed-in API calls won't verify against the production Clerk instance |
| `CLERK_SECRET_KEY` (env or `frontend/.env.local`) finds e2e-bot via the Clerk API | WARN: logged-in journeys (`*.bot.spec.ts`) unavailable; guest journeys still run |
| CSS applied: body font not UA serif, Tailwind `.hidden` → `none` | FAIL: Turbopack dropped the CSS. Screenshots would be misleading |
| ≥ 5 GB free on `/` | FAIL: refuses to save evidence (the disk sits around 15 GB free) |

A sha mismatch is a WARN, not a FAIL, because verifying what production serves is still useful.
Put the mismatch in your report instead of claiming the change is verified.

## 3. Drive

`scripts/run.sh <feature> [target]` runs `journeys/<feature>.{guest,bot}.spec.ts` with
`journeys/playwright.config.ts`, using the frontend's `@playwright/test` (via `NODE_PATH`).

- `*.guest.spec.ts` run signed out. `*.bot.spec.ts` first run `journeys/auth.setup.ts`, which
  signs **e2e-bot** in with a Clerk sign-in token via the smoke suite's `signInAsBot`
  (`frontend/e2e/smoke/auth/sign-in.ts`). The storage state goes in a temp dir that is deleted
  on exit. Unlike the smoke setup, console errors on `/sign-in` are logged as
  `[sign-in noise]`, not fatal (prod `/sign-in` throws React #418 intermittently).
- Chromium comes from `~/.cache/ms-playwright` (chromium-1223 for 1.60.0). **Never**
  `playwright install`, and never add dependencies.
- `journeys/fixtures.ts` provides the `journey` fixture: `step(name, fn)`, `shot(name)`,
  `note(key, value)`, `allowWrite(regex)`, and `blocked(reason)`. Use `blocked` when a
  precondition such as account state or a flag is missing; that is not an app bug. It also
  exports `inAnyLocale(m => m.some.key)`, an unanchored en/ru/kz matcher built from
  `frontend/messages`. The site serves ru by default, so never hard-code English labels.
- **Write guard:** every non-GET/HEAD/OPTIONS request to an `/api/` URL is **aborted** and listed
  under `blockedWrites`, unless the journey allowed it with `allowWrite` (stateless endpoints only,
  e.g. `/api/maia/move`). Clerk FAPI and PostHog aren't `/api/`, so they pass through.
- `journeys/board.ts` handles chessground boards, which expose no FEN or square attributes.
  `readBoard` reads each piece's `cgKey` JS property. `findOnBoard` matches the board against the
  pack puzzles the page fetched, so the journey knows the solution without mocking.
  `clickMove` plays UCI moves click-click with orientation handled, and `solveLine` plays a solver
  line through auto-played replies.
- Selectors: prefer role/text/`data-testid` from the source. Text matchers cover en/ru/kz. If
  nothing stable exists, add a `data-testid` in app code and say so in the commit.
- New journey: add `features/<name>.md` and `journeys/<name>.<guest|bot>.spec.ts` with
  `test.use({ feature: '<name>' })`. Typecheck with
  `cd frontend && npx tsc -p ../.claude/skills/verify-chesster/journeys` (the frontend tsconfig
  excludes `e2e/` and `.claude/`).

### Read-only rule

e2e-bot (`user_3N3ayq56mMSLGIMuSQW1NZjd5l8`) is shared by the smoke suite and this skill. A
journey must not:
- save games, buy, or change settings;
- send coach or tutor messages;
- complete lessons or puzzles server-side;
- finish a signed-in Puzzle Rush run.

The write guard is the backstop, not the plan. Design journeys to stop before any write and say
in the feature file where they stop. A full journey through a write needs a write-allowed test
account, and none exists yet.

## 4. Evidence

Each run writes to `/var/tmp/verify-chesster/<YYYYMMDD-HHMM>-<feature>[-N]/`:

- `result.json` contains:
  - `feature`, `status` (`pass`, `fail`, or `blocked` for a missing precondition), `target`,
    `servedSha`, `headSha`, `signedInAs`
  - `steps[]` with name, pass/fail, ms and error
  - `error`, and `notes` (observed before/after values)
  - `blockedWrites[]` and `consoleErrors[]` (JWTs and Clerk keys redacted)
  - `screenshots[]`, and `trace` when there is one
- 1–3 PNGs of the key states (viewport only). A failed run gets a `failure` shot if room is left.
- `trace.zip` only when `status` is `fail` (`npx playwright show-trace <path>`).
- Hard cap of 20 MB per run: the trace is dropped first (`traceDropped` in result.json).
- `run.sh` prunes runs older than 7 days each time it runs.
- **Never** put `.auth/` storage state in evidence. It lives in the run's temp dir, and `run.sh`
  also deletes any `.auth` it finds in evidence. Evidence holds screenshots of e2e-bot's
  screens, so don't publish it outside the VPS without looking at it.

When reporting, cite the evidence path and the `status`/`servedSha` from `result.json`, not
"it worked".

## 5. Cleanup

- Playwright closes the browsers it launched. Kill nothing by name; other Chromium processes
  (MCP browser, agent-browser, smoke runs) aren't yours.
- `run.sh` deletes its temp dir (Playwright output plus the e2e-bot storage state) on exit,
  including after failures.
- Evidence is kept. Journeys leave no server state (write guard), and only guest localStorage
  inside the throwaway browser profile.
- If you started a tmux session, kill it after reading `EXITED:`.

## 6. Feature map

`features/README.md` indexes one file per feature. Each file gives: route(s), how to reach it,
preconditions, the drive, the **end state that proves it works**, side effects and the
read-only rule, and known noise.

| Feature | Journey | Signed in |
|---|---|---|
| [puzzle-rush](features/puzzle-rush.md) | start a rush, solve the first puzzle, score/grid/timer react | no |
| [puzzle-rush-resume](features/puzzle-rush-resume.md) | solve 2, leave via app nav and via reload, "Run paused" card, resume (same score/hearts/position/time), finish | no |
| [play-vs-bot](features/play-vs-bot.md) | pick a bot, e2-e4, bot replies, abandon | e2e-bot |
| [tug-of-war](features/tug-of-war.md) | You vs Chesster, solve one puzzle, rope moves | no |
| [learn-course](features/learn-course.md) | first course → first lesson renders | e2e-bot |
| [coach](features/coach.md) | chat UI ready, send enables after typing, nothing sent | e2e-bot (needs an active subscription: currently `blocked`) |

Keep the map current; see [maintain.md](maintain.md).
