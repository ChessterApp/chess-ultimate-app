/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

vi.mock('@/lib/feature-flags', () => ({ INSTANT_LOADING: true }))
const routerPrefetch = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ prefetch: routerPrefetch }) }))
vi.mock('next/link', () => ({
  default: ({ prefetch: _p, ...props }: Record<string, unknown>) => <a {...(props as object)} />,
}))
const warmSection = vi.fn()
const cancelWarmSection = vi.fn()
vi.mock('@/lib/cache/warmup', () => ({
  warmSection: (h: string) => warmSection(h),
  cancelWarmSection: (h: string) => cancelWarmSection(h),
}))

import PrefetchLink from '../PrefetchLink'

beforeEach(() => vi.clearAllMocks())

describe('PrefetchLink data warm-up', () => {
  it('warms the section data on hover and focus, and cancels on leave', () => {
    const onWarmup = vi.fn()
    render(<PrefetchLink href="/learn" onWarmup={onWarmup}>Learn</PrefetchLink>)
    const link = screen.getByText('Learn')

    fireEvent.mouseEnter(link)
    expect(routerPrefetch).toHaveBeenCalledWith('/learn')
    expect(warmSection).toHaveBeenCalledWith('/learn')
    expect(onWarmup).toHaveBeenCalled()

    fireEvent.mouseLeave(link)
    expect(cancelWarmSection).toHaveBeenCalledWith('/learn')

    fireEvent.focus(link)
    expect(warmSection).toHaveBeenCalledTimes(2)
  })
})
