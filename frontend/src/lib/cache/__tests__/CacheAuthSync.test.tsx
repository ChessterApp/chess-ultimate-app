/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render } from '@testing-library/react'
import { __resetQueryCacheForTests, fetchQuery, fullKey, getCacheUser, getData, prefetch } from '../queryCache'

let auth = { isLoaded: true, isSignedIn: true, userId: 'u1' as string | null }
const getToken = vi.fn(async () => 'clerk-token')
vi.mock('@clerk/nextjs', () => ({ useAuth: () => ({ ...auth, getToken }) }))

import { CacheAuthSync } from '../CacheAuthSync'

beforeEach(() => {
  __resetQueryCacheForTests()
  auth = { isLoaded: true, isSignedIn: true, userId: 'u1' }
})

describe('CacheAuthSync', () => {
  it('binds the cache to the signed-in user and clears it on sign-out', async () => {
    const { rerender } = render(<CacheAuthSync />)
    expect(getCacheUser()).toBe('u1')
    await fetchQuery(fullKey('u1', 'gamification/profile'), async () => ({ xp: 5 }))
    expect(getData('gamification/profile')).toEqual({ xp: 5 })

    auth = { isLoaded: true, isSignedIn: false, userId: null }
    rerender(<CacheAuthSync />)
    expect(getCacheUser()).toBeNull()
    auth = { isLoaded: true, isSignedIn: true, userId: 'u1' }
    rerender(<CacheAuthSync />)
    expect(getData('gamification/profile')).toBeUndefined()
  })

  it('leaves the cache alone while Clerk is loading', () => {
    render(<CacheAuthSync />)
    auth = { isLoaded: false, isSignedIn: false, userId: null }
    render(<CacheAuthSync />)
    expect(getCacheUser()).toBe('u1')
  })

  it('gives prefetch the Clerk token getter', async () => {
    render(<CacheAuthSync />)
    const data = await prefetch('k', async (gt) => gt())
    expect(data).toBe('clerk-token')
  })
})
