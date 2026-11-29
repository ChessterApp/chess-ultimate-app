/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  __resetQueryCacheForTests,
  clearCache,
  fetchQuery,
  fullKey,
  getData,
  invalidate,
  isFresh,
  prefetch,
  readEntry,
  registerFetcher,
  setCacheUser,
  setData,
  setTokenGetter,
  subscribe,
  PERSIST_VERSION,
} from '../queryCache'

function deferred<T>() {
  let resolve!: (v: T) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

const flush = () => new Promise((r) => setTimeout(r, 0))

beforeEach(() => {
  __resetQueryCacheForTests()
  sessionStorage.clear()
  setCacheUser('u1')
})

describe('queryCache', () => {
  it('dedupes concurrent requests for the same key', async () => {
    const fetcher = vi.fn().mockResolvedValue([1, 2])
    const k = fullKey('u1', 'courses/ru')
    const [a, b] = await Promise.all([fetchQuery(k, fetcher), fetchQuery(k, fetcher)])
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(a).toEqual([1, 2])
    expect(b).toEqual([1, 2])
    expect(readEntry(k).data).toEqual([1, 2])
  })

  it('drops an out-of-order (older) response', async () => {
    const k = fullKey('u1', 'progress')
    const first = deferred<string>()
    const second = deferred<string>()
    fetchQuery(k, () => first.promise).catch(() => {})
    fetchQuery(k, () => second.promise, { force: true }).catch(() => {})
    second.resolve('new')
    await flush()
    first.resolve('old')
    await flush()
    expect(readEntry(k).data).toBe('new')
  })

  it('keeps old data when a refetch fails, and records the error', async () => {
    const k = fullKey('u1', 'profile')
    await fetchQuery(k, async () => ({ xp: 10 }))
    await expect(
      fetchQuery(k, async () => {
        throw new Error('boom')
      }),
    ).rejects.toThrow('boom')
    const e = readEntry<{ xp: number }>(k)
    expect(e.data).toEqual({ xp: 10 })
    expect((e.error as Error).message).toBe('boom')
    expect(e.isValidating).toBe(false)
  })

  it('invalidate marks matching keys stale, drops in-flight responses and refetches watched keys', async () => {
    const watched = fullKey('u1', 'progress/course-1')
    const other = fullKey('u1', 'profile')
    await fetchQuery(watched, async () => 'v1')
    await fetchQuery(other, async () => 'p1')

    const pre = deferred<string>()
    fetchQuery(watched, () => pre.promise, { force: true }).catch(() => {})

    const refetcher = vi.fn().mockResolvedValue('v2')
    registerFetcher(watched, refetcher)
    const unsub = subscribe(watched, () => {})

    invalidate('progress')
    expect(readEntry(watched).updatedAt).toBe(0)
    expect(readEntry(other).updatedAt).not.toBe(0)

    pre.resolve('pre-mutation')
    await flush()
    expect(refetcher).toHaveBeenCalledTimes(1)
    expect(readEntry(watched).data).toBe('v2')
    unsub()
  })

  it('invalidate prefix matches only whole segments', async () => {
    const a = fullKey('u1', 'coins')
    const b = fullKey('u1', 'coins/packages')
    const c = fullKey('u1', 'coinsx')
    for (const k of [a, b, c]) await fetchQuery(k, async () => 1)
    invalidate('coins')
    expect(isFresh(a, 60_000)).toBe(false)
    expect(isFresh(b, 60_000)).toBe(false)
    expect(isFresh(c, 60_000)).toBe(true)
  })

  it('setData writes optimistically and beats an older in-flight response', async () => {
    const k = fullKey('u1', 'coins')
    const slow = deferred<number>()
    fetchQuery(k, () => slow.promise).catch(() => {})
    setData<number>('coins', (prev) => (prev ?? 0) + 5)
    slow.resolve(1)
    await flush()
    expect(getData('coins')).toBe(5)
  })

  it('a user switch clears the cache and drops responses for the old user', async () => {
    const k = fullKey('u1', 'profile')
    await fetchQuery(k, async () => 'u1 data')
    const slow = deferred<string>()
    const k2 = fullKey('u1', 'inventory')
    fetchQuery(k2, () => slow.promise).catch(() => {})

    setCacheUser('u2')
    expect(readEntry(k).data).toBeUndefined()
    expect(getData('profile')).toBeUndefined()
    slow.resolve('late u1 data')
    await flush()
    expect(readEntry(k2).data).toBeUndefined()
  })

  it('sign-out clears the cache and persisted entries', async () => {
    const k = fullKey('u1', 'courses/ru')
    await fetchQuery(k, async () => ['c'], { persist: true })
    expect(sessionStorage.length).toBe(1)
    setCacheUser(null)
    expect(readEntry(k).data).toBeUndefined()
    expect(sessionStorage.length).toBe(0)
  })

  it('notifies subscribers when cleared', async () => {
    const k = fullKey('u1', 'profile')
    await fetchQuery(k, async () => 1)
    const l = vi.fn()
    subscribe(k, l)
    clearCache()
    expect(l).toHaveBeenCalled()
  })

  it('persists small payloads with a version stamp and hydrates them', async () => {
    const k = fullKey('u1', 'courses/ru')
    await fetchQuery(k, async () => [{ id: 'c1' }], { persist: true })
    const raw = JSON.parse(sessionStorage.getItem(`chesster:qc:${k}`)!)
    expect(raw.v).toBe(PERSIST_VERSION)

    // New tab state (memory cache empty, storage kept).
    __resetQueryCacheForTests()
    sessionStorage.setItem(`chesster:qc:${k}`, JSON.stringify(raw))
    expect(readEntry(k, true).data).toEqual([{ id: 'c1' }])
  })

  it('ignores persisted entries from another version and skips large payloads', async () => {
    const k = fullKey('u1', 'courses/ru')
    sessionStorage.setItem(`chesster:qc:${k}`, JSON.stringify({ v: PERSIST_VERSION + 1, t: 1, d: 'old' }))
    expect(readEntry(k, true).data).toBeUndefined()

    const big = fullKey('u1', 'big')
    await fetchQuery(big, async () => 'x'.repeat(60_000), { persist: true })
    expect(sessionStorage.getItem(`chesster:qc:${big}`)).toBeNull()
  })

  it('invalidate removes persisted copies', async () => {
    const k = fullKey('u1', 'profile')
    await fetchQuery(k, async () => 1, { persist: true })
    invalidate('profile')
    expect(sessionStorage.getItem(`chesster:qc:${k}`)).toBeNull()
  })

  it('prefetch uses the registered token getter, and skips fresh keys and signed-out users', async () => {
    setTokenGetter(async () => 'tok')
    const fetcher = vi.fn(async (getToken: () => Promise<string | null>) => `data:${await getToken()}`)
    await prefetch('courses/ru', fetcher)
    await prefetch('courses/ru', fetcher)
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(getData('courses/ru')).toBe('data:tok')

    setCacheUser(null)
    await prefetch('courses/ru', fetcher)
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('refetches on window focus only for watched stale keys', async () => {
    const k = fullKey('u1', 'profile')
    const fetcher = vi.fn().mockResolvedValue(1)
    await fetchQuery(k, fetcher)
    registerFetcher(k, fetcher, 0)
    const unsub = subscribe(k, () => {})
    await new Promise((r) => setTimeout(r, 2))
    window.dispatchEvent(new Event('focus'))
    await flush()
    expect(fetcher).toHaveBeenCalledTimes(2)
    unsub()
  })
})
