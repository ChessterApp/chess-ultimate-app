'use client'

import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react'
import { useAuth } from '@clerk/nextjs'
import {
  DEFAULT_STALE_TIME,
  emptyEntry,
  fetchQuery,
  fullKey,
  isFresh,
  readEntry,
  registerFetcher,
  setCacheUser,
  setData,
  subscribe,
  type CacheEntry,
  type Fetcher,
} from './queryCache'
import type { QueryDef } from './queries'

export interface CachedQueryOptions {
  /** ms a fetched value counts as fresh (no mount/focus refetch). */
  staleTime?: number
  /** Persist to sessionStorage (small payloads only). */
  persist?: boolean
  /** When false the query neither reads nor fetches. Default true. */
  enabled?: boolean
  /** Public data: also cached for signed-out visitors (under the `anon` user). */
  public?: boolean
}

export interface CachedQueryResult<T> {
  data: T | undefined
  error: unknown
  /** No data yet and a request is (or is about to be) running → show a skeleton. */
  isLoading: boolean
  /** A request is running (with or without data on screen). */
  isValidating: boolean
  /** ms epoch of the data's last successful fetch; 0 = none yet, or invalidated. */
  updatedAt: number
  refetch: () => Promise<T | undefined>
  mutate: (updater: T | ((prev: T | undefined) => T | undefined)) => void
}

/**
 * The cache-key user segment. Clerk always has a userId when signed in; the
 * fallback only matters for test doubles that omit it.
 */
export function useCacheUser(): string | null | undefined {
  const { isLoaded, isSignedIn, userId } = useAuth()
  if (!isLoaded) return undefined
  if (!isSignedIn) return null
  return userId ?? 'signed-in'
}

/**
 * Returns the last-seen data for `key` synchronously, then revalidates in the
 * background when it is older than `staleTime` (on mount, key change and
 * window focus). Pass `key = null` to skip (e.g. signed out).
 *
 * `key` is a logical key (no user id); the user id is prepended internally,
 * and the cache is cleared on sign-out / user switch.
 */
export function useCachedQuery<T>(
  key: string | null,
  fetcher: Fetcher<T>,
  options: CachedQueryOptions = {},
): CachedQueryResult<T> {
  const { staleTime = DEFAULT_STALE_TIME, persist = false, enabled = true } = options
  const { getToken } = useAuth()
  const user = useCacheUser()
  const keyUser = user === null && options.public ? 'anon' : user

  const full = enabled && key && keyUser ? fullKey(keyUser, key) : null

  const fetcherRef = useRef(fetcher)
  const getTokenRef = useRef(getToken)
  useEffect(() => {
    fetcherRef.current = fetcher
    getTokenRef.current = getToken
  })
  const stableFetcher = useCallback<Fetcher<T>>(
    () => fetcherRef.current(() => getTokenRef.current()),
    [],
  )

  const entry = useSyncExternalStore(
    useCallback((cb) => (full ? subscribe(full, cb, persist) : () => {}), [full, persist]),
    () => (full ? readEntry<T>(full, persist) : emptyEntry<T>()),
    () => emptyEntry<T>(),
  ) as CacheEntry<T>

  // Children's effects run before the app-shell CacheAuthSync's: make sure
  // the cache belongs to this user before anything is fetched into it.
  useEffect(() => {
    if (user !== undefined) setCacheUser(user)
  }, [user])

  useEffect(() => {
    if (!full) return
    registerFetcher(full, stableFetcher, staleTime, persist)
    if (!isFresh(full, staleTime)) {
      fetchQuery(full, stableFetcher, { persist }).catch(() => {})
    }
  }, [full, stableFetcher, staleTime, persist])

  const refetch = useCallback(async () => {
    if (!full) return undefined
    try {
      return await fetchQuery(full, stableFetcher, { persist, force: true })
    } catch {
      return undefined
    }
  }, [full, stableFetcher, persist])

  const mutate = useCallback(
    (updater: T | ((prev: T | undefined) => T | undefined)) => {
      if (key) setData<T>(key, updater)
    },
    [key],
  )

  return {
    data: entry.data,
    error: entry.error,
    // Also loading while Clerk resolves the user (keyUser undefined).
    isLoading:
      enabled && !!key && keyUser !== null && entry.data === undefined && entry.error === undefined,
    isValidating: entry.isValidating,
    updatedAt: entry.updatedAt,
    refetch,
    mutate,
  }
}

/** `useCachedQuery` for a shared `QueryDef` (see queries.ts). */
export function useQueryDef<T>(
  def: QueryDef<T> | null,
  options: Omit<CachedQueryOptions, 'persist'> = {},
): CachedQueryResult<T> {
  return useCachedQuery<T>(def?.key ?? null, def?.fetcher ?? noFetch, {
    persist: def?.persist,
    staleTime: def?.staleTime,
    ...options,
  })
}

const noFetch = async () => undefined as never
