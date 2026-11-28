# Instant navigation — Phase 1 report (2026-11-28)

Branch `perf/instant-nav-p1` (from `main` f18a372c). Frontend only, no backend changes. Not pushed, not deployed.

## Per task

1. **PageTransition** — `src/components/PageTransition.tsx`. Removed `AnimatePresence mode="wait"` (200 ms exit +
   200 ms enter) and the per-pathname remount. Now an enter-only 120 ms opacity fade (0.4 → 1) via the Web
   Animations API on a stable wrapper div. The new page renders in the same frame. There is no fade on first paint,
   and it is skipped under `prefers-reduced-motion`. framer-motion is no longer loaded for page transitions.
2. **Stable shell** — `ClientShell.tsx`, `providers/MuiProvider.tsx`. `MuiProvider` is statically imported and
   always mounted around the shell, so the tree is the same on every route. Only the global `CssBaseline` is toggled,
   as a leaf (`cssBaseline={needsMui}`), and still only on the old `MUI_ROUTES`. Non-MUI pages get exactly the global
   styles they had before.
   *Visible change:* `/play`, `/coach` and other pages that use MUI outside `MUI_ROUTES` now get the Chesster MUI
   theme (rounded buttons, Chesster palette, dark theme in dark mode) instead of MUI's default theme. This is the
   "coverage" the task asked for, but those screens need a quick visual check.
3. **loading.tsx** — shared `components/skeletons/SectionSkeleton.tsx` (list / grid / board variants, same style and
   `INSTANT_LOADING` behaviour as `learn/loading.tsx`, plus dark backgrounds). New for: play, coach, games, editor,
   leaderboard, tournaments, learn/[courseSlug], learn/[courseSlug]/[lessonSlug], shop, coins, companion, cup,
   legion, avatar, review, opponent.
   Next 16 docs: a `loading.tsx` sits *inside* its sibling layout and cannot cover an awaiting layout. So the
   `requireAccess` guards (play, coach, games, editor, database) and the learn course-ceiling guard used to block
   navigation on a server round trip. They now run inside `components/access/SuspendedGuard.tsx`, which wraps the
   guard in its own `<Suspense>` with the section skeleton as fallback. Children render only after the guard passes,
   and a guard redirect still wins (as a streamed redirect instead of a 307 on hard loads).
   Skipped: `analyze` (it is only a redirect to /position). `family` has only the public `join/[token]` page.
4. **staleTimes** — `next.config.ts`: `experimental.staleTimes = { dynamic: 30, static: 180 }` (name and shape
   checked against `node_modules/next/dist/docs/.../staleTimes.md`). Note: `PrefetchLink` already uses
   `prefetch={true}`, which counts as `static`. The old default for that was 5 min, so 180 s *shortens* existing
   staleness. The existing `router.refresh()` calls after mutations (empire family/link flows) are unchanged.
   Residual risk: the server-rendered Chess Empire homepage can show progress up to 30 s old if it was visited less
   than 30 s before a lesson was completed. `router.refresh()` only clears the current route, so it can't fix this.
   Phase 2's client cache should take this over.
5. **Cache-busting** — removed `_v=${Date.now()}` from `/api/courses` in `learn/LearnClient.tsx`. Flask sends no
   validators (no heuristic browser caching) and the SW is network-first for `/api/*`, so the list is still
   refetched on every mount. No other `Date.now()` cache-busters on GET data fetches. `SparePieces` uses
   `&t=Date.now()` only on an image-error retry, and Lichess `until=` is semantic; both are kept. A test now
   guards `src/`.
6. **Shared bundle** — `lib/maia/maia.ts` no longer imports onnxruntime at all. `Tensor` was only used to wrap the
   worker's Float32Array outputs, so `processOutputsMaia3` now takes the arrays directly, which is simpler than a
   lazy import. Inference already runs in `public/maia-worker.js`, which loads ORT from `/ort/`. Also, ClientShell
   (idle prewarm) and DesktopSidebar/BottomNavigation (hover warm-up) statically imported the Stockfish/Maia
   singletons. That pulled the engine classes, chess.js and the 130 KB Maia move tables into every route. These now
   go through `lib/engine/warmup.ts` (dynamic `import()`). The `onnxruntime-web` dependency stays because it is the
   source of the vendored `public/ort/` files.
7. **Service worker** — `public/sw.js`: requests with an `RSC` header, `Next-Router-Prefetch`,
   `Next-Router-State-Tree` or an `_rsc` param now return before `respondWith`, so they go straight to the network
   and are not cached. Static asset caching is unchanged. `CACHE_VERSION` 17 → 18, so activation deletes old caches.
8. **Links** — profile (avatar, shop, legion, cup, settings, account settings), the mobile Navbar logo (href uses
   the existing `mounted` guard to avoid a hydration mismatch) and the lesson "← back to course" control now use
   `<Link>`. Kept as `router.push`: sign-out, the signed-out redirect, post-completion redirect, and the
   level-complete overlay (state reset). Dashboard has no `router.push` navigation, and the side and bottom nav
   already used `PrefetchLink`.
   Found, not fixed: the profile "account settings" target `/user-profile` has no route (it was a 404 before too).

## Tests
- New: `PageTransition.test.tsx` (rewritten, behavioural), `ClientShellStable.test.tsx` (sidebar state and mount
  count survive /learn → /puzzle → /learn; SubscriptionProvider mounts once; theme on /play and /coach;
  CssBaseline only on MUI routes; **fails on the old shell**), `root-layout-imports.test.ts` (walks the root
  layout's static import graph; no onnxruntime, engine singletons or lib/maia; **fails on main**),
  `SuspendedGuard.test.tsx`, `section-loading.test.ts`, `next-config-stale-times.test.ts`,
  `no-cache-busters.test.ts`, `profile-links.test.ts`, SW RSC-passthrough cases in `sw-cache-first.test.ts`.
- Updated: `ClientShell.test.tsx` (MUI block), `sw-version.test.ts`, `NavbarBranding.test.tsx` (logo is a link).
- Full `npx vitest run`: **550 files / 4966 tests passed, 0 failed.**
- Known pre-existing flake (not from this branch): `learn/[courseSlug]/[lessonSlug]/__tests__/page-hint.test.tsx`
  fails about 1 in 4 runs when run alongside other learn tests. It reproduces on `main`.
- `npx tsc --noEmit`: clean. `npx eslint` on all 48 touched files: 0 errors. There are 4 warnings, all on lines
  this branch didn't change (LearnClient/lesson exhaustive-deps, Navbar/DesktopSidebar set-state-in-effect).
- `next build` (in /var/tmp worktrees, not in place): succeeds on both before and after, with the same
  pre-existing "Dynamic server usage" log lines.

## Bundle (first-load JS, gzip)
Next 16 no longer prints first-load sizes. I measured them as `rootMainFiles` ∪ the route's `entryJSFiles` from
the client reference manifests (script: `/var/tmp/nav-p1-tools/measure.mjs`).

| route | before (main) | after | Δ |
|---|---|---|---|
| shared rootMainFiles | 184.1 KB | 184.1 KB | 0 |
| /dashboard | 519.1 KB | 395.3 KB | −123.8 KB |
| /learn | 506.0 KB | 382.2 KB | −123.8 KB |
| /puzzle | 704.2 KB | 567.6 KB | −136.6 KB |
| /play | 689.2 KB | 585.7 KB | −103.5 KB |
| /profile | 510.5 KB | 386.7 KB | −123.8 KB |

This is a net saving even though the MUI ThemeProvider/emotion is now on every route. The 515 KB-raw onnxruntime
chunk is no longer in `/dashboard`'s first load.

## Not done / follow-ups
- No browser QA on a real signed-in session (auth wall). Visually check /play and /coach under the Chesster MUI theme.
- Phase 0 timing harness wasn't run, so there are no click-to-content timings yet.
