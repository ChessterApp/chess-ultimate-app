/**
 * @vitest-environment jsdom
 *
 * Nav speed P4 — IdlePrefetch: full RSC prefetch + data warm-up of off-nav
 * destinations once idle; cancelled on unmount; skipped on Save-Data.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { render, cleanup } from '@testing-library/react'

const prefetch = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ prefetch }) }))
const warm = vi.hoisted(() => ({ calls: [] as string[][], constrained: false }))
vi.mock('@/lib/cache/warmup', () => ({
  isConstrainedConnection: () => warm.constrained,
  warmSectionsWhenIdle: (h: string[]) => {
    warm.calls.push([...h])
    return () => {}
  },
}))

import IdlePrefetch from '../IdlePrefetch'

beforeEach(() => {
  vi.useFakeTimers()
  prefetch.mockClear()
  warm.calls = []
  warm.constrained = false
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('IdlePrefetch', () => {
  it('fully prefetches each href once idle and warms their data', () => {
    render(<IdlePrefetch hrefs={['/shop', '/cup']} />)
    expect(prefetch).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1_000)
    expect(prefetch.mock.calls).toEqual([
      ['/shop', { kind: 'full' }],
      ['/cup', { kind: 'full' }],
    ])
    expect(warm.calls).toEqual([['/shop', '/cup']])
  })

  it('does nothing after unmount or on a constrained connection', () => {
    const r = render(<IdlePrefetch hrefs={['/shop']} />)
    r.unmount()
    vi.advanceTimersByTime(1_000)
    expect(prefetch).not.toHaveBeenCalled()
    warm.constrained = true
    render(<IdlePrefetch hrefs={['/shop']} />)
    vi.advanceTimersByTime(1_000)
    expect(prefetch).not.toHaveBeenCalled()
  })
})
