/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, act, waitFor } from '@testing-library/react'
import { __resetQueryCacheForTests, invalidate } from '../queryCache'

let auth = { isLoaded: true, isSignedIn: true, userId: 'u1' as string | null }
const getToken = vi.fn(async () => 'tok')
vi.mock('@clerk/nextjs', () => ({
  useAuth: () => ({ ...auth, getToken }),
}))

import { useCachedQuery } from '../useCachedQuery'

beforeEach(() => {
  __resetQueryCacheForTests()
  sessionStorage.clear()
  auth = { isLoaded: true, isSignedIn: true, userId: 'u1' }
})

describe('useCachedQuery', () => {
  it('loads, then renders cached data synchronously on remount', async () => {
    const fetcher = vi.fn().mockResolvedValue(['c1'])
    const first = renderHook(() => useCachedQuery('courses/ru', fetcher))
    expect(first.result.current.isLoading).toBe(true)
    await waitFor(() => expect(first.result.current.data).toEqual(['c1']))
    first.unmount()

    const second = renderHook(() => useCachedQuery('courses/ru', fetcher))
    expect(second.result.current.data).toEqual(['c1'])
    expect(second.result.current.isLoading).toBe(false)
    // Fresh within staleTime → no refetch.
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('revalidates stale data in the background while showing it', async () => {
    let n = 0
    const fetcher = vi.fn(async () => ++n)
    const first = renderHook(() => useCachedQuery('profile', fetcher, { staleTime: 0 }))
    await waitFor(() => expect(first.result.current.data).toBe(1))
    first.unmount()

    const second = renderHook(() => useCachedQuery('profile', fetcher, { staleTime: 0 }))
    expect(second.result.current.data).toBe(1)
    await waitFor(() => expect(second.result.current.data).toBe(2))
  })

  it('passes the Clerk token getter to the fetcher', async () => {
    const fetcher = vi.fn(async (gt: () => Promise<string | null>) => gt())
    const { result } = renderHook(() => useCachedQuery('k', fetcher))
    await waitFor(() => expect(result.current.data).toBe('tok'))
  })

  it('shares one request between two mounted consumers', async () => {
    const fetcher = vi.fn().mockResolvedValue(3)
    const a = renderHook(() => useCachedQuery('coins', fetcher))
    const b = renderHook(() => useCachedQuery('coins', fetcher))
    await waitFor(() => expect(a.result.current.data).toBe(3))
    expect(b.result.current.data).toBe(3)
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('refetches a mounted query on invalidate', async () => {
    let n = 0
    const fetcher = vi.fn(async () => ++n)
    const { result } = renderHook(() => useCachedQuery('progress', fetcher))
    await waitFor(() => expect(result.current.data).toBe(1))
    act(() => {
      void invalidate('progress')
    })
    await waitFor(() => expect(result.current.data).toBe(2))
  })

  it('never shows the previous user data after a user switch', async () => {
    const fetcher = vi.fn(async () => `data-for-${auth.userId}`)
    const { result, rerender } = renderHook(() => useCachedQuery('profile', fetcher))
    await waitFor(() => expect(result.current.data).toBe('data-for-u1'))

    auth = { isLoaded: true, isSignedIn: true, userId: 'u2' }
    rerender()
    expect(result.current.data).toBeUndefined()
    await waitFor(() => expect(result.current.data).toBe('data-for-u2'))
  })

  it('does not fetch when signed out or key is null', () => {
    auth = { isLoaded: true, isSignedIn: false, userId: null }
    const fetcher = vi.fn()
    const { result } = renderHook(() => useCachedQuery('profile', fetcher))
    const nullKey = renderHook(() => useCachedQuery(null, fetcher))
    expect(fetcher).not.toHaveBeenCalled()
    expect(result.current.isLoading).toBe(false)
    expect(nullKey.result.current.data).toBeUndefined()
  })

  it('mutate updates data optimistically for all consumers', async () => {
    const fetcher = vi.fn().mockResolvedValue({ coins: 10 })
    const a = renderHook(() => useCachedQuery<{ coins: number }>('coins', fetcher))
    const b = renderHook(() => useCachedQuery<{ coins: number }>('coins', fetcher))
    await waitFor(() => expect(a.result.current.data).toEqual({ coins: 10 }))
    act(() => a.result.current.mutate((p) => ({ coins: (p?.coins ?? 0) - 4 })))
    expect(b.result.current.data).toEqual({ coins: 6 })
  })

  it('exposes an error when the first load fails', async () => {
    const fetcher = vi.fn().mockRejectedValue(new Error('nope'))
    const { result } = renderHook(() => useCachedQuery('x', fetcher))
    await waitFor(() => expect(result.current.error).toBeInstanceOf(Error))
    expect(result.current.isLoading).toBe(false)
    expect(result.current.data).toBeUndefined()
  })
})
