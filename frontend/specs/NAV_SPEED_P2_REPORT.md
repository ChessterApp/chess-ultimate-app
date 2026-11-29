# Instant navigation — Phase 2 report (client data cache, 2026-11-29)

Branch `perf/instant-nav-p2` (from `main` cac3485f). Frontend only. No Flask changes, and no PowerSync Cloud or
Supabase dashboard changes. Not pushed, not deployed.

The result: a revisited section renders its last-seen data in the same frame and then refreshes in the background.
A first visit shows the section's in-place skeleton inside the shell. None of the migrated pages uses the full-screen
`LoadingScreen` any more.

## Task 1 — `useCachedQuery` (`src/lib/cache/`)

| file | role |
|---|---|
| `queryCache.ts` | Framework-free core: entries `{data, error, updatedAt, isValidating}`, in-flight promise, request seq, listeners, fetcher, staleTime. |
| `useCachedQuery.ts` | React binding (`useSyncExternalStore`) plus `useQueryDef(def)`. |
| `CacheAuthSync.tsx` | Mounted once in `ClientShell`. Binds the cache to the Clerk user and gives `prefetch` a token getter. |
| `queries.ts` | Shared query definitions (key + fetcher, unchanged API calls/shapes), `Linked<T>` for 403 "not linked", `HttpError`. |
| `invalidation.ts` | Mutation → invalidated keys map, `invalidateAfter(name)`. |
| `warmup.ts` | Hover/focus data warm-up (task 4). |
| `localCourses.ts` | Local PowerSync course list with API fallback (task 5). |

Behaviour:
- **Reads.** Data is returned synchronously on mount. It is revalidated in the background on mount or key change
  when older than `staleTime` (default 15 s; per-query overrides in `queries.ts`), and on window focus or
  visibility, throttled to 2 s and limited to watched keys.
- **Dedupe.** A concurrent `fetchQuery` for the same key joins the in-flight promise. Fetches start synchronously.
- **Out-of-order responses.** Each request takes a sequence number. A response is dropped if a newer request,
  `invalidate`, `setData` or a user switch happened after it started (generation counter).
- **Errors.** A failed request keeps the old data and records `error`. `isLoading` is true only while there is
  no data and no error. The exception is `useCourseProgress`, which keeps its earlier contract: a failure empties
  the map, because the Continue Learning card must never show unconfirmed numbers.
- **API.** `prefetch(key, fetcher)`, `invalidate(keyOrPrefix)` (matches whole `/` segments, refetches watched keys
  and returns a promise that settles when they land), and `setData(key, updater)` for optimistic updates (drops
  older in-flight responses).
- **Users.** Keys are `<userId>::<logical key>`. `setCacheUser` clears everything on sign-out or user switch,
  including sessionStorage. Watched entries are emptied in place, so mounted views re-render empty and then
  refetch for the new user. Public data (`{ public: true }`: dashboard course list, leaderboard, tournaments) is
  cached under `anon` for signed-out visitors. It is never served to a signed-in user.
- **Persistence.** Opt-in sessionStorage persistence (`persist: true`) is used only for the course list and the
  gamification profile. Entries are stamped with `PERSIST_VERSION` and capped at 50 KB. An entry from another
  version is ignored. Hydration is safe because `getServerSnapshot` is always empty, so the persisted data shows up
  only on client-side renders.
- **Tests.** `test/setup-query-cache.ts` (vitest `setupFiles`) resets the cache after every test.

## Task 2 — migrated fetch sites

| fetch site | endpoint | cache key |
|---|---|---|
| `app/learn/LearnClient.tsx` (course list) | PowerSync `courses` → `GET {API}/api/courses?locale=` | `learn/courses/<locale>` (persisted, 5 min) |
| `app/dashboard/ChessterDashboard.tsx` (course list) | `GET {API}/api/courses?locale=` | `learn/courses/<locale>` (public) |
| `hooks/useCourseProgress.ts` | `GET {API}/api/courses/progress` | `learn/progress` |
| `hooks/useLessonCompletions.ts` | `GET {API}/api/gamification/derived-profile` | `gamification/derived-profile` |
| `app/learn/[courseSlug]/page.tsx` | `GET {API}/api/learn/<course>?locale=` | `learn/course/<course>/<locale>` |
| `app/learn/[courseSlug]/[lessonSlug]/page.tsx` | `GET {API}/api/learn/<c>/<l>?locale=` | `learn/lesson/<c>/<l>/<locale>` (seeded into state; chat history stays uncached) |
| `app/dashboard/ChessterDashboard.tsx`, `app/profile/page.tsx` | `GET /api/gamification/profile` | `gamification/profile` (persisted) |
| `app/profile/page.tsx` | `GET /api/gamification/achievements` | `gamification/achievements` |
| `app/profile/page.tsx`, `app/avatar/page.tsx` | `GET /api/gamification/inventory` | `gamification/inventory` |
| `app/shop/page.tsx` | `GET /api/gamification/items` | `gamification/items` |
| `app/coins/page.tsx` | `GET /api/gamification/coins` | `gamification/coins` |
| `app/companion/page.tsx` | `GET /api/gamification/companion` (404 → `{gone}`) | `gamification/companion` |
| `app/cup/page.tsx` | `GET /api/gamification/cup`, `/api/gamification/seasons` | `gamification/cup`, `gamification/seasons` |
| `app/legion/page.tsx` | `GET /api/gamification/legion` | `gamification/legion` |
| `hooks/useSubscription.ts` (legacy path) | `GET /api/subscription/status` | `subscription/status` (staleTime 0) |
| `app/leaderboard/page.tsx` | `GET {BACKEND}/api/ratings/leaderboard?…` | `leaderboard/<league>/<provisional>` (public) |
| `app/tournaments/TournamentsCalendar.tsx` | `GET {BACKEND}/api/tournaments/calendar`, `/api/tournaments` | `tournaments/calendar/<y>/<m>`, `tournaments/list/<status>` (public) |

Not migrated, and why:
- **`CETournamentsView`.** Its data comes from the server snapshot (RSC) and it already polls every 15 s with
  optimistic updates. Its mutations do invalidate the cached tournament lists (below).
- **Companion sub-panels** (WeeklyGoal, QuestStrip, Watchtower, DueReview). Their own GETs are untouched. Their
  reward mutations now invalidate `gamification/*`, so the parent companion view and the profile refresh, which
  fixes an earlier gap.
- **`PuzzleSequence` GET, lesson chat history, `resolveLevelCompletion`.** These need per-interaction fresh data.
- **`LOCAL_FIRST_SUBSCRIPTION=true` (production).** Subscription still reads from PowerSync and the sync keeps it
  fresh. The legacy fetch path is the one now cached.

Bugs fixed on the way:
- The course page **Retry** button never refetched. It now calls `refetch()`.
- The checkout-return page now refreshes the shell's subscription status.
- The dashboard course fetch no longer runs before Clerk loads.

## Task 3 — mutation → invalidated keys (`lib/cache/invalidation.ts`)

| mutation (call site) | invalidates |
|---|---|
| lesson "in progress" POST (`lessonSlug/page.tsx`) | `learn/progress`, `learn/course`, `learn/lesson` |
| lesson completion POST (`lessonSlug/page.tsx` `saveCompletion`) | `learn/progress`, `learn/course`, `learn/lesson`, `gamification` (XP, coins, derived profile, standings…); also refetches the course page the celebration redirects to |
| puzzle complete POST (`PuzzleSequence`) | `learn/progress`, `learn/course`, `learn/lesson`, `gamification` |
| puzzles reset POST (`PuzzleSequence`) | `learn/progress`, `learn/course`, `learn/lesson` |
| shop buy POST (`shop/page.tsx`) | `gamification/items`, `gamification/coins`, `gamification/inventory`, `gamification/profile` |
| loadout PUT (`avatar/page.tsx`) | `gamification/inventory`, `gamification/items`, `gamification/profile` |
| coins claim POST (`coins/page.tsx`) | `gamification/coins`, `gamification/profile` |
| companion egg / hatch (`companion/page.tsx`), quest start (`QuestStrip`), watchtower answer (`WatchtowerPanel`), due review (`DueReviewPanel`) | `gamification` |
| checkout return, activation confirmed (`upgrade/success/UpgradeSuccessContent.tsx`) | `subscription` |
| CE register / cancel (`CETournamentsView`), registration form (`tournaments/[id]/register`) | `tournaments` |

Checked and intentionally not mapped:
- **Weekly-goal PATCH.** It changes no cached key, and the panel reloads itself.
- **Coins "instructions" POST.** It is read-only.
- **Whop checkout POSTs** (`PlanPicker`, onboarding, org checkout). These leave the app (full navigation). The
  return page invalidates.
- **Tutor chat POST.** Chat history is not cached.
- **Family member DELETE.** Not cached.
- **`premium-welcome` POST.** Not cached.

Each mutation awaits (or fires) `invalidateAfter` only on success. Where the page used to `await load()`, it now
`await`s the invalidation, which resolves after the watched view has refetched, so the busy-state timing is
unchanged.

Access gating is unchanged. Cached subscription data is display-only (paywall copy and prompts). No mutation
reads it, and the server still enforces access on every gated request.

## Task 4 — hover/focus warm-up

`PrefetchLink` now calls `warmSection(href)` on hover and focus, and `cancelWarmSection` on mouse leave. Like
before, it does this only under `INSTANT_LOADING`, which is on in production. The custom `onWarmup` (Maia for
`/play`) is unchanged.

Section map (`warmup.ts`):

| href | queries warmed |
|---|---|
| `/dashboard` | courses, progress, derived-profile, profile |
| `/learn` | courses, progress |
| `/profile` | profile, inventory, achievements |
| `/shop` | items |
| `/coins` | coins |
| `/avatar` | inventory |
| `/cup` | cup, seasons |
| `/legion` | legion |
| `/leaderboard` | leaderboard |
| `/tournaments` | list on phones, this month's calendar otherwise |
| `/companion` | companion (only when `COMPANION_ENABLED`) |

- Warm-up is debounced by 120 ms. Repeat hovers coalesce. Each key is prefetched once while fresh (30 s).
- It is skipped when signed out, on `saveData`, and on `slow-2g`/`2g`.
- Today the sidebar and bottom nav link to `/dashboard`, `/learn` and `/profile` through `PrefetchLink`. The profile
  page's shop/avatar/cup/legion links are plain `<Link>` from Phase 1, so they get RSC prefetch only. Switching them
  to `PrefetchLink` would warm their data too. That is a follow-up.

## Task 5 — local PowerSync data for learn pages

Findings:
- The repo has no sync-rules file. The rules live on PowerSync Cloud.
- `PRD-powersync-activate.md` records the deployed rules: `global_content` syncs `SELECT * FROM courses`,
  `lessons` and `lesson_puzzles`, and `user_data` syncs `user_progress` and others.
- The client schema (`lib/powersync/schema.ts`) had drifted from the real tables. It has no
  `order_index`/`slug`/translation columns on `courses`, `lessons` has `course_id` but the real table hangs lessons
  off `module_id`, and `user_progress` has `completed` where the real table has `status`.
- `modules` is not synced.

Done (repo-only):
- **Course list.** `courses` gained the real columns `order_index`, `slug`, `title_ru`, `description_ru`,
  `title_kk` and `description_kk`. Adding view columns is harmless; missing ones read as NULL.
- **Local read with API fallback.** `localCourses.ts` reads `SELECT * FROM courses ORDER BY order_index` and
  localizes exactly like the backend `localize()`: translated field if present, English-derived slug for non-en. It
  falls back to the API when any of these holds:
  - PowerSync isn't connected or `hasSynced` is false
  - the table is empty
  - the query throws
  - the locale isn't one the backend localizes (`kz` → API, because the backend falls back to Accept-Language)
  - no translated title is synced at all for `ru`/`kk`
- **Shared cache entry.** The local read uses the same cache key as the API, so the dashboard and Learn share one
  entry.

Not done, because it needs a PowerSync Cloud sync-rule change:
- **What's missing.** Course detail, lesson, and per-course progress all need `modules` (lesson → course mapping)
  and the real lesson columns. Those pages use the cached API path only.
- **The rule change (apply in the PowerSync dashboard, then extend `schema.ts`):**
  ```yaml
  bucket_definitions:
    global_content:
      data:
        - SELECT * FROM courses
        - SELECT * FROM modules        # NEW: lessons hang off modules (module_id → course_id)
        - SELECT * FROM lessons
        - SELECT * FROM lesson_puzzles
  ```
- **Client follow-up after that change:**
  - add a `modules` table (`course_id`, `title`, `description`, `order_index`, `title_ru`, `description_ru`)
  - add the real `lessons` columns (`module_id`, `slug`, `order_index`, `requires_lesson_id`, `title_ru`,
    `content_ru`, `hint_text_ru`, `success_message_ru`, …)
  - add `user_progress.status` / `completed_at`
  - then port `compute_progress_by_course` and the `/api/learn/<course>` shape to local SQL, behind the same
    API fallback
- **Caveat.** The lesson endpoint also returns server-computed fields (`exercise_solution`, `course_level`,
  `has_multiple_puzzles`, `puzzle_count`). The lesson page should probably stay on the API.

## Task 6 — spinners → skeletons

Every full-screen `LoadingScreen` on the migrated pages is gone. Each page now renders its route's own skeleton,
only while nothing is cached (`isLoading`):

| page | skeleton |
|---|---|
| learn | `learn/loading` |
| course | `[courseSlug]/loading` |
| lesson | `[lessonSlug]/loading` (board) |
| dashboard | `dashboard/loading` |
| shop, avatar | `SectionSkeleton` grid |
| coins, cup, legion, companion | `SectionSkeleton` list |
| profile (Clerk loading) | `SectionSkeleton` list |

The leaderboard and tournaments keep their existing inline "Loading…" (they had no full-screen spinner). With
`INSTANT_LOADING` on (production), the skeletons are the existing minimal gradient placeholder.

## Tests

New:
- `lib/cache/__tests__/queryCache.test.ts` (14 tests): dedupe, out-of-order drop, error keeps data, invalidate
  (stale + drop in-flight + refetch watched), segment-prefix matching, optimistic `setData`, user switch drops
  late responses, sign-out clears memory and storage, persistence version/size, prefetch token/fresh/signed-out,
  focus revalidation.
- `useCachedQuery.test.tsx` (9 tests).
- `CacheAuthSync.test.tsx` (3 tests).
- `localCourses.test.ts` (6 tests).
- `warmup.test.ts` (5 tests).
- `components/__tests__/PrefetchLink-warmup.test.tsx` (1 test).
- `lib/cache/__tests__/invalidation.test.ts` (11 tests): each mutation leaves exactly its keys stale.

Call-site tests, one per mutation path. Each also checks that a failure invalidates nothing where it applies:
- `lib/cache/__tests__/gamification-mutations.test.tsx` (5 tests: shop, avatar, coins, companion egg, failed buy)
- `components/companion/__tests__/panels-cache.test.tsx` (3 tests: quest, watchtower, due review)
- `learn/[courseSlug]/[lessonSlug]/__tests__/page-cache.test.tsx` (4 tests: in-progress, completion + course
  warm, cached revisit without skeleton, failed refresh keeps the lesson)
- `components/chess/__tests__/PuzzleSequence-cache.test.tsx` (3 tests)
- `tournaments/[id]/register/__tests__/register-cache.test.tsx` (2 tests)
- added cases in `CETournamentsView.test.tsx` (2 tests) and `UpgradeSuccessContent.test.tsx` (1 test)

Updated mocks: `companion/__tests__/page.test.tsx` (Clerk + `INSTANT_LOADING`), `ClientShellStable.test.tsx`
(`CacheAuthSync`).

Verification results: see the final commit message (tsc, eslint, full vitest, `next build`).

## Risks / follow-ups
- **Stale windows.** Data changed outside these mutation paths (an admin confirming a coin purchase, the
  tournament-results cron, another device) shows up after `staleTime` or a window focus. The defaults are 15 s; the
  course list is 5 min; leaderboard and tournaments are 60 s.
- **Phase 1's 30 s `staleTimes` residual risk on the Chess Empire homepage remains.** That homepage is
  server-rendered and doesn't use this cache.
- **No browser QA on a real signed-in session** (auth wall).
