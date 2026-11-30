# Instant navigation — analysis & plan (2026-11-28)

Goal: every click between sections/pages feels instantaneous (shell + skeleton/cached content
in <100 ms, fresh data shortly after, never a blank/frozen screen or full-screen spinner on revisit).

## Measured facts
- Supabase main DB `qtzujwiqzbgyhdgulvcd` = AWS ap-southeast-2 (Sydney). Chess Empire DB = ap-southeast-1 (Singapore).
- Flask VPS = DO sfo2. Vercel functions = iad1 (no region set). Users = Kazakhstan.
- One PostgREST query from the VPS: ~0.57–0.63 s (measured 4x); Supabase itself reports ~36 ms. The rest is distance.
- Flask prod log (24h, avg/max ms): derived-profile 3667/8581, courses/progress 1342/6418,
  learn/<course> 1115/2746, puzzlerush/runs/finish 1462/4734, org by-slug 429 (2042 calls/day).
- ~1866 OPTIONS preflights/day — almost every authenticated call costs 2 trips to SFO.
- First HTML from Vercel edge: 0.19–0.37 s (fine). The cost is after the click.

## Bottlenecks (ranked)
1. Geography: every DB read crosses oceans (Sydney ↔ SFO/iad1 ↔ Almaty), and endpoints chain them sequentially.
2. Built-in 400 ms delay: `PageTransition.tsx:35` AnimatePresence mode="wait" (200 ms exit + 200 ms enter) on every nav.
3. App shell rebuilt when crossing MUI ↔ non-MUI routes: `ClientShell.tsx:128` conditional `<MuiProvider>` wrapper
   remounts sidebar/nav/SubscriptionProvider; first time shows full-screen PageSkeleton.
4. No client data cache: pages fetch in useEffect behind full-screen LoadingScreen, refetch on every visit.
   `LearnClient.tsx:66` `_v=Date.now()` defeats caching. Same data (courses, progress, gamification profile,
   subscription) refetched by several components.
5. Server guards on every soft nav: `requireAccess()` in play/coach/database/games/editor layouts,
   `resolveLearnCeiling` in learn/[courseSlug], membership in root layout — each a Sydney round trip.
   No `loading.tsx` for play, coach, games, editor, leaderboard, tournaments, learn/[courseSlug], gamification pages.
   No `staleTimes` → revisits go back to the server.
6. Flask endpoints run N sequential queries; static course/module/lesson tree re-queried every call;
   `require_active_membership` adds a query to every learn/openings/maia/games call.
7. Tenant-host middleware: org lookup (`middleware.ts:218`) on every request incl. RSC + prefetch, per-isolate cache only.
8. Shared bundle: onnxruntime (~146 KB gz) pulled into every route via `maia.ts:1` value import of `Tensor`.
9. Service worker routes every RSC request through network-first + unbounded cache (`sw.js:239`).
10. PowerSync already syncs courses/lessons/user_progress locally but those pages still read from Flask.
11. CORS without max_age; nginx without http2; coach routes hop iad1 → sfo2 → Sydney.

## Plan

### Phase 0 — baseline harness (do first)
Playwright script, logged-in test user, apex + chess-empire hosts: click through
dashboard → learn → course → lesson → puzzle → play → games → profile → leaderboard → coach and back.
Record per click: time to shell visible, time to content, # of requests, spinner shown y/n. Re-run after each phase.

### Phase 1 — instant-feel frontend (low risk, no backend)
- PageTransition: drop `mode="wait"` / exit animation (enter-only fade ≤120 ms or none).
- Always mount MUI ThemeProvider (stable tree; no shell remount). Add `/play` coverage.
- `loading.tsx` skeletons for every section lacking one (shell stays, content area skeleton).
- `experimental.staleTimes` (dynamic ~30 s, static ~180 s) — per Next 16 docs in node_modules.
- Remove `_v=Date.now()`; make `maia.ts` import `Tensor` type-only / lazy so onnxruntime leaves the shared chunk.
- SW: stop intercepting RSC/prefetch requests.
- Convert button-style `router.push` nav (profile ×6, logo, lesson) to `<Link>`.

### Phase 2 — client data cache (the "language-switch pattern" applied to data)
- One small SWR-style module cache (`useCachedQuery`): show last data instantly, revalidate in background,
  drop stale responses, dedupe in-flight requests. No new heavy dependency needed.
- Apply to courses, course progress, course detail, lesson, gamification profile/achievements/inventory,
  subscription, leaderboard, tournaments, coins/shop/companion/cup/legion/avatar.
- Warm on hover/focus via `PrefetchLink` `onWarmup` (data, not just RSC).
- Read courses/lessons/progress from PowerSync local SQLite (add `modules` to sync rules) → learn pages render from disk.
- Replace full-screen LoadingScreen with in-place skeletons only when nothing is cached.

### Phase 3 — cut server round trips
- Next: cache membership/access per user (short TTL, `'use cache'`/`unstable_cache` or Clerk session claims) so
  layout guards stop hitting Sydney on each nav; stream guard behind Suspense where possible.
- Middleware org lookup: fetch cache / Edge Config + `Cache-Control` on Flask `by-slug`.
- Flask: in-process cache of the static course tree (shared across endpoints); parallelize remaining queries;
  short-TTL membership cache; rewrite `derived-profile` and `courses/progress` as one SQL RPC/view each.
- `CORS(max_age=86400)`; nginx `http2`.

### Phase 4 — every page on par with the fastest (added 2026-11-30)
Target, measured by `nav-perf.mjs --all`: every page shows content in **≤100 ms when its data has been seen before**
and **≤300 ms on a first visit**, with no spinner. Today's fastest pages (learn, games, profile, coach, settings,
dashboard on a revisit) show content in 26–60 ms.

All-pages scan `allpages-20261130-0517` (desktop, 33 routes × 2 hosts, first visit / revisit, ms to content):

| page | apex | chess-empire | cause (file refs from the code trace) |
|---|---|---|---|
| tournaments | 506 / 185 | **2888 / 3339** | `tournaments/page.tsx:16` force-dynamic; `ce-tournaments-data.ts:99-218` ~6 uncached CE rounds in series; revisit only fast inside the 30 s staleTimes window |
| dashboard (hard load) | 1177 | 2033 | `empire-homepage-render.tsx` 6–7 sequential rounds before any HTML, no Suspense; `/api/subscription/status` up to 1.75 s |
| lesson | 1514 / 365 | 657 / 373 | client waits for Clerk; render blocked on `/chat` (1.1 s) in the `Promise.all` at `[lessonSlug]/page.tsx:197`; 3–4 serial queries in `api/lessons.py:537`; no hover warm-up |
| course | 621 / 329 | 1167 / 333 | Clerk-gated query (`[courseSlug]/page.tsx:74`); no prefetch of `courseDetailQuery`; cache stale after ~60 s → refetch blocks |
| puzzle | 828 / 522 (spinner) | 840 / 774 (spinner) | not on the client cache; `pages/api/puzzle.ts` uncached third-party fetch per visit; no "next puzzle" queue |
| database | 642 / 666 (spinner) | 1044 / 939 (spinner) | `/api/databases/shared` + `/deleted` ~670 ms each, no client cache; `/data/eco/*.json` 670 ms |
| analyze | 1045 / 284 | 668 / 298 | redirects to `/position` (an extra server hop) and then loads the engine |
| legion / shop / coins / cup / avatar | 320–590 | **440–1241** / 130–150 | CE gamification endpoints 420–930 ms (`getStudentLegion` = CE call + query; ranks/config uncached); first visit not warmed |
| puzzlerush / tug-of-war / wheel | 320–450 | 320–410 | `/api/puzzlerush/bests` 500–930 ms, `/api/subscription/status` 380–990 ms, uncached; also a constant ~300 ms on revisit — diagnose (lazy chunk or entrance animation) |
| leaderboard, tournaments, companion, for-schools, privacy, delete-account, dashboard/analysis, game, position | 150–290 on a revisit | same | no link in the nav → never prefetched, so every click is a fresh RSC trip (~130–200 ms); `privacy`/`for-schools` are dynamic although public and static |
| opponent | never settles in 15 s | same | something stays busy (spinner/progressbar) after load — diagnose first; may be a real stuck loader |
| profile (family section) | content 45 ms | same | `/api/chess-empire/link/members` 1.3–1.6 s: ~6 serial rounds (`link/members/route.ts`), fetched raw in `FamilySection.tsx:43` |

Not measured: tournament detail/register/results (perf user sees no tournaments to click), admin and super-admin
(perf user has no role), sign-in/sign-up/onboarding/welcome/upgrade/family-join (one-off flows). Task 0 adds them.

Tasks:
0. **Harness coverage.** Seed a test tournament visible to the perf user and give a second perf user the
   school-admin role, so tournament detail and `/admin/*` (students, tournaments, analytics) get measured too.
   Make `--all` the default for phase sign-off.
1. **Tournaments (CE).** Put the public part (tournaments, rosters, branches) behind `unstable_cache` (30–60 s, tagged,
   invalidated on register/cancel/admin edits). Run it in parallel with the viewer lookup; run `getVerifiedMembersForUser`
   and `getFamilyLinkedStudentIds` together; stream the viewer part in `<Suspense>`. Target ≤2 rounds.
2. **Dashboard hard load.** Stream: shell + player card first, ratings/achievements/standings in `<Suspense>`.
   Start `getStudentProfile` alongside the batch it now blocks. Cache season/standings per org.
   Make `/api/subscription/status` one round and serve it from the client cache.
3. **Learn first visits.** Hover/focus warm-up of `courseDetailQuery` (course cards) and `lessonQuery` (lesson rows);
   idle-prefetch the "continue" lesson. Render the lesson without waiting for `/chat`. Merge the two `user_progress`
   reads in `lessons.py`. Show stale cached data instantly while revalidating (no blocking refetch after staleTime).
4. **Puzzle.** Move to the client cache; keep a queue of 2–3 prefetched puzzles; on revisit show the last unsolved
   puzzle immediately. Explorer route: check its cache before the fresh `requireApiAccess`.
5. **Database.** Client-cache `/api/databases/*`; preload the ECO json once per session (or ship it in the chunk).
6. **Gamification pages (legion/shop/coins/cup/avatar/companion).** `unstable_cache` ranks, org config and
   legion-by-branch; cache membership per user in these routes; warm all of them from the dashboard after it settles.
7. **Games (puzzlerush/tug-of-war/wheel).** Cache `bests` and subscription status in the client cache; find the
   constant ~300 ms (lazy chunk → preload on hover; entrance animation → shorten or drop).
8. **Unlinked routes.** Idle-prefetch (RSC + data) every in-app destination reachable from the profile/games/menu
   pages; make `privacy`, `for-schools` and other public pages static. `analyze` → link straight to `/position`.
9. **Opponent.** Find what stays busy and fix it (or exclude it from the probe if it is a decorative animation).
10. **Family members API.** Collapse `link/members` to ~3 parallel rounds, cache CE names/branch token, add a
    `queries.ts` definition so profile renders it from cache. Same for `link/status` (run membership and pending check together).

Sign-off: `nav-perf.mjs --all --runs 3` on both hosts; every row meets the target above, or the report explains why
(e.g. a first visit that has to fetch personal data from Sydney — that remaining gap is Phase 5).

### Phase 5 — geography (decision required)
Root cause of the remaining latency. Options:
- A. Move Supabase to eu-central-1 (Frankfurt, ~closest to Almaty) + Vercel functions `fra1` + Flask to an EU box.
  Biggest win (0.6 s → ~20–40 ms per query) but a real migration: dump/restore, auth/storage, PowerSync,
  Chess Empire DB (Singapore) relationship, downtime window.
- B. Keep DB, co-locate compute next to it (Vercel `syd1`, Flask in Sydney). Server hops shrink, but users in KZ
  still pay ~250 ms+ to reach Sydney compute.
- C. Do nothing structural; rely on Phases 1–3 caching. Revisits instant, first visits still ~1 s.
Recommendation: ship 1–4, measure, then decide A with numbers in hand.

## Risks
- Stale data after mutations (progress, coins) → invalidate cache keys on every mutation path; tests for each.
- Access gating must stay correct when cached (short TTL + server-side enforcement on mutations unchanged).
- Always-on MUI adds CSS-in-JS cost to non-MUI pages — measure.
- staleTimes may show stale server data — keep values short.
