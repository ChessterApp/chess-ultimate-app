/**
 * Shared query definitions (cache key + fetcher) for the client data cache.
 * Pages read them through `useQueryDef`, nav warm-up `prefetch`es the same
 * definitions, and mutations invalidate by key prefix (see invalidation.ts).
 *
 * Key namespaces: `learn/…`, `gamification/…`, `subscription/…`,
 * `leaderboard/…`, `tournaments/…`. Keys never contain the user id — the cache
 * prepends it (queryCache.ts).
 *
 * API calls and response shapes are unchanged from the pre-cache fetches.
 */
import { apiFetch } from '@/lib/api'
import type { Fetcher, GetToken } from './queryCache'

export interface QueryDef<T> {
  key: string
  fetcher: Fetcher<T>
  persist?: boolean
  staleTime?: number
}

export class HttpError extends Error {
  status: number
  constructor(status: number) {
    super(`Request failed: ${status}`)
    this.name = 'HttpError'
    this.status = status
  }
}

/** A gamification view: 403 = the user has no linked Chess Empire student. */
export type Linked<T> = { linked: true; data: T } | { linked: false }

const API = () => process.env.NEXT_PUBLIC_API_URL
const BACKEND = () => process.env.NEXT_PUBLIC_BACKEND_URL || ''

/** Flask backend GET with the Clerk bearer token. */
export async function backendGet<T>(path: string, getToken: GetToken): Promise<T> {
  const token = await getToken()
  return apiFetch<T>(`${API()}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  })
}

/** Same-origin GET (Next route handler, Clerk cookie auth). */
export async function sameOriginGet<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init)
  if (!res.ok) throw new HttpError(res.status)
  return (await res.json()) as T
}

async function linkedGet<T>(path: string): Promise<Linked<T>> {
  const res = await fetch(path)
  if (res.status === 403) return { linked: false }
  if (!res.ok) throw new HttpError(res.status)
  return { linked: true, data: (await res.json()) as T }
}

// ------------------------------------------------------------------ learn

export const coursesQuery = <T>(locale: string): QueryDef<T[]> => ({
  key: `learn/courses/${locale}`,
  fetcher: (gt) => backendGet<T[]>(`/api/courses?locale=${locale}`, gt),
  persist: true,
  staleTime: 5 * 60_000,
})

export const courseProgressQuery = <T>(): QueryDef<T> => ({
  key: 'learn/progress',
  fetcher: (gt) => backendGet<T>('/api/courses/progress', gt),
})

export const courseDetailQuery = <T>(courseSlug: string, locale: string): QueryDef<T> => ({
  key: `learn/course/${courseSlug}/${locale}`,
  fetcher: async (gt) => {
    const token = await gt()
    if (!token) throw new Error('No auth token')
    return apiFetch<T>(`${API()}/api/learn/${courseSlug}?locale=${locale}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
  },
  // Survives a reload in this tab (large courses exceed the persist cap and
  // simply stay in memory); progress mutations invalidate it.
  persist: true,
})

export const lessonQuery = <T>(courseSlug: string, lessonSlug: string, locale: string): QueryDef<T> => ({
  key: `learn/lesson/${courseSlug}/${lessonSlug}/${locale}`,
  fetcher: (gt) => backendGet<T>(`/api/learn/${courseSlug}/${lessonSlug}?locale=${locale}`, gt),
})

/** Backend-derived XP / completion history (dashboard streaks). */
export const derivedProfileQuery = <T>(): QueryDef<T> => ({
  key: 'gamification/derived-profile',
  fetcher: (gt) => backendGet<T>('/api/gamification/derived-profile', gt),
})

// ----------------------------------------------------------- gamification

export const gamificationProfileQuery = <T>(): QueryDef<T> => ({
  key: 'gamification/profile',
  fetcher: () => sameOriginGet<T>('/api/gamification/profile'),
  persist: true,
})

export const achievementsQuery = <T>(): QueryDef<T> => ({
  key: 'gamification/achievements',
  fetcher: () => sameOriginGet<T>('/api/gamification/achievements'),
})

export const inventoryQuery = <T>(): QueryDef<Linked<T>> => ({
  key: 'gamification/inventory',
  fetcher: () => linkedGet<T>('/api/gamification/inventory'),
})

export const shopItemsQuery = <T>(): QueryDef<Linked<T>> => ({
  key: 'gamification/items',
  fetcher: () => linkedGet<T>('/api/gamification/items'),
})

export const coinsQuery = <T>(): QueryDef<Linked<T>> => ({
  key: 'gamification/coins',
  fetcher: () => linkedGet<T>('/api/gamification/coins'),
})

export const legionQuery = <T>(): QueryDef<Linked<T>> => ({
  key: 'gamification/legion',
  fetcher: () => linkedGet<T>('/api/gamification/legion'),
})

export const cupQuery = <T>(): QueryDef<Linked<T>> => ({
  key: 'gamification/cup',
  fetcher: () => linkedGet<T>('/api/gamification/cup'),
})

export const seasonsQuery = <T>(): QueryDef<T> => ({
  key: 'gamification/seasons',
  fetcher: () => sameOriginGet<T>('/api/gamification/seasons'),
})

/** 404 = companion switched off server-side → `{ gone: true }`. */
export const companionQuery = <T>(): QueryDef<Linked<T> | { gone: true }> => ({
  key: 'gamification/companion',
  fetcher: async () => {
    const res = await fetch('/api/gamification/companion')
    if (res.status === 404) return { gone: true }
    if (res.status === 403) return { linked: false }
    if (!res.ok) throw new HttpError(res.status)
    return { linked: true, data: (await res.json()) as T }
  },
})

// ------------------------------------------------------------------ family

/**
 * The caller's verified Chess Empire family links (+ branch invite token).
 * A failed lookup throws (the card stays hidden / keeps the last list).
 */
export const familyMembersQuery = <T>(): QueryDef<T> => ({
  key: 'family/members',
  fetcher: () => sameOriginGet<T>('/api/chess-empire/link/members'),
  staleTime: 30_000,
})

// ------------------------------------------------------------ puzzle rush

/** The player's Puzzle Rush bests; refetched once a finished run is recorded. */
export const puzzleRushBestsQuery = <T>(load: () => Promise<T>): QueryDef<T> => ({
  key: 'puzzlerush/bests',
  fetcher: load,
  persist: true,
  staleTime: 60_000,
})

// ------------------------------------------------------------ subscription

/**
 * Display-only subscription status (paywall copy, upgrade prompts). Access is
 * enforced server-side on every gated request; never gate a mutation on this.
 */
export const subscriptionStatusQuery = <T>(): QueryDef<T> => ({
  key: 'subscription/status',
  // A failed lookup (401 / 5xx, or an `error` body) throws so it never
  // replaces a good answer in the cache; useSubscription retries it.
  fetcher: async () => {
    const res = await fetch('/api/subscription/status')
    if (!res.ok) throw new HttpError(res.status)
    const body = (await res.json()) as T & { error?: string }
    if (body.error) throw new Error(body.error)
    return body
  },
  // Shown instantly on every page (and after a reload in this tab), refreshed
  // in the background after a minute; checkout return invalidates it.
  persist: true,
  staleTime: 60_000,
})

// ------------------------------------------------- leaderboard/tournaments
// Public, unauthenticated backend reads (still keyed per user like everything else).

export const leaderboardQuery = <T>(league: string, includeProvisional: boolean): QueryDef<T[]> => {
  const params = new URLSearchParams()
  if (league) params.set('league', league)
  if (includeProvisional) params.set('include_provisional', 'true')
  params.set('limit', '50')
  return {
    key: `leaderboard/${league || 'all'}/${includeProvisional ? 'provisional' : 'rated'}`,
    fetcher: async () =>
      (await sameOriginGet<{ leaderboard?: T[] }>(`${BACKEND()}/api/ratings/leaderboard?${params}`))
        .leaderboard || [],
    staleTime: 60_000,
  }
}

/** `month` is 1-based, as the API expects. */
export const tournamentsCalendarQuery = <T>(year: number, month: number): QueryDef<T[]> => ({
  key: `tournaments/calendar/${year}/${month}`,
  fetcher: async () =>
    (await sameOriginGet<{ tournaments?: T[] }>(
      `${BACKEND()}/api/tournaments/calendar?year=${year}&month=${month}`,
    )).tournaments || [],
  staleTime: 60_000,
})

export const tournamentsListQuery = <T>(status: string): QueryDef<T[]> => ({
  key: `tournaments/list/${status || 'all'}`,
  fetcher: async () =>
    (await sameOriginGet<{ tournaments?: T[] }>(
      `${BACKEND()}/api/tournaments?${status ? `status=${status}` : ''}`,
    )).tournaments || [],
  staleTime: 60_000,
})
