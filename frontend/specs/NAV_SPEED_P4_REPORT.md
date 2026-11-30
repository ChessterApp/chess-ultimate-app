# Instant navigation — Phase 4 report (every page on par with the fastest, 2026-11-30)

Branch `perf/instant-nav-p4` (from `main` 4b1f6d95). Not pushed, not deployed, PM2/gunicorn not restarted.
No database was written to (Supabase main, Chess Empire). The nav-perf seed was written but **not run**. No SQL
migration was needed. nginx, systemd, Vercel/Clerk dashboards, Edge Config and `.env*` files were not touched.

| commit | task |
|---|---|
| cdf32e16 | 0 — seed/cleanup scripts for the perf fixtures (+ harness changes outside the repo) |
| fff13abb | 1 — CE tournaments: shared schedule cache, parallel viewer lookups, streamed viewer |
| 4a25ecb0 | 6 (server) + 2 — shared org-level gamification read cache, cached membership on GETs |
| b29d3150 | 2 — CE home in one parallel round, cached subscription status |
| fc4d3e55 | 3 — Learn hover/idle warm-up, lesson renders before chat |
| 30d6f56e | 3 — Flask: one `user_progress` read per lesson view, alongside the ceiling check |
| 61c98fa1 | 4 — puzzle queue, unsolved puzzle on revisit, explorer cache-first |
| 1410cb4f | 5 — cached database lists, one ECO download per session |
| 26c263e2 | 6 (client) — warm gamification pages from the CE home when idle |
| 02bb04b5 | 7 — cached Puzzle Rush bests, fully prefetched game cards |
| dc2fe913 | 8 — idle full prefetch of off-nav destinations |
| 39c4fd4f | 9 — `/opponent`: decorative pulse dot marked as such |
| ea676982 | 10 — family members API in parallel rounds on cached CE reads, client cache |

The gamification server cache (task 6) landed before the dashboard commit because the CE home (task 2) reads the
same standings/ranks/legion data.

"Round" below means a sequential network round trip from the server to a database or CE (≈0.25 s from Vercel iad1
to Sydney/Singapore, ≈0.6 s from the Flask VPS — see NAV_SPEED_PLAN "Measured facts"). Expected gains are estimates
from those numbers; nothing was measured against prod (the harness must not run against prod from this task).

## New shared building blocks

- **`src/lib/shared-cache.ts` — `cachedShared(name, load, { ttlS, maxStaleS?, tags })`.** `unstable_cache` for data
  that is identical for every viewer (Cache Components is still off, as in P3). Each entry is stamped; Next serves a
  stale entry while revalidating in the background, but an entry older than `maxStaleS` (default 5 × TTL) is
  ignored in favour of a blocking fresh load, so nothing is "stale forever". A thrown load is never cached. When no
  data cache exists (scripts, unit tests) it reads through. `invalidateSharedCache(...tags)` never throws.
- **`cachedPerUser` (P3, `access-cache.ts`)** gained the same read-through fallback; behaviour in Next is unchanged.
- **`test/next-cache-model.ts`** — in-memory model of `unstable_cache` / `revalidateTag` (stale-while-revalidate,
  failures not stored) shared by the new cache tests.
- **`src/lib/ce-read-cache.ts`** — CE student name, student branch and a branch's invite tokens through
  `cachedShared`, keyed by the CE id.
- **Warm-up (`src/lib/cache/warmup.ts`)** — dynamic Learn routes, `warmHandlers(href)` for plain links,
  `warmWhenIdle` / `warmSectionsWhenIdle`, and section assets (ECO tables for `/database`).
- **`src/components/IdlePrefetch.tsx`** — once idle, `router.prefetch(href, { kind: 'full' })` + data warm-up for
  destinations that are not in the main nav. Skipped on Save-Data / 2G.

`unstable_cache` was checked against `force-dynamic`: in this Next version `dynamic = 'force-dynamic'` sets
`forceDynamic` only; the cache is bypassed only for `fetchCache = 'force-no-store'`, which no route sets.

## Task 0 — harness coverage

**In the repo** (`scripts/`, repo root):
- `nav-perf-fixtures.mjs` — markers + pure planners (`planSeed`, `planCleanup`) + I/O helpers.
- `nav-perf-seed.mjs` — idempotent; **dry run by default**, `--apply` writes. Creates:
  - Clerk user `perf-admin@chesster.io` (second perf user);
  - org `nav-perf` (`Nav Perf (test school)`, host `nav-perf.chesster.io`) — a dedicated empty test school, so the
    admin perf user never sees a real school's students;
  - `organization_members` row: perf-admin → `admin` of `nav-perf` (re-promotes it if demoted);
  - one apex tournament organised by `nav-perf`, `[nav-perf] Benchmark tournament — test only, do not register`,
    spanning today → +365 days so every month calendar shows it (a re-run refreshes the dates).
- `nav-perf-cleanup.mjs` — removes exactly those rows (tournament → membership → org → Clerk user;
  `--keep-user` keeps the Clerk user). Dry run by default.
- `nav-perf-fixtures.test.mjs` — `node --test scripts/nav-perf-fixtures.test.mjs`: 6/6 pass (seed from scratch,
  idempotent re-run, demoted membership repair, cleanup order/empty state, year-long dates, env parsing).

**Harness** (`/root/clawd/scripts/nav-perf/`, a separate repo — changed, not committed there):
- Every page is measured by default (`all: true`); `--core` runs only the main loop.
- `--user admin` signs in as `perf-admin@chesster.io` on `nav-perf.chesster.io` and measures `/admin`,
  `/admin/students`, `/admin/tournaments`, the seeded tournament's admin detail, `/admin/analytics`.
- `tournament-detail` runs on the apex only (the CE schedule is an accordion without detail pages).
- The `analyze` step was removed: no in-app link points at `/analyze`; it only 308s external links to
  `/position`, which has its own step.
- Route lists moved to `lib/routes.mjs` (`routesFor(opts, host)`); README updated.
- Probe: `[data-decorative]` elements and ≤16 px pulsing dots are not skeletons (task 9).
- `npm test` 13/13, `npm run lint` clean.

**Run (out-of-repo step, not done):**
```bash
cd /root/chess-app
node scripts/nav-perf-seed.mjs            # prints the plan
node scripts/nav-perf-seed.mjs --apply    # Supabase main + Clerk; credentials from backend/.env + frontend/.env.local
cd /root/clawd/scripts/nav-perf
node nav-perf.mjs --label phase4 --runs 3                      # both hosts, every page
node nav-perf.mjs --label phase4-admin --runs 3 --user admin   # admin pages on nav-perf.chesster.io
node /root/chess-app/scripts/nav-perf-cleanup.mjs --apply      # when done
```
Caveats: apex tournaments are public, so the seeded tournament is visible to every apex visitor while it exists
(it is named as a test). `nav-perf.chesster.io` must resolve like the other tenant subdomains; if tenant hosts are
added per org on Vercel, add it first.

## Task 1 — tournaments on chess-empire

`src/lib/ce-tournaments-data.ts` is split into:
- **Public schedule** (`loadCEPublicSchedule`): tournaments ∥ branch directory, then rosters in parallel →
  `cachedShared('ce-tournaments-public')`, **TTL 30 s** (stale served ≤150 s), tag **`ce-tournaments`**. A failed
  schedule fetch is not cached (the page shows the empty schedule for that request, as before).
- **Viewer** (`loadCEViewer(userId)`): verified links ∥ family edges, then names ∥ registrations. Never cached.
- `mergeCESnapshot` combines them; `loadCETournamentSnapshot` (poll route, byte-compatible shape) runs both in
  parallel.

**Streaming.** `ChessEmpireTournaments` starts the viewer lookups, awaits the (usually cached) schedule, and:
- signed out, or the viewer already resolved → renders the whole view as before;
- otherwise renders the schedule with `viewer: { state: 'pending' }` and passes `viewerPromise`; the client view
  resolves it and applies the registrations. While pending: no logged-out/unverified banner, a Register click does
  nothing. Chosen over a `<Suspense>` fallback swap because the swap would remount the view and collapse a branch
  the visitor opened meanwhile. No redirect/auth behaviour exists on this page, so none changed.

**Invalidation:** `POST` and `DELETE /api/chess-empire/tournaments/[id]/register` call `invalidateCETournaments()`
after a successful CE write (not on 4xx/5xx). Registrations and admin edits made in the CE app are bounded by the
30 s TTL; the 15 s poll reads through the same cache.

**Rounds:** before ~6 in series (schedule → rosters → auth → links → edges → names∥regs → branches).
After: schedule 0 (warm) / 2 (cold) **in parallel with** the viewer's 2 → ≤2 rounds, and the schedule paints
after the cached read. Expected: CE first visit 2.9 s → ~0.6–0.8 s to schedule (viewer part ~0.5 s later);
signed-out visitors ~0.3 s.

Tests: `ce-tournaments-data.test.ts` (+5: hit across viewers with user isolation, invalidation, failure not cached,
max-stale bound, viewer starts before the schedule resolves), `CETournamentsStreaming.test.tsx` (4: whole render,
signed out, pending + stream, client applies streamed registrations and keeps the open branch),
`register.test.ts` (+3: invalidates on register/cancel, not on rejection/failure), `shared-cache.test.ts` (5).

## Task 2 — dashboard hard load (chess-empire)

- **Membership** (`loadEmpireHomeData`) reads through the P3 per-user access cache:
  `getMembershipStateCached(orgId, userId)` → `cachedPerUser('membership-state:<orgId>')`, **≤60 s hard TTL**,
  tags `access` / `access:<userId>` — the P3 invalidation points (freeze/unfreeze/revoke, expiry, link confirm/reject,
  JWT link upsert incl. the pending-cookie auto-claim that runs just before, family-member removal, Whop webhook).
- **Profile ∥ secondaries.** The student profile (required; its failure is still a lookup error) now runs in the
  same `Promise.all` as ratings, rank, gamification, achievements and standings — they only need the student id.
  `pending_confirm` still fetches only the profile.
- **Standings / gamification** come from the task 6 shared caches.
- **`/api/subscription/status`** was already one Supabase round server-side. Client: `subscriptionStatusQuery` is
  now **persisted** per tab and fresh for **60 s** (SWR after); a failed lookup (non-2xx or the route's
  `{active:false, error}` body) throws instead of being cached as "inactive". Invalidated by `subscriptionChanged`
  (checkout return).
- **Streaming the secondaries — not done.** After the change the secondaries finish in the same round as the
  profile the player card needs, and `dashboard/loading.tsx` already streams the shell, so a Suspense split would
  save ~nothing while adding a skeleton state to a 958-line component.

**Rounds (verified student):** before membership → profile → batch (gamification 2, standings 3) ≈ 5–6.
After, warm: membership 0 + one parallel round (≈1). Expected 2.0 s → ~0.5–0.7 s HTML. The `no_link` path (the perf
user) drops the membership round on a warm cache; its client data was already cached since P2, and the
subscription status now renders from cache after the first load.

Tests: `empire-home-data.test.ts` (+1, secondaries start before the profile resolves; profile failure still throws),
`useSubscription.test.ts` (+1, persist/staleTime/failure-not-cached; mocks updated for `ok`).

## Task 3 — Learn first visits

- **Hover/focus/touch warm-up** of `courseDetailQuery` (LessonPath course nodes + "continue" button) and `lessonQuery`
  (LessonPath lesson nodes, course page lesson rows) via `warmHandlers` (120 ms debounce, data only — no extra full
  RSC prefetch for dozens of nodes).
- **Idle prefetch** of the "continue" course (LessonPath: first unlocked unfinished course — on /learn and the
  dashboard) and the "continue" lesson (course page: first unlocked unfinished lesson in module order).
- **Lesson renders without `/chat`.** The chat history loads alongside (once per lesson) and is placed above
  anything typed meanwhile; the lesson, its board and the "in progress" POST no longer wait for it.
- **Flask (`api/lessons.py` `get_lesson_by_slug`).** The lesson's and its prerequisite's `user_progress` rows are
  one `IN` read, submitted to `_io_pool` before the membership/ceiling check (unused on a 403). Before: membership
  → progress → prerequisite progress (2–3 rounds); after: 1. Responses are byte-identical to a golden captured from
  the pre-change code (`tests/golden/lesson_by_slug.json`, 6 cases incl. both 403 "Lesson locked" bodies and a 404).
- **SWR after staleTime.** `useCachedQuery` already shows cached data while revalidating; `courseDetailQuery` is now
  also persisted per tab (size-capped by the cache's 50 KB limit), so a reload keeps it.

Expected: lesson first visit 1.5 s → ~0.4–0.6 s (no 1.1 s chat wait, one fewer Flask round); course/lesson
clicks after a hover render from cache. Tests: warm-up (+3), lesson page (+1: renders and posts progress while chat
hangs), backend `test_lesson_by_slug_p4.py` (3: golden bytes, one progress read, restricted member still 403).

## Task 4 — puzzle

- **`src/lib/puzzle-queue.ts`**: up to **3** prefetched puzzles per filter (themes sorted + rating range), refilled
  one request at a time in the background (third-party upstream), a failure stops the refill. The puzzle on screen
  is remembered **per signed-in user** (cleared on user switch and when solved), so leaving `/puzzle` and coming back
  shows the same unsolved puzzle with no fetch and no spinner. Puzzles themselves are public data.
- `page.tsx`: `fetchPuzzle` = take queued → else fetch (spinner only then) → refill; `applyPuzzle` loads chess.js if
  needed.
- **Explorer route**: the in-memory cache lookup now happens before the access check; a **hit** is gated by
  `requireApiAccess({ fresh: false })` (per-user access cache, ≤60 s — the page guards' bound), a **miss** (upstream
  call) keeps the fresh check. Restricted members are refused either way.

Expected: puzzle revisit 0.5–0.8 s (spinner) → instant; "next puzzle" instant once the queue is filled.
Tests: `puzzle-queue.test.ts` (4), `route-access.test.ts` (2). The 1 242-line page has no component test (MUI +
engine); the queue logic it delegates to is covered.

## Task 5 — database

- **`useDatabases`**: `databases/list`, `databases/shared`, `databases/deleted` read through the client cache. The
  hook starts from the last-seen copies, revalidates on mount (as before), writes every local change — optimistic,
  confirmed or rolled back — back to the cache (never an initial empty list), and delete/restore mark
  `databases/deleted` stale. `DatabasePillRow` starts the recently-deleted list from cache.
- **ECO tables** (`ecoDatabase.ts`, ~5.4 MB in 6 files): concurrent lookups share one in-flight download (a move
  list called `findEcoOpening` per position at once, each starting its own 6 downloads); a failed load is retried;
  `preloadEcoDatabases()` is started by the `/database` nav warm-up; `next.config.ts` serves `/data/eco/*` with
  `Cache-Control: public, max-age=86400, stale-while-revalidate=604800` (a data update shows within a day).

Expected: database revisit 0.7–0.9 s → pills instant; first visit no longer pays duplicate ECO downloads.
Tests: `useDatabases.test.ts` (+4: revisit from cache, optimistic write-back incl. rollback, no empty-list caching,
deleted invalidation + user isolation), `ecoDatabase-load.test.ts` (3), warm-up (+1).

## Task 6 — gamification pages

Shared caches (all keyed by org id; **`gamification-org:<org>`**, TTL 300 s, stale ≤25 min):
`getRanksCached`, `getOrgConfigCached`, `getLegionsCached`, `getSeasonsCached`, legion-by-branch (org + CE branch);
student → branch (`ce-student-branch`, 300 s). Standings: `buildCurrentStandingsCached(org)`, **TTL 60 s** (stale
≤5 min), tags `gamification-standings:<org>` + `gamification-org:<org>`. Read paths only — sync, ops, purchases and
season close keep fresh reads. Per-student rows (player_gamification, streak, trophies) are never shared.

Consumers: `loadGamificationProfile` (profile route + CE home), `/api/gamification/{legion,cup,seasons}`, CE home.

**Membership per user:** `resolveStudent({ cached: true })` → `getMembershipStateCached` (access cache, ≤60 s) in the
GET routes: seasons, coins, cup, achievements, inventory, items, companion, companion/quests,
companion/reviews/due, legion, and `/api/gamification/profile`. Every mutation (shop/buy, loadout, coins claim,
companion writes) keeps the fresh read.

**Invalidation points:**

| write | tags dropped |
|---|---|
| admin proxy `PUT …/gamification/settings`, `PUT …/ranks`, `POST …/legions`, `PUT/DELETE …/legions/[id]`, `POST …/seasons`, `PUT/DELETE …/seasons/[id]` (only when Flask answered 2xx) | org + standings |
| `closeSeason` (admin close route) | org + standings |
| `syncOrg` (CRON `/api/chess-empire/gamification/sync`, admin "Sync now", sync-request) | standings |
| `reverseLedgerEntry`, `grantTrophy` (admin ops) | standings |

Not invalidated, bounded by TTL: XP written outside these paths (e.g. Flask/SQL), direct DB edits.

**Warm-up:** a verified student's CE home warms legion/cup/seasons/items/coins/inventory once idle
(`warmSectionsWhenIdle`); the profile page fully prefetches avatar/shop/legion/cup (task 8).

Rounds (warm): legion/cup were membership 1 + standings 3 → **0** DB rounds; items/coins/inventory/avatar
membership 1 + their own read → 1. Expected CE first visits 0.44–1.24 s → ~0.15–0.35 s, and ~instant after the
home warm-up. Tests: `read-cache.test.ts` (3), `read-cache-routes.test.ts` (6), warm-up (+1).

## Task 7 — games

- **Puzzle Rush bests**: `puzzleRushBestsQuery` (`puzzlerush/bests`, persisted, 60 s fresh); invalidated
  (`puzzleRushRunRecorded`) once a finished run is recorded. Guests keep their on-device bests.
- **Subscription status** (wheel) is the cached query from task 2.
- **The constant ~300 ms** was the route's own RSC round trip: the default (auto) prefetch stops at the `/games`
  layout's loading boundary, so the click still went to the server (the slowest request in those rows is the route
  itself, ~160–190 ms, plus render). The three `/games` cards now `prefetch={true}` (full), so the click needs no
  server trip (fresh for `staleTimes.static` = 180 s). No entrance animation or lazy chunk was involved: `next/dynamic`
  boards load after content is on screen. Note the harness reaches these routes with an injected `router.push`
  from other sections, which no prefetch can help; from `/games` they are instant.

Tests: `PuzzleRush-bests-cache.test.tsx` (1), invalidation (+1 mutation).

## Task 8 — unlinked routes

- `IdlePrefetch` on the profile page (linked students: `/avatar`, `/shop`, `/legion`, `/cup`) and the privacy page
  (`/delete-account`).
- **Static public pages — not possible here.** The root layout reads cookies/headers/auth (locale, org branding,
  membership), so every route is dynamic. A static `privacy`/`for-schools` would need its own root layout, and
  crossing root layouts is a full page load — slower for in-app navigation. Their in-app entry points prefetch them
  instead.
- **No in-app link exists** to `/leaderboard`, `/companion`, `/dashboard/analysis`, `/opponent`, `/game` (the
  harness injects a `router.push`), so there is nothing to prefetch from; adding speculative prefetches of every
  page from the dashboard would spend server work for clicks that cannot happen. Revisit if links are added.
- **`/analyze`**: no in-app link points at it (only `useKeyboardShortcuts` lists it as a chess page); it is a 308 in
  `next.config.ts` for external links. The harness step was dropped.

Tests: `IdlePrefetch.test.tsx` (2).

## Task 9 — opponent

Not a stuck loader: `/api/opponent/status` answers `indexed: true`; the "database ready" badge renders an empty
`span.animate-pulse` green dot, which the probe's skeleton heuristic counted as busy forever. The dot is now
`data-decorative aria-hidden="true"` (no visual change) and the probe ignores `[data-decorative]` and ≤16 px dots.
The real "indexing" spinner is unchanged. Test: `DatabaseStatus.test.tsx` (2); probe test extended.

## Task 10 — family members API

- `link/members`: owned links ∥ family edges, then every name ∥ the branch token. Names
  (`ce-student-name`), the primary's branch (`ce-student-branch`) and the branch's token candidates
  (`ce-branch-token`, expiry checked at read time) come from `ce-read-cache` (TTL 300 s; a failed lookup is not
  cached — `fetchStudentDisplayName` is the throwing variant of `getStudentDisplayName`). Ids are only ever the
  caller's own verified students.
- Token invalidation: `insertBranchToken`, `rotateBranchToken`, `revokeBranchToken` (`chess-empire-admin.ts`). The
  one-shot `scripts/generate-branch-invites.mjs` runs outside Next → TTL.
- `link/status`: membership and the pending-cookie check run together. It stays uncached — it is polled to detect a
  link landing — so no client cache entry was added for it.
- Client: `familyMembersQuery` (`family/members`, 30 s) backs `FamilySection` and the `/profile` warm-up; removal
  (`FamilySection`) and same-branch add (`AddFamilyMember`) invalidate it (`familyChanged`). Invite-based adds are
  accepted by someone else → 30 s staleTime.

Rounds: before ~6 in series; after 2 (warm: 1 Supabase round, CE reads cached). Expected 1.3–1.6 s → ~0.3–0.5 s,
and the profile card renders from cache on revisit. Tests: `members-p4.test.ts` (3: parallel start, warm call with no
CE/token reads + user isolation, token invalidation), `status.test.ts` (+1), `FamilySection.test.tsx` (+1).

## Cache inventory

Server (Next data cache):

| cache | key | TTL / max stale | tags | dropped by |
|---|---|---|---|---|
| CE schedule | — | 30 s / 150 s | `ce-tournaments` | register, cancel |
| ranks, config, legions, seasons | org | 300 s / 1500 s | `gamification-org:<org>` | admin proxies, season close |
| legion by branch | org, CE branch | 300 s / 1500 s | `gamification-org:<org>` | same |
| standings | org | 60 s / 300 s | `gamification-standings:<org>`, `gamification-org:<org>` | syncOrg, reversal, trophy grant, season close, admin proxies |
| CE student name | CE student | 300 s / 1500 s | `ce-student-name` | — (CE owns names) |
| CE student branch | CE student | 300 s / 1500 s | `ce-student-branch` | — (CE owns branches) |
| branch invite tokens | CE branch | 300 s / 1500 s | `ce-branch-token` | insert/rotate/revoke token |
| membership state (per user) | user, org | 60 s hard | `access`, `access:<user>` | P3 access invalidation points |

Client (`lib/cache`, per user, cleared on user switch):

| key | fresh | persisted | invalidated by |
|---|---|---|---|
| `subscription/status` | 60 s | yes | `subscriptionChanged` |
| `learn/course/<c>/<l>` | 15 s | yes (new) | lesson mutations (unchanged) |
| `puzzlerush/bests` | 60 s | yes | `puzzleRushRunRecorded` |
| `databases/list`, `databases/shared`, `databases/deleted` | revalidated on mount | no | write-through; delete/restore → `deleted` |
| `family/members` | 30 s | no | `familyChanged` |

Module state: puzzle queue (per filter) + unsolved puzzle (per user); ECO tables (one promise per session).

## Verification

- `npx tsc --noEmit`: clean.
- `npx eslint` on the 85 touched frontend `.ts/.tsx` files: **0 errors**, 10 warnings (all pre-existing patterns:
  `exhaustive-deps` on the puzzle page's existing callbacks / lesson page effect, `<img>` on the profile page).
- Frontend `npx vitest run` (full, run alone): **576 files / 5118 tests — 5117 passed, 1 failed.** The failure is
  `src/lib/tug-of-war/__tests__/bot.test.ts` › "a seen first roll plays the whole line with zero misses":
  `Test timed out in 5000ms` under full-suite load. It loops 300 deterministic seeds, the module is untouched by this
  branch (`git diff main..HEAD -- src/lib/tug-of-war` is empty), and it passes alone 3/3 (21/21). Same class as the
  P3 load flakes.
- New tests this phase: 11 new frontend test files plus additions to 14 existing ones (cache hit, miss,
  invalidation and user isolation for every new cache; every parallelized path); backend
  `test_lesson_by_slug_p4.py` (3); `scripts/nav-perf-fixtures.test.mjs` (6); harness 13/13.
- Backend targeted (lessons golden P4 + P3 learn golden + lesson progress/analytics/chat): 50 passed.
- Backend full suite (`PYTHONPATH=/tmp/p3-pydeps-only venv/bin/python -m pytest`, run alone, same exclusions as P3:
  `test_rls_isolation.py`, `test_rls_cross_org_fuzzer.py` (psycopg2 + prod DB) and
  `test_puzzle_rush_api.py::test_blueprint_registered_in_app` (loads prod `.env`)): **1571 passed, 2 skipped,
  1 failed.** The failure is `test_player_name_filter.py::test_player_name_carlsen_returns_games` with the TWIC query
  answering `'timeout': True` — the P3-documented load flake; the file passes alone 21/21 twice, and this branch only
  touches `api/lessons.py` on the backend.
- `NODE_OPTIONS=--max-old-space-size=3072 npx next build`: **succeeded**, in a detached worktree in `/var/tmp` (a
  symlinked `node_modules` is rejected by Turbopack — "points out of the filesystem root" — so the worktree used a
  hard-linked copy, `cp -al`). The PM2 mirror's `.next` was not touched; no google-font retry was needed. The build
  prints the same pre-existing `[access] membership context resolve failed … Dynamic server usage` notes as P3.

## Out-of-repo steps (not done here)

1. **Deploy order.** Backend first (`api/lessons.py`; `systemctl restart chess-backend`), then the frontend via
   `deploy.sh`. The frontend does not depend on the backend change.
2. **No migration.** Nothing in this phase needs SQL (migration 058 from P3 is still optional and unchanged).
3. **Seed + measure** (commands in task 0). Then sign off with `nav-perf.mjs --runs 3` on both hosts and
   `--user admin`; run the cleanup afterwards.
4. **Harness changes** live in `/root/clawd/scripts/nav-perf` (separate repo, uncommitted there).
5. **Tenant host** `nav-perf.chesster.io` must resolve on Vercel like other tenant subdomains.

## Skipped / notes

- Dashboard secondary streaming (task 2): assessed, not worth it after parallelization (see task 2).
- Static `privacy`/`for-schools` (task 8): blocked by the dynamic root layout; prefetched instead.
- `link/status` client cache (task 10): it is a poll and must read fresh.
- `PremiumCelebrationGate` still fetches `/api/subscription/status` itself (parallel, not on the content path).
- Lesson payloads are not persisted (the lesson page reads the in-memory cache synchronously at mount).
- CE tournaments stream via a promise prop instead of a Suspense fallback swap (keeps accordion state).
