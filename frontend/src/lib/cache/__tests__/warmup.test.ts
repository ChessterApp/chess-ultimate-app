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

import { WARMUP_DELAY_MS, cancelWarmSection, sectionQueries, warmHandlers, warmSection, warmWhenIdle } from '../warmup'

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
      'family/members',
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

describe('dynamic Learn routes (Nav P4)', () => {
  it('maps a course to its detail query and a lesson to its lesson query', () => {
    expect(sectionQueries('/learn/chess-basics', 'ru').map((d) => d.key)).toEqual(['learn/course/chess-basics/ru'])
    expect(sectionQueries('/learn/chess-basics/the-king', 'en').map((d) => d.key)).toEqual([
      'learn/lesson/chess-basics/the-king/en',
    ])
    expect(sectionQueries('/learn/a/b/c', 'en')).toEqual([])
  })

  it('warmHandlers warm on hover/focus/touch and cancel on leave', () => {
    const h = warmHandlers('/learn/chess-basics/the-king')
    h.onMouseEnter()
    h.onMouseLeave()
    vi.advanceTimersByTime(WARMUP_DELAY_MS)
    expect(prefetchMock).not.toHaveBeenCalled()
    h.onTouchStart()
    vi.advanceTimersByTime(WARMUP_DELAY_MS)
    expect(prefetchMock.mock.calls.map((c) => (c as unknown[])[0])).toEqual(['learn/lesson/chess-basics/the-king/ru'])
  })

  it('warmWhenIdle prefetches once idle, can be cancelled, and skips signed-out users', () => {
    const cancel = warmWhenIdle('/learn/chess-basics')
    cancel()
    vi.advanceTimersByTime(5_000)
    expect(prefetchMock).not.toHaveBeenCalled()
    warmWhenIdle('/learn/chess-basics')
    vi.advanceTimersByTime(5_000)
    expect(prefetchMock.mock.calls.map((c) => (c as unknown[])[0])).toEqual(['learn/course/chess-basics/ru'])
    user = null
    prefetchMock.mockClear()
    warmWhenIdle('/learn/chess-basics')
    vi.advanceTimersByTime(5_000)
    expect(prefetchMock).not.toHaveBeenCalled()
  })
})

describe('section assets (Nav P4)', () => {
  it('warming /database starts the ECO download once the debounce fires', async () => {
    const eco = await import('@/lib/openingdatabase/ecoDatabase')
    const spy = vi.spyOn(eco, 'preloadEcoDatabases').mockImplementation(() => {})
    warmSection('/database')
    expect(spy).not.toHaveBeenCalled()
    vi.advanceTimersByTime(WARMUP_DELAY_MS)
    await vi.dynamicImportSettled()
    expect(spy).toHaveBeenCalledTimes(1)
    spy.mockRestore()
  })
})

describe('warmSectionsWhenIdle (Nav P4)', () => {
  it('warms every mapped gamification section once idle (flag-dark companion skipped)', async () => {
    const { GAMIFICATION_SECTIONS, warmSectionsWhenIdle } = await import('../warmup')
    expect(GAMIFICATION_SECTIONS).not.toContain('/companion')
    warmSectionsWhenIdle(GAMIFICATION_SECTIONS)
    vi.advanceTimersByTime(5_000)
    expect(prefetchMock.mock.calls.map((c) => (c as unknown[])[0]).sort()).toEqual(
      [
        'gamification/legion',
        'gamification/cup',
        'gamification/seasons',
        'gamification/items',
        'gamification/coins',
        'gamification/inventory',
      ].sort(),
    )
  })
})
