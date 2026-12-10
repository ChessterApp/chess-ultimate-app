/**
 * Hover/focus data warm-up for nav links (PrefetchLink). Maps a section href
 * to the queries its page reads first and prefetches them into the client
 * cache, so the click renders data instead of a skeleton.
 *
 * - Debounced: a quick pass over the nav doesn't fire requests.
 * - Once per key while fresh (queryCache.prefetch skips fresh/in-flight keys).
 * - Skipped on Save-Data and 2G connections.
 */
import { COMPANION_ENABLED } from '@/lib/feature-flags'
import { getCacheUser, prefetch } from './queryCache'
import {
  achievementsQuery,
  coinsQuery,
  companionQuery,
  courseDetailQuery,
  courseProgressQuery,
  coursesQuery,
  cupQuery,
  derivedProfileQuery,
  familyMembersQuery,
  gamificationProfileQuery,
  inventoryQuery,
  leaderboardQuery,
  legionQuery,
  lessonQuery,
  seasonsQuery,
  shopItemsQuery,
  tournamentsCalendarQuery,
  tournamentsListQuery,
  type QueryDef,
} from './queries'

export const WARMUP_DELAY_MS = 120
const WARM_STALE_TIME = 30_000

type Defs = (locale: string) => QueryDef<unknown>[]

const SECTION_QUERIES: Record<string, Defs> = {
  '/dashboard': (l) => [coursesQuery(l), courseProgressQuery(), derivedProfileQuery(), gamificationProfileQuery()],
  '/learn': (l) => [coursesQuery(l), courseProgressQuery()],
  '/profile': () => [gamificationProfileQuery(), inventoryQuery(), achievementsQuery(), familyMembersQuery()],
  '/shop': () => [shopItemsQuery()],
  '/coins': () => [coinsQuery()],
  '/avatar': () => [inventoryQuery()],
  '/cup': () => [cupQuery(), seasonsQuery()],
  '/legion': () => [legionQuery()],
  '/leaderboard': () => [leaderboardQuery('', false)],
  '/tournaments': () => {
    const now = new Date()
    // TournamentsCalendar's first view: the list on phones, this month's calendar otherwise.
    return typeof window !== 'undefined' && window.innerWidth < 768
      ? [tournamentsListQuery('')]
      : [tournamentsCalendarQuery(now.getFullYear(), now.getMonth() + 1)]
  },
  ...(COMPANION_ENABLED ? { '/companion': () => [companionQuery()] } : {}),
}

/** Dynamic routes: course overview and lesson pages. */
const DYNAMIC_QUERIES: [RegExp, (m: RegExpMatchArray, locale: string) => QueryDef<unknown>[]][] = [
  [/^\/learn\/([^/]+)$/, (m, l) => [courseDetailQuery(decodeURIComponent(m[1]), l)]],
  [
    /^\/learn\/([^/]+)\/([^/]+)$/,
    (m, l) => [lessonQuery(decodeURIComponent(m[1]), decodeURIComponent(m[2]), l)],
  ],
]

const pathOf = (href: string) => href.split(/[?#]/)[0]

/**
 * Static data a section downloads on first use (not user data): started on
 * the same warm-up so the click finds it in flight or done. Loaded lazily so
 * the nav doesn't pull these modules into its own chunk.
 */
const SECTION_ASSETS: Record<string, () => void> = {
  // ~5 MB of opening names, fetched once per session.
  '/database': () => void import('@/lib/openingdatabase/ecoDatabase').then((m) => m.preloadEcoDatabases()),
}

function warmAssets(href: string) {
  SECTION_ASSETS[pathOf(href)]?.()
}

export function sectionQueries(href: string, locale: string): QueryDef<unknown>[] {
  const path = pathOf(href)
  const fixed = SECTION_QUERIES[path]
  if (fixed) return fixed(locale)
  for (const [re, defs] of DYNAMIC_QUERIES) {
    const m = path.match(re)
    if (m) return defs(m, locale)
  }
  return []
}

/** Save-Data or a 2G-class connection: don't spend the user's data on guesses. */
export function isConstrainedConnection(): boolean {
  if (typeof navigator === 'undefined') return false
  const c = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection
  if (!c) return false
  return !!c.saveData || c.effectiveType === 'slow-2g' || c.effectiveType === '2g'
}

function currentLocale(): string {
  return (typeof document !== 'undefined' && document.documentElement.lang) || 'en'
}

const timers = new Map<string, ReturnType<typeof setTimeout>>()

/** Schedule the data warm-up for `href` (no-op for unmapped hrefs / signed out). */
export function warmSection(href: string) {
  if (!getCacheUser() || isConstrainedConnection()) return
  const defs = sectionQueries(href, currentLocale())
  if ((defs.length === 0 && !SECTION_ASSETS[pathOf(href)]) || timers.has(href)) return
  timers.set(
    href,
    setTimeout(() => {
      timers.delete(href)
      for (const d of defs) {
        void prefetch(d.key, d.fetcher, { staleTime: WARM_STALE_TIME, persist: d.persist })
      }
      warmAssets(href)
    }, WARMUP_DELAY_MS),
  )
}

/** Cancel a pending warm-up (pointer left before the debounce fired). */
export function cancelWarmSection(href: string) {
  const t = timers.get(href)
  if (t) {
    clearTimeout(t)
    timers.delete(href)
  }
}

/**
 * Pointer/focus/touch handlers that warm `href`'s data (spread onto a plain
 * <Link> that should not get PrefetchLink's full RSC prefetch, e.g. one of
 * many lesson nodes).
 */
export function warmHandlers(href: string) {
  return {
    onMouseEnter: () => warmSection(href),
    onMouseLeave: () => cancelWarmSection(href),
    onFocus: () => warmSection(href),
    onTouchStart: () => warmSection(href),
  }
}

type IdleWindow = Window & {
  requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number
  cancelIdleCallback?: (id: number) => void
}

/**
 * Warm the data of the page the user is most likely to open next once the
 * browser is idle (the "continue" course / lesson). Returns a cancel function.
 */
export function warmWhenIdle(href: string): () => void {
  if (typeof window === 'undefined' || !getCacheUser() || isConstrainedConnection()) return () => {}
  const w = window as IdleWindow
  const run = () => {
    for (const d of sectionQueries(href, currentLocale())) {
      void prefetch(d.key, d.fetcher, { staleTime: WARM_STALE_TIME, persist: d.persist })
    }
  }
  if (w.requestIdleCallback) {
    const id = w.requestIdleCallback(run, { timeout: 2_000 })
    return () => w.cancelIdleCallback?.(id)
  }
  const t = setTimeout(run, 300)
  return () => clearTimeout(t)
}

/** Linked-student gamification pages reachable from the CE home (companion only while its flag is on). */
export const GAMIFICATION_SECTIONS: readonly string[] = ['/legion', '/cup', '/shop', '/coins', '/avatar', ...(COMPANION_ENABLED ? ['/companion'] : [])]

/**
 * Warm several sections' data once the browser is idle (e.g. from a home page
 * after it has settled). Unmapped hrefs are skipped.
 */
export function warmSectionsWhenIdle(hrefs: readonly string[]): () => void {
  const cancels = hrefs.map((h) => warmWhenIdle(h))
  return () => cancels.forEach((c) => c())
}
