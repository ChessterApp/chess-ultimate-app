/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('@/lib/feature-flags', () => ({ COMPANION_ENABLED: false }))
const prefetchMock = vi.fn(async () => undefined)
let user: string | null = 'u1'
vi.mock('../queryCache', () => ({
  getCacheUser: () => user,
  prefetch: (...a: unknown[]) => prefetchMock(...(a as [])),
}))

import { WARMUP_DELAY_MS, cancelWarmSection, sectionQueries, warmSection } from '../warmup'

function setConnection(c: unknown) {
  Object.defineProperty(navigator, 'connection', { value: c, configurable: true })
}

beforeEach(() => {
  vi.useFakeTimers()
  prefetchMock.mockClear()
  user = 'u1'
  setConnection(undefined)
  document.documentElement.lang = 'ru'
})
afterEach(() => {
  vi.useRealTimers()
})

describe('sectionQueries', () => {
  it('maps nav sections to the queries their pages read', () => {
    expect(sectionQueries('/learn', 'ru').map((d) => d.key)).toEqual(['learn/courses/ru', 'learn/progress'])
    expect(sectionQueries('/profile', 'en').map((d) => d.key)).toEqual([
      'gamification/profile',
      'gamification/inventory',
      'gamification/achievements',
    ])
    expect(sectionQueries('/shop?x=1', 'en').map((d) => d.key)).toEqual(['gamification/items'])
    expect(sectionQueries('/cup', 'en').map((d) => d.key)).toEqual(['gamification/cup', 'gamification/seasons'])
    expect(sectionQueries('/play', 'en')).toEqual([])
    // Flag-dark companion is never warmed.
    expect(sectionQueries('/companion', 'en')).toEqual([])
  })
})

describe('warmSection', () => {
  it('prefetches the section data after the debounce, in the page locale', () => {
    warmSection('/learn')
    expect(prefetchMock).not.toHaveBeenCalled()
    vi.advanceTimersByTime(WARMUP_DELAY_MS)
    expect(prefetchMock.mock.calls.map((c) => (c as unknown[])[0])).toEqual(['learn/courses/ru', 'learn/progress'])
  })

  it('coalesces repeated hovers into one warm-up', () => {
    warmSection('/shop')
    warmSection('/shop')
    vi.advanceTimersByTime(WARMUP_DELAY_MS)
    expect(prefetchMock).toHaveBeenCalledTimes(1)
  })

  it('is cancelled when the pointer leaves before the debounce', () => {
    warmSection('/shop')
    cancelWarmSection('/shop')
    vi.advanceTimersByTime(WARMUP_DELAY_MS)
    expect(prefetchMock).not.toHaveBeenCalled()
  })

  it('is skipped on Save-Data and 2G connections, and when signed out', () => {
    setConnection({ saveData: true })
    warmSection('/shop')
    setConnection({ effectiveType: '2g' })
    warmSection('/coins')
    setConnection(undefined)
    user = null
    warmSection('/avatar')
    vi.advanceTimersByTime(WARMUP_DELAY_MS)
    expect(prefetchMock).not.toHaveBeenCalled()
  })
})
