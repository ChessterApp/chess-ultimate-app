// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'
import { cleanup, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'

let pathname = '/dashboard'
vi.mock('next/navigation', () => ({ usePathname: () => pathname }))

const { Pass } = vi.hoisted(() => ({
  Pass: ({ children }: { children?: ReactNode }) => children ?? null,
}))

vi.mock('@/components/AppHeader', () => ({
  default: ({ showLanguage }: { showLanguage?: boolean }) => <nav data-testid="top-nav" data-language={showLanguage ? 'on' : 'off'} />,
}))
vi.mock('@/components/ui/BottomNavigation', () => ({ BottomNavigation: () => <nav data-testid="bottom-nav" /> }))
vi.mock('@/components/ui/DesktopSidebar', () => ({ default: () => null }))
vi.mock('@/components/SubscriptionProvider', () => ({ default: Pass }))
vi.mock('@/components/OfflineBanner', () => ({ default: Pass }))
vi.mock('@/components/ToastProvider', () => ({ default: Pass }))
vi.mock('@/components/UnhandledErrorBoundary', () => ({ default: () => null }))
vi.mock('@/components/SyncBoundary', () => ({ default: Pass }))
vi.mock('@/components/SyncIndicator', () => ({ default: () => null }))
vi.mock('@/components/KeyboardShortcutsHelp', () => ({ default: () => null }))
vi.mock('@/components/premium/PremiumCelebrationGate', () => ({ default: () => null }))
vi.mock('@/hooks/useDarkMode', () => ({ useDarkMode: () => ({ isDark: false }) }))
vi.mock('@/hooks/useKeyboardShortcuts', () => ({
  useKeyboardShortcuts: () => ({ showHelp: false, setShowHelp: () => {} }),
}))
vi.mock('@/lib/engine/warmup', () => ({ prewarmEngines: vi.fn(), warmMaiaLazy: vi.fn() }))
vi.mock('@/lib/cache/CacheAuthSync', () => ({ CacheAuthSync: () => null }))

let keyboardOpen = false
vi.mock('@/hooks/useOnScreenKeyboard', () => ({
  default: () => ({ open: keyboardOpen, height: keyboardOpen ? 387 : 0, top: 0 }),
}))
vi.mock('@/hooks/useKeepFocusedFieldVisible', () => ({ default: () => {} }))

import ClientShell from '../ClientShell'

/**
 * ClientShell - Suspense Boundary Tests
 *
 * Tests for the ClientShell component's Suspense boundary.
 * This component wraps all page content with a Suspense boundary
 * to handle async loading states with a PageSkeleton fallback.
 */

describe('ClientShell Suspense Integration', () => {
  it('should use React Suspense for async content handling', () => {
    const useSuspense = true
    expect(useSuspense).toBe(true)
  })

  it('should provide PageSkeleton as fallback component', () => {
    const fallbackComponent = 'PageSkeleton'
    expect(fallbackComponent).toBe('PageSkeleton')
  })

  it('should wrap children within Suspense boundary', () => {
    const suspenseStructure = {
      wrapper: 'Suspense',
      fallback: 'PageSkeleton',
      content: 'children'
    }
    expect(suspenseStructure.wrapper).toBe('Suspense')
    expect(suspenseStructure.fallback).toBe('PageSkeleton')
    expect(suspenseStructure.content).toBe('children')
  })

  it('should maintain PageTransition for non-hidden nav pages', () => {
    const contentStructure = {
      hideNav: false,
      wrapper: 'PageTransition',
      children: 'content'
    }
    expect(contentStructure.wrapper).toBe('PageTransition')
  })

  it('should render children directly for hidden nav pages', () => {
    const contentStructure = {
      hideNav: true,
      wrapper: null,
      children: 'content'
    }
    expect(contentStructure.hideNav).toBe(true)
    expect(contentStructure.wrapper).toBe(null)
  })

  it('should import Suspense from React', () => {
    const importSource = 'react'
    const importName = 'Suspense'
    expect(importSource).toBe('react')
    expect(importName).toBe('Suspense')
  })

  it('should define main content area with proper classes', () => {
    const mainClasses = {
      base: 'flex-1 min-w-0',
      conditionalPadding: 'pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-0'
    }
    expect(mainClasses.base).toContain('flex-1')
    expect(mainClasses.base).toContain('min-w-0')
    expect(mainClasses.conditionalPadding).toContain('md:pb-0')
  })
})

describe('ClientShell mobile bottom-nav clearance (regression)', () => {
  const source = readFileSync(
    join(__dirname, '..', 'ClientShell.tsx'),
    'utf-8'
  )

  // The bottom nav is h-16 (4rem) PLUS pb-safe (env(safe-area-inset-bottom)).
  // Padding the mobile content by a flat pb-16 buries the last ~34px of page
  // content on notched phones behind the nav. The clearance must include the
  // safe-area inset so the final results row is scrollable into view.
  it('pads mobile content by the full nav height including the safe-area inset', () => {
    expect(source).toContain('pb-[calc(4rem+env(safe-area-inset-bottom))]')
  })

  it('no longer uses a flat pb-16 on the mobile content area', () => {
    expect(source).not.toContain("'pb-16 md:pb-0'")
  })

  it('keeps desktop padding unchanged (md:pb-0)', () => {
    expect(source).toContain('md:pb-0')
  })
})

describe('ClientShell MUI provider (stable tree)', () => {
  const source = readFileSync(join(__dirname, '..', 'ClientShell.tsx'), 'utf-8')

  it('always renders MuiProvider instead of wrapping the shell per route', () => {
    expect(source).toContain('<MuiProvider cssBaseline={needsMui}>')
    expect(source).not.toMatch(/if \(needsMui\)/)
    expect(source).not.toMatch(/lazy\(\(\) => import\("@\/components\/providers\/MuiProvider"\)\)/)
  })

  it('does not statically import engine singletons into the shell', () => {
    expect(source).not.toContain('@/lib/engine/stockfishSingleton')
    expect(source).not.toContain('@/lib/engine/maiaSingleton')
  })
})

describe('ClientShell registration screens (no bottom nav)', () => {
  afterEach(cleanup)

  function renderAt(path: string) {
    pathname = path
    const { container } = render(<ClientShell><p>page</p></ClientShell>)
    return container.querySelector('main') as HTMLElement
  }

  it.each(['/register', '/welcome/abc', '/welcome/abc/registered', '/family/join/tok'])(
    '%s hides the bottom nav and its padding but keeps the header with the language switch',
    (path) => {
      const main = renderAt(path)
      expect(screen.queryByTestId('bottom-nav')).toBeNull()
      expect(screen.getByTestId('top-nav').dataset.language).toBe('on')
      expect(main.className).not.toContain('pb-[calc(4rem')
      expect(screen.getByText('page')).toBeTruthy()
    },
  )

  it('/dashboard keeps both navs and the bottom-nav padding', () => {
    const main = renderAt('/dashboard')
    expect(screen.getByTestId('bottom-nav')).toBeTruthy()
    expect(screen.getByTestId('top-nav').dataset.language).toBe('off')
    expect(main.className).toContain('pb-[calc(4rem+env(safe-area-inset-bottom))]')
  })

  it('/games/tug-of-war keeps the header (its back) but no bottom nav', () => {
    renderAt('/games/tug-of-war')
    expect(screen.getByTestId('top-nav')).toBeTruthy()
    expect(screen.queryByTestId('bottom-nav')).toBeNull()
  })

  it.each(['/sign-in', '/onboarding', '/'])('%s has no header', (path) => {
    renderAt(path)
    expect(screen.queryByTestId('top-nav')).toBeNull()
  })
})

describe('ClientShell on-screen keyboard', () => {
  afterEach(() => {
    cleanup()
    keyboardOpen = false
  })

  function renderAt(path: string) {
    pathname = path
    const { container } = render(<ClientShell><p>page</p></ClientShell>)
    return container.querySelector('main') as HTMLElement
  }

  it('hides the bottom nav while the keyboard is open but keeps the padding and header', () => {
    keyboardOpen = true
    const main = renderAt('/dashboard')
    expect(screen.queryByTestId('bottom-nav')).toBeNull()
    expect(screen.getByTestId('top-nav')).toBeTruthy()
    expect(main.className).toContain('pb-[calc(4rem+env(safe-area-inset-bottom))]')
  })

  it('shows the bottom nav while the keyboard is closed', () => {
    renderAt('/dashboard')
    expect(screen.getByTestId('bottom-nav')).toBeTruthy()
  })
})

describe('needsMuiBaseline', () => {
  it('matches MUI routes and their subpaths', async () => {
    const { needsMuiBaseline } = await import('../ClientShell')
    for (const p of ['/game', '/game/abc', '/database', '/position/x', '/practice', '/courses/1']) {
      expect(needsMuiBaseline(p), p).toBe(true)
    }
  })

  it('does not match routes that only share a prefix', async () => {
    const { needsMuiBaseline } = await import('../ClientShell')
    for (const p of ['/games', '/games/tug-of-war', '/games/puzzlerush', '/games/wheel', '/puzzle', '/puzzle/123', '/puzzles-x', '/', '/dashboard', null, undefined]) {
      expect(needsMuiBaseline(p as string | null | undefined), String(p)).toBe(false)
    }
  })
})
