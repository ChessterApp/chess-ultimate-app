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
  courseProgressQuery,
  coursesQuery,
  cupQuery,
  derivedProfileQuery,
  gamificationProfileQuery,
  inventoryQuery,
  leaderboardQuery,
  legionQuery,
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
  '/profile': () => [gamificationProfileQuery(), inventoryQuery(), achievementsQuery()],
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

export function sectionQueries(href: string, locale: string): QueryDef<unknown>[] {
  const path = href.split(/[?#]/)[0]
  return SECTION_QUERIES[path]?.(locale) ?? []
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
  if (defs.length === 0 || timers.has(href)) return
  timers.set(
    href,
    setTimeout(() => {
      timers.delete(href)
      for (const d of defs) {
        void prefetch(d.key, d.fetcher, { staleTime: WARM_STALE_TIME, persist: d.persist })
      }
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
