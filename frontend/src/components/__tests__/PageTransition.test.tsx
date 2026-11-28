// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import { readFileSync } from 'fs'
import { join } from 'path'
import { useEffect } from 'react'

let pathname = '/learn'
vi.mock('next/navigation', () => ({ usePathname: () => pathname }))

import PageTransition, { ENTER_FADE_MS } from '../PageTransition'

const animate = vi.fn()
let reducedMotion = false

beforeEach(() => {
  pathname = '/learn'
  reducedMotion = false
  animate.mockReset()
  HTMLElement.prototype.animate = animate as unknown as HTMLElement['animate']
  window.matchMedia = ((q: string) => ({ matches: reducedMotion && q.includes('reduce') })) as never
})
afterEach(cleanup)

let mounts = 0
function Page({ label }: { label: string }) {
  useEffect(() => { mounts++ }, [])
  return <p>{label}</p>
}

describe('PageTransition', () => {
  it('renders the new page in the same render as the route change (no exit wait)', () => {
    const { rerender } = render(<PageTransition><Page label="learn" /></PageTransition>)
    pathname = '/puzzle'
    rerender(<PageTransition><Page label="puzzle" /></PageTransition>)
    expect(screen.getByText('puzzle')).toBeTruthy()
    expect(screen.queryByText('learn')).toBeNull()
  })

  it('does not animate the first paint, fades in ≤120ms on navigation', () => {
    const { rerender } = render(<PageTransition><Page label="a" /></PageTransition>)
    expect(animate).not.toHaveBeenCalled()
    pathname = '/puzzle'
    rerender(<PageTransition><Page label="b" /></PageTransition>)
    expect(animate).toHaveBeenCalledTimes(1)
    const [keyframes, opts] = animate.mock.calls[0]
    expect(keyframes[keyframes.length - 1]).toEqual({ opacity: 1 })
    expect(opts.duration).toBeLessThanOrEqual(120)
    expect(ENTER_FADE_MS).toBeLessThanOrEqual(120)
  })

  it('does not remount the subtree on pathname change', () => {
    mounts = 0
    const { rerender } = render(<PageTransition><Page label="x" /></PageTransition>)
    pathname = '/puzzle'
    rerender(<PageTransition><Page label="x" /></PageTransition>)
    expect(mounts).toBe(1)
  })

  it('respects prefers-reduced-motion', () => {
    reducedMotion = true
    const { rerender } = render(<PageTransition><Page label="a" /></PageTransition>)
    pathname = '/puzzle'
    rerender(<PageTransition><Page label="b" /></PageTransition>)
    expect(animate).not.toHaveBeenCalled()
  })

  it('no longer uses framer-motion AnimatePresence / exit animations', () => {
    const src = readFileSync(join(__dirname, '..', 'PageTransition.tsx'), 'utf-8')
    expect(src).not.toMatch(/from ["']framer-motion["']|import\(["']framer-motion/)
    expect(src).not.toContain('<AnimatePresence')
  })
})
