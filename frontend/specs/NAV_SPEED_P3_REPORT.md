# Instant navigation — Phase 3 report (cut server round trips, 2026-11-30)

Branch `perf/instant-nav-p3` (from `main` 9ef7c316). Not pushed, not deployed, PM2/gunicorn not restarted.
No SQL was applied to any database, and nginx, systemd, dashboards, Edge Config and `.env*` files were left untouched.

| commit | scope |
|---|---|
| 413bc9e0 | Next: per-user access cache for layout guards + invalidation (task 1) |
| 384b2092 | Next middleware org lookup cache + Flask `Cache-Control` on org lookups (task 2) |
| c3d771d4 | Flask CORS `max_age=86400` (task 6) |
| 9bda840d | Flask course tree cache, Learn endpoints on it, optional SQL RPCs + migration 058 (tasks 3, 5) |
| aac1b162 | Flask per-user membership cache (task 4) |
| f1c8aefe | Puzzle Rush finish: school links read alongside the finish RPC (task 5) |

## Task 1 — layout guards (Next)

**Mechanism.** `unstable_cache` from `next/cache`. This app does not enable `cacheComponents`, so `'use cache'` is not
available without a much larger migration. The docs in `node_modules/next/dist/docs/` (Caching, previous model)
recommend `unstable_cache` for this case.

`src/lib/access-cache.ts`
- `cachedPerUser(name, load)` keys on `['access-cache', name, userId]` with tags `access` and `access:<userId>`, and
  `revalidate: 60`.
- **Hard TTL.** `unstable_cache` serves a stale entry while it revalidates in the background (checked in
  `next/dist/server/web/spec-extension/unstable-cache.js`). That means a revoked membership could otherwise be served
  once more after any amount of idle time. To prevent this, each entry is stamped with `loadedAt`, and an entry older
  than 60 s is ignored in favour of a fresh lookup. Staleness is therefore at most 60 s.
- A failed lookup throws inside the cached function and is never stored. The caller still fails open, as before.
- `invalidateAccessCache(userId?)` → `revalidateTag(tag, { expire: 0 })`, so the next read is a blocking miss. With no
  user id it drops the global `access` tag (every user). It never throws: outside a request scope it logs, and the
  TTL still applies.

`src/lib/access-membership.ts`. `resolveMembershipContext()` (membership state plus the personal-subscription
override) now reads through the cache, keyed by the Clerk user id. `{ fresh: true }` bypasses it. This feeds:
- the root layout's `MembershipProvider`
- `requireAccess()` in the play/coach/database/games/editor layouts
- `resolveLearnCeiling()` (learn/[courseSlug] and the empire homepage)
- `learn/page.tsx`

**Kept fresh.** `requireApiAccess()` now uses `resolveAccessPolicy({ fresh: true })`. It guards the coach and explorer
API routes, which hand out paid value, so revocation takes effect there immediately.

`resolveLearnCeiling`:
- The public course list fetch now has `next: { revalidate: 300 }` (keyed by locale in the URL).
- Per-user progress is still read fresh, because finishing a level moves the ceiling.
- Full-access users still make no backend call.

**Streaming.** The gated layouts already render their guard inside `SuspendedGuard` (Suspense with the section
skeleton) since Phase 1, so the shell streams while the guard resolves. A guard redirect still wins over the
children. The root layout's membership lookup was not moved behind Suspense: `MembershipProvider` wraps the whole
shell, and with the cache that read is now usually a data-cache hit.

**Invalidation points** (every frontend write that changes `organization_members` link state or `subscriptions`):

| write | tag dropped |
|---|---|
| `chess-empire-admin.ts` `updateMemberStatus` (freeze / unfreeze / revoke, incl. CE event-driven `syncFreezeThawByStudent`) | `access:<row.user_id>` |
| `chess-empire-admin.ts` `setMemberAccessExpiry` (trial extend / full access) | `access:<row.user_id>` |
| `chess-empire-admin.ts` `adminLinkStudent` (may re-point a row from a placeholder user) | `access` (all) |
| `chess-empire-link.ts` `confirmPendingLink` / `rejectPendingLink` | `access:<clerkUserId>` |
| `chess-empire-jwt-link.ts` `upsertMemberLink` (invite JWT link, online trial, link-existing; conflict target is the student) | `access` (all) |
| `api/chess-empire/link/members/[studentId]` DELETE (remove family member) | `access:<userId>` |
| `api/whop/webhook` individual subscription upsert (checkout return, renewals, cancels) | `access:<clerk_user_id>` |

Not invalidated, and why:
- **Promo redeem, org billing.** These only touch `organizations` / `organization_billing`, which the access policy
  does not read.
- **Family-link invites.** These write a separate table that the resolver does not read.
- **Checkout return page.** It is client-only. The state change arrives through the Whop webhook above.
- **Writes made outside Next.** The nightly CE sync, the Flask backend and the CE admin app are bounded by the 60 s
  TTL alone.

**Known limitation.** `getPersonalSubscription` swallows its own errors and returns "inactive", so that answer can be
cached for ≤60 s. This only affects frozen/expired members who pay personally, and only during a Supabase error.

Tests:
- `src/lib/__tests__/access-cache.test.ts`. An in-memory `unstable_cache` model with real stale-while-revalidate
  semantics. Covers allowed (second nav skips the lookup), denied (also from cache), membership expired after the
  TTL, user switch, per-user and global invalidation, `fresh`, failure not cached, override cached, and signed-out.
- `learn-ceiling-server.test.ts`. The course list is cached for 5 min, progress is not, and full access makes no
  fetch.
- `require-api-access.test.ts`. Asserts the fresh read.
- `chess-empire-admin.test.ts`. A status change invalidates the member's user, and `adminLinkStudent` invalidates
  all users.

## Task 2 — middleware org lookup

`src/lib/org-lookup-cache.ts` `createOrgLookup(fetcher)` is used by `middleware.ts` for both slug and custom-domain
lookups. It replaces two hand-rolled maps.

| case | behaviour |
|---|---|
| found | fresh 5 min; then served stale **immediately** while a background refresh runs (`event.waitUntil`) |
| 404 | negative-cached as `null` for 60 s (before: slugs not cached at all; custom domains cached any non-2xx for 5 min) |
| timeout / 5xx | not cached; a known org keeps its last answer (stale-if-error), an unseen one is `null` this time |
| concurrency | one in-flight request per key |
| bound | 1000 entries per map (oldest evicted) |

- The fetch carries `next: { revalidate: 300 }`. Middleware runs with a work store and incremental cache, so where
  the platform shares a data cache (Vercel) a cold isolate can be filled without calling Flask. Only 200s are stored
  there (`patch-fetch.js` checks `res.status === 200`), so the 60 s negative TTL is unaffected.
- **Not done: skipping the lookup for RSC/prefetch.** The Next 16 Proxy docs state that Flight headers (`rsc`,
  `next-router-prefetch`) are stripped before middleware sees the request, so these requests can't be told apart
  safely. Their render also needs `x-org-id`. With SWR the lookup is a memory hit for them anyway.
- **Flask** (`routes/admin.py`). 200 responses from `by-slug` and `by-custom-domain` now send
  `Cache-Control: public, max-age=300, stale-while-revalidate=600`. 404s stay uncacheable. The response is the
  `organizations` row: org-level config, identical for every caller, no auth, no cookies, nothing user-specific.
  - Follow-up worth doing separately: the row is `select('*')`, so it includes `contact_email`, `sso_metadata` and the
    Vercel/Resend ids. That was already exposed by this unauthenticated endpoint before this change. Narrowing the
    select needs an audit of every consumer.
- Tests:
  - `org-lookup-cache.test.ts` (8): fresh, SWR, negative 60 s, transient-not-cached, stale-if-error, dedupe, 404 vs
    5xx mapping, revalidate option.
  - `test_admin_api.py` and `test_middleware_custom_domain.py`: header present on 200, absent on 404.
  - The existing middleware suites (22) pass unchanged.

## Task 3 — Flask static course tree cache

`backend/services/course_tree.py`:
- **Structure.** A `CourseTree` of courses (by `order_index`), `modules_by_course`, `lessons_by_module`,
  `module_course` and `lesson_course`. It holds raw rows with every locale column; localization happens at response
  time, so one tree serves all locales. It contains no user data.
- **TTL.** 300 s, per worker process.
- **Locking.** A module lock with double-checked loading, so concurrent cold callers share one load. A failed load is
  not cached.
- **Cold load.** `courses`, `modules` and `lessons` are read in parallel (3 threads ≈ one round trip of wall time),
  each paginated with `.range()` past PostgREST's 1000-row cap. Order is `order_index, id`.
- **Consumers** (`api/lessons.py`):
  - `get_cached_courses()` and `get_cached_lessons_for_course()`. Same names, now backed by the tree. This replaced
    the old non-thread-safe `_cache` dict.
  - `learn/<course>`, `courses/progress` (`compute_progress_by_course`, also used by the restricted ceiling and level
    analytics), `derived-profile` (`_lesson_xp_by_id`), slug resolution, `/api/courses`, and
    `/api/courses/<id>/modules`.
- **Invalidation.** `invalidate_course_tree()`. No backend route writes courses, modules or lessons: content changes
  come from `scripts/import_lichess_study.py`, `commands/migrate.py`, migrations and the Supabase dashboard, all
  outside the API process. The 5 min TTL bounds staleness, the same as the old `_cache`. Call
  `invalidate_course_tree()` from any future in-process content write.
- **Bug fixed on the way.** `get_lesson_by_slug` added `course_slug` / `progress_status` keys to the cached lesson
  dict itself, because `localize()` returns the cached row as-is for `en`. That leaked one user's `progress_status`
  into later responses served from the shared cache. It now copies first. There is a regression test.

## Task 4 — Flask membership cache

`utils/auth.py`:
- **Cache.** `resolve_membership_restriction` keeps the per-request `g` cache and adds a per-process
  `user_id → (expiry, result)` cache. The TTL is 60 s, it is lock-protected, and it is bounded at 10k entries.
- **What is stored.** Only successful lookups. The fail-open answer after a Supabase error is never cached.
- **Invalidation.** `invalidate_membership_cache(user_id=None)`, called from:
  - `routes/admin.py` `remove_member` (that user)
  - `routes/webhooks.py` Clerk `organizationMembership.deleted` (that user)
  - the `user.created` CE invite-JWT link upsert (all users, since the conflict target is the student)
- **Not invalidated.** Role, branch or owner writes (`onboarding`, `branches`, `super_admin`, `ownership_transfer`,
  Clerk member created/updated) touch rows without `external_source`, which the resolver filters out. Frontend,
  CE-sync and other-worker writes are bounded by the TTL. Gunicorn workers each hold their own copy.
- **Fresh checks.** No gated route needs one. Every `require_active_membership` route is a read (games list/get,
  openings by-position/candidates, opponent analysis ×6). Maia `/move` is a stateless compute call. The Learn
  ceiling is also a read. None writes or grants persistent paid value. The Next side keeps its paid-value API guard
  fresh (task 1).
- **Tests.** `tests/test_membership_cache.py`: allowed looked up once across requests, denied from cache, frozen
  after TTL → 403, user isolation, per-user invalidation, failure fails open and is not cached, and the
  admin-remove + Clerk-webhook invalidation calls.

## Task 5 — heavy endpoints

### Query counts (measured on the golden fixture by the counting fake; asserted in `test_learn_endpoints_p3.py`)

"Seq" is the number of sequential round trips, i.e. wall time at ~0.6 s each from the VPS. "Q" is the number of
queries.

| endpoint | before cold | before warm | after cold | after warm | with `LEARN_STATS_RPC=1` |
|---|---|---|---|---|---|
| `GET /api/courses/progress` | 4 Q / 4 seq | 3 Q / 3 seq | 4 Q / **2 seq** (tree ∥ ×3, then progress) | **1 Q** | **1 RPC**, cold or warm |
| `GET /api/gamification/derived-profile` | 7 Q / 7 seq (2 per course) | 2 Q | 4 Q / **1 seq** (progress ∥ tree) | **1 Q** | **1 RPC** |
| `GET /api/learn/<course>` | 5 Q / 5 seq | 4 Q / 4 seq | 5 Q / **2 seq** (tree; membership ∥ progress) | **1 Q** (membership cached) | — |
| `GET /api/courses`, `/api/courses/<id>/modules` | 1 | 1 | 3 Q / 1 seq | **0** | — |
| `POST /api/puzzlerush/runs/finish` (survival, school writes on) | RPC → links → CE push → save | | links ∥ RPC → CE push → save (**−1 seq**) | | — |
| `POST /api/puzzlerush/runs/finish` (other modes / school writes off) | 1 RPC (+ per-process cached Clerk name) | | unchanged: already one DB trip | | — |

"Cold" means a cold tree/membership. On a warm worker (the common case), the learn endpoints go from 3–4 sequential
Sydney trips to 1.

### Parallelization

| site | runs concurrently | pool |
|---|---|---|
| course tree cold load | the three table reads | 3 threads |
| `derived-profile` | the XP table / tree load and the `user_progress` read | `_io_pool`, `api/lessons.py`, 8 threads per worker |
| `learn/<course>` | the progress read and the membership / ceiling check (the read is simply unused on a 403) | `_io_pool` |
| puzzle-rush finish | the school-link read and the finish RPC, only when `CHESS_EMPIRE_WRITE_KEY` is set and the run is survival | 4 threads |

The pools are small and per worker, far under httpx's default 100-connection pool.

### SQL functions (migration) — `backend/migrations/20261130_058_learn_stats_rpc.sql`

- **Number.** 058, because 057 is already used by two unmerged branches (`wip/avatar-evolution-p1`,
  `feat/phone-telegram-auth`).
- **Location.** `backend/migrations/` as instructed. The dated sequence up to 056 lives in `supabase/migrations/`;
  move the file there if that is the canonical apply path.
- **Functions.**
  - `learn_course_progress_counts(p_user_id text)` returns `(course_id, total_lessons, completed_lessons)` per course.
  - `learn_derived_profile_stats(p_user_id text)` returns jsonb
    `{total_completions, completion_dates, xp_counts:[{lesson_type, level, n}]}`.
  - Python still does the percentage rounding (`round()`, banker's rounding) and the XP table (`api/lesson_xp.py`),
    so both live in one place and the bytes match.
- **Privileges.** `SECURITY INVOKER`. `REVOKE ALL … FROM PUBLIC, anon, authenticated; GRANT EXECUTE … TO
  service_role`. They take an arbitrary user id, so only the service role may call them.
- **Flag.** `LEARN_STATS_RPC=1` in the backend env, default off.
  - Flag on but the function is missing (PGRST202 / 42883): falls back to the Python path and remembers it for the
    process lifetime, so restart after applying.
  - Flag on but the call fails for another reason: falls back for that request and retries the RPC next time.
- **Order.** `completion_dates` keeps the same unspecified order as the plain `user_progress` read it replaces. The
  frontend streak calculation is order-independent.

**Golden / compat tests** (`tests/test_learn_endpoints_p3.py`, `tests/golden/learn_endpoints.json`):
- **How the golden file was made.** The pre-P3 code was run on a fixture (out-of-order rows, localized and generated
  slugs, an empty course, an orphan lesson, another user's rows, null `completed_at`). The response bytes were saved
  for 10 requests: progress, derived, learn ×5 incl. 404, `/api/courses` ×2, modules.
- **Assertions.** The new Python path is byte-identical cold and warm. The RPC path is byte-identical with one round
  trip. Flag on + missing function → fallback, byte-identical, not retried. Transient RPC error → fallback, retried
  next time. Flag off → no RPC. A restricted member is still 403'd above the ceiling. The lesson view no longer leaks
  into the tree.
- **Real-SQL check.** The Python stand-ins used by the RPC tests (`tests/course_tree_fixture.py`) were checked
  against a real PostgreSQL 16.15 scratch cluster (`initdb` in `/tmp`, socket only, then stopped). It loaded the
  fixture, applied migration 058 and ran both functions for three users (incl. an unknown one): all MATCH.
  `has_function_privilege` was true for `service_role` only and false for `anon` and `authenticated`. No live
  database was touched.

`tests/test_course_tree.py`: ordering/mapping, TTL reload, invalidate, failed load not cached, pagination, and
single-flight under 5 concurrent cold callers.

## Task 6 — CORS preflight

- `backend/utils/cors.py` `configure_cors(app, origins)` → `CORS(app, origins=origins, supports_credentials=True,
  max_age=86400)`. `app.py` calls it with the unchanged origin list (env origins + tenant-subdomain regex).
- `tests/test_cors_preflight_cache.py` checks that an OPTIONS response carries `Access-Control-Max-Age: 86400`,
  allow-origin and credentials are unchanged, and an unknown origin is still rejected. Chrome caps the value at
  7200 s and Firefox at 86400 s.

## Task 7 — nginx http2 (not applied)

Finding: `curl --http2 https://api.chesster.io/health` already negotiates **HTTP/2**. nginx 1.24 enables `http2` per
listen socket, and `vps.chesster.io` declares `listen 443 ssl http2;` on the same `*:443` socket. The change below
only makes it explicit, so removing the `vps.chesster.io` site would not silently drop HTTP/2 for the API:

```diff
--- /etc/nginx/sites-available/api.chesster.io
+++ /etc/nginx/sites-available/api.chesster.io
@@ server {   # api.chesster.io, TLS block
-    listen 443 ssl; # managed by Certbot
+    listen 443 ssl http2; # managed by Certbot
     ssl_certificate /etc/letsencrypt/live/api.chesster.io/fullchain.pem; # managed by Certbot
```

Apply: `sudo nginx -t && sudo systemctl reload nginx`. On nginx ≥ 1.25.1 use `listen 443 ssl;` plus `http2 on;`
instead.

## Verification

- `npx tsc --noEmit`: clean.
- `npx eslint` on the 16 touched frontend files: 0 errors, 0 warnings.
- Frontend `npx vitest run` (full, run alone): **565 files / 5059 tests passed, 0 failed**.
- Backend targeted: 281 passed. This covers the 17 touched/related modules: learn P3 golden, course tree, membership
  cache/access, courses progress, derived profile, CORS ×2, admin API, custom domain, puzzle rush ×3, lesson
  analytics, cache headers, webhooks ×2.
- Backend full suite (`venv/bin/python -m pytest`, run alone): **1569 passed, 2 skipped, 0 failed**. Exclusions,
  none of them caused by this branch:
  - `tests/test_rls_isolation.py` and `tests/test_rls_cross_org_fuzzer.py`: `psycopg2` is not installed, and these
    connect to the database named in `backend/.env` (prod), which is not allowed here.
  - `test_puzzle_rush_api.py::test_blueprint_registered_in_app`: imports the real `app.py` in a subprocess, which
    loads `backend/.env` (prod credentials).
- About an earlier run: with the full vitest suite running at the same time on this 4-core box, 6
  `test_player_name_filter.py` tests failed with TWIC query timeouts (`'timeout': True`), and one vitest test
  (`useGeminiLive.routes.test.ts` › make_game_move, `waitFor`) failed. Run alone, both pass on this branch (21/21,
  13/13) and on a `main` worktree (21/21, 13/13). Both are load flakes, not regressions. The clean runs above were
  sequential.
- `NODE_OPTIONS=--max-old-space-size=3072 npx next build`: **succeeded**. It was run in a detached worktree in
  `/var/tmp` so the PM2 mirror's `.next` was not touched; no google-font retry was needed. The gated routes (/play,
  /coach, /database, /games, /editor, /learn) are still `ƒ` dynamic.
  - The build prints `[access] membership context resolve failed … Dynamic server usage` for a few routes during
    static analysis. That is the pre-existing `catch` in `resolveMembershipContext` (same message on `main`)
    swallowing `auth()`'s dynamic-usage signal. It is not new, and those routes still build as dynamic.

## Out-of-repo steps (not done here)

1. **Deploy order.** Backend first (gunicorn restart picks up the tree/membership caches, CORS max-age and org
   `Cache-Control`), then the frontend via `deploy.sh`. The frontend changes don't depend on the backend ones.
2. **Optional: SQL functions.** Apply `backend/migrations/20261130_058_learn_stats_rpc.sql` to Supabase main
   (`psql "$SUPABASE_DB_URL" -f backend/migrations/20261130_058_learn_stats_rpc.sql`). Then set `LEARN_STATS_RPC=1`
   in `backend/.env` and `systemctl restart chess-backend`. Without both steps nothing changes. If the flag is set
   first, the API falls back silently and must be restarted after applying.
3. **Optional: nginx.** The explicit http2 diff above.
4. **Measure.** Re-run the Phase 0 nav harness and compare the Flask prod log averages (derived-profile,
   courses/progress, learn/<course>, org by-slug call volume, OPTIONS count).

## Skipped / notes

- **`'use cache'`.** Not used: it requires turning on `cacheComponents` app-wide, a separate migration.
  `unstable_cache` is the documented mechanism without it.
- **RSC/prefetch skip in middleware.** Not done, for the reasons in task 2.
- **Puzzle Rush finish.** Non-survival runs were already a single DB RPC; only the survival school path gained
  parallelism.
- **Per-worker caches.** The Flask caches live per gunicorn worker. An invalidation reaches only the worker that
  handled the write; the others converge within the TTL (60 s membership, 5 min tree).
- **Test environment.** `responses` and `pyyaml` (needed by `test_middleware_custom_domain.py` and others) are not
  in the backend venv. They were installed to `/tmp/p3-pydeps-only` and put on `PYTHONPATH` for the runs; the venv
  itself was not modified.
