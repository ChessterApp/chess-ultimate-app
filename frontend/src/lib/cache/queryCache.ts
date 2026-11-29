/**
 * Small SWR-style module-level data cache (Instant navigation, Phase 2).
 *
 * Entries live in memory for the lifetime of the tab, keyed by
 * `<user>::<logical key>`, so one user's data is never readable under another
 * user's key. The whole cache is cleared when the signed-in user changes or
 * signs out (`setCacheUser`).
 *
 * - `fetchQuery` dedupes concurrent requests for the same key.
 * - Every request takes a sequence number; a response is dropped if a newer
 *   request, an `invalidate`, a `setData` or a user switch happened since it
 *   started, so an old response can never overwrite newer data.
 * - A failed request keeps the previous data and records the error.
 * - `invalidate(keyOrPrefix)` marks entries stale and refetches the ones a
 *   mounted component is watching.
 * - Opt-in sessionStorage persistence for small payloads (`persist: true`).
 *
 * React bindings live in `useCachedQuery.ts`.
 */

export type GetToken = () => Promise<string | null>
export type Fetcher<T> = (getToken: GetToken) => Promise<T>

export interface CacheEntry<T = unknown> {
  data: T | undefined
  error: unknown
  /** ms epoch of the last successful fetch / setData; 0 = stale (invalidated). */
  updatedAt: number
  isValidating: boolean
}

interface InternalEntry {
  snapshot: CacheEntry
  seq: number
  inflight: Promise<unknown> | undefined
  fetcher: Fetcher<unknown> | undefined
  staleTime: number
  persist: boolean
  listeners: Set<() => void>
}

export const DEFAULT_STALE_TIME = 15_000
const SEP = '::'
const STORAGE_PREFIX = 'chesster:qc:'
/** Bump when a persisted payload shape changes; older entries are ignored. */
export const PERSIST_VERSION = 1
const MAX_PERSIST_CHARS = 50_000

const store = new Map<string, InternalEntry>()
let currentUser: string | null = null
let generation = 0
let tokenGetter: GetToken = async () => null

const EMPTY: CacheEntry = Object.freeze({
  data: undefined,
  error: undefined,
  updatedAt: 0,
  isValidating: false,
}) as CacheEntry

export function emptyEntry<T>(): CacheEntry<T> {
  return EMPTY as CacheEntry<T>
}

export function fullKey(user: string, key: string): string {
  return `${user}${SEP}${key}`
}

function logicalKey(full: string): string {
  const i = full.indexOf(SEP)
  return i === -1 ? full : full.slice(i + SEP.length)
}

function matches(full: string, keyOrPrefix: string): boolean {
  const k = logicalKey(full)
  return k === keyOrPrefix || k.startsWith(keyOrPrefix.endsWith('/') ? keyOrPrefix : `${keyOrPrefix}/`)
}

// ---------------------------------------------------------------- storage

function storage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null
  } catch {
    return null
  }
}

function readPersisted(full: string): CacheEntry | null {
  const s = storage()
  if (!s) return null
  try {
    const raw = s.getItem(STORAGE_PREFIX + full)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { v: number; t: number; d: unknown }
    if (parsed.v !== PERSIST_VERSION) {
      s.removeItem(STORAGE_PREFIX + full)
      return null
    }
    return { data: parsed.d, error: undefined, updatedAt: parsed.t, isValidating: false }
  } catch {
    return null
  }
}

function writePersisted(full: string, data: unknown, t: number) {
  const s = storage()
  if (!s) return
  try {
    const raw = JSON.stringify({ v: PERSIST_VERSION, t, d: data })
    if (raw.length > MAX_PERSIST_CHARS) {
      s.removeItem(STORAGE_PREFIX + full)
      return
    }
    s.setItem(STORAGE_PREFIX + full, raw)
  } catch {
    // Quota / private mode — persistence is best-effort.
  }
}

function removePersisted(predicate: (full: string) => boolean) {
  const s = storage()
  if (!s) return
  try {
    const doomed: string[] = []
    for (let i = 0; i < s.length; i++) {
      const k = s.key(i)
      if (k?.startsWith(STORAGE_PREFIX) && predicate(k.slice(STORAGE_PREFIX.length))) doomed.push(k)
    }
    doomed.forEach((k) => s.removeItem(k))
  } catch {
    // ignore
  }
}

// ---------------------------------------------------------------- entries

function getInternal(full: string, persist = false): InternalEntry {
  let e = store.get(full)
  if (!e) {
    const hydrated = persist ? readPersisted(full) : null
    e = {
      snapshot: hydrated ?? EMPTY,
      seq: 0,
      inflight: undefined,
      fetcher: undefined,
      staleTime: DEFAULT_STALE_TIME,
      persist,
      listeners: new Set(),
    }
    store.set(full, e)
  } else if (persist && !e.persist) {
    e.persist = true
  }
  return e
}

function update(e: InternalEntry, patch: Partial<CacheEntry>) {
  e.snapshot = { ...e.snapshot, ...patch }
  e.listeners.forEach((l) => l())
}

/** Current snapshot for a full key (stable reference until it changes). */
export function readEntry<T>(full: string, persist = false): CacheEntry<T> {
  if (!store.has(full) && !persist) return EMPTY as CacheEntry<T>
  return getInternal(full, persist).snapshot as CacheEntry<T>
}

export function subscribe(full: string, listener: () => void, persist = false): () => void {
  const e = getInternal(full, persist)
  e.listeners.add(listener)
  ensureFocusListener()
  return () => {
    e.listeners.delete(listener)
  }
}

/** Remember the latest fetcher so invalidate()/focus can refetch the key. */
export function registerFetcher<T>(
  full: string,
  fetcher: Fetcher<T>,
  staleTime = DEFAULT_STALE_TIME,
  persist = false,
) {
  const e = getInternal(full, persist)
  e.fetcher = fetcher as Fetcher<unknown>
  e.staleTime = staleTime
}

export function isFresh(full: string, staleTime: number): boolean {
  const e = store.get(full)
  if (!e || e.snapshot.data === undefined || e.snapshot.updatedAt === 0) return false
  return Date.now() - e.snapshot.updatedAt < staleTime
}

/**
 * Fetch (or join the in-flight fetch of) a full key. Resolves with the
 * fetched data; rejects when the request failed (the cache keeps the old
 * data either way).
 */
export function fetchQuery<T>(
  full: string,
  fetcher: Fetcher<T>,
  opts: { getToken?: GetToken; persist?: boolean; force?: boolean } = {},
): Promise<T> {
  const e = getInternal(full, opts.persist)
  e.fetcher = fetcher as Fetcher<unknown>
  if (e.inflight && !opts.force) return e.inflight as Promise<T>

  const seq = ++e.seq
  const gen = generation
  const isCurrent = () => gen === generation && store.get(full) === e && e.seq === seq

  let started: Promise<T>
  try {
    started = Promise.resolve(fetcher(opts.getToken ?? tokenGetter))
  } catch (error) {
    started = Promise.reject(error)
  }
  const p = started.then(
      (data) => {
        if (!isCurrent()) return data
        const t = Date.now()
        e.inflight = undefined
        update(e, { data, error: undefined, updatedAt: t, isValidating: false })
        if (e.persist) writePersisted(full, data, t)
        return data
      },
      (error) => {
        if (isCurrent()) {
          e.inflight = undefined
          // Keep the last good data; only record the error.
          update(e, { error, isValidating: false })
        }
        throw error
      },
    )
  e.inflight = p
  if (!e.snapshot.isValidating) update(e, { isValidating: true })
  return p
}

// ---------------------------------------------------------------- public API

/** Called by the auth boundary / hooks. Clears everything on user change or sign-out. */
export function setCacheUser(user: string | null) {
  if (user === currentUser) return
  const previous = currentUser
  currentUser = user
  if (previous !== null || user === null) clearCache()
}

export function getCacheUser(): string | null {
  return currentUser
}

/** Token getter used by `prefetch` outside React (set by the auth boundary). */
export function setTokenGetter(getter: GetToken) {
  tokenGetter = getter
}

export function clearCache() {
  generation++
  for (const [full, e] of [...store]) {
    e.seq++
    e.inflight = undefined
    // Watched entries stay (their subscriptions point at them), emptied.
    if (e.listeners.size === 0) store.delete(full)
    if (e.snapshot !== EMPTY) {
      e.snapshot = EMPTY
      e.listeners.forEach((l) => l())
    }
  }
  removePersisted(() => true)
}

/**
 * Warm a logical key for the current user. No-op when signed out, already
 * in flight, or fresh within `staleTime`.
 */
export function prefetch<T>(
  key: string,
  fetcher: Fetcher<T>,
  opts: { staleTime?: number; persist?: boolean } = {},
): Promise<T | undefined> {
  if (!currentUser) return Promise.resolve(undefined)
  const full = fullKey(currentUser, key)
  if (isFresh(full, opts.staleTime ?? DEFAULT_STALE_TIME)) {
    return Promise.resolve(store.get(full)!.snapshot.data as T)
  }
  return fetchQuery(full, fetcher, { persist: opts.persist }).catch(() => undefined)
}

/**
 * Mark every entry whose logical key equals `keyOrPrefix` or starts with
 * `keyOrPrefix/` stale. In-flight responses for them are dropped (they may
 * predate the mutation) and watched keys refetch right away; the returned
 * promise settles when those refetches do.
 */
export function invalidate(keyOrPrefix: string): Promise<void> {
  const refetches: Promise<unknown>[] = []
  for (const [full, e] of store) {
    if (!matches(full, keyOrPrefix)) continue
    e.seq++
    e.inflight = undefined
    update(e, { updatedAt: 0, isValidating: false })
    if (e.listeners.size > 0 && e.fetcher) {
      refetches.push(fetchQuery(full, e.fetcher).catch(() => {}))
    }
  }
  removePersisted((full) => matches(full, keyOrPrefix))
  return Promise.all(refetches).then(() => {})
}

/**
 * Optimistically write data for a logical key of the current user. Drops
 * in-flight responses so an older server answer can't overwrite it.
 */
export function setData<T>(key: string, updater: T | ((prev: T | undefined) => T | undefined)) {
  if (!currentUser) return
  const full = fullKey(currentUser, key)
  const e = getInternal(full)
  const next =
    typeof updater === 'function'
      ? (updater as (prev: T | undefined) => T | undefined)(e.snapshot.data as T | undefined)
      : updater
  e.seq++
  e.inflight = undefined
  const t = Date.now()
  update(e, { data: next, error: undefined, updatedAt: t, isValidating: false })
  if (e.persist && next !== undefined) writePersisted(full, next, t)
}

/** Read current-user data for a logical key without subscribing. */
export function getData<T>(key: string): T | undefined {
  if (!currentUser) return undefined
  return store.get(fullKey(currentUser, key))?.snapshot.data as T | undefined
}

// ---------------------------------------------------------------- focus

let focusInstalled = false
let lastFocusRun = 0

function revalidateWatched() {
  for (const [full, e] of store) {
    if (e.listeners.size === 0 || !e.fetcher) continue
    if (isFresh(full, e.staleTime)) continue
    fetchQuery(full, e.fetcher).catch(() => {})
  }
}

function onFocus() {
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
  const now = Date.now()
  if (now - lastFocusRun < 2_000) return
  lastFocusRun = now
  revalidateWatched()
}

function ensureFocusListener() {
  if (focusInstalled || typeof window === 'undefined') return
  focusInstalled = true
  window.addEventListener('focus', onFocus)
  document.addEventListener('visibilitychange', onFocus)
}

/** Test helper: reset all module state. */
export function __resetQueryCacheForTests() {
  clearCache()
  currentUser = null
  tokenGetter = async () => null
  lastFocusRun = 0
}
