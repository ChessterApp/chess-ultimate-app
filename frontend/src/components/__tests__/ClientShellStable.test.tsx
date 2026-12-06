// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react'
import { useEffect, useState, type ReactNode } from 'react'
import { useTheme } from '@mui/material/styles'

/**
 * The app shell must keep the same tree shape on every route: crossing an
 * MUI ↔ non-MUI route used to remount sidebar/nav/SubscriptionProvider.
 */

let pathname = '/learn'
vi.mock('next/navigation', () => ({ usePathname: () => pathname }))

const { counts, Pass } = vi.hoisted(() => ({
  counts: { sidebarMounts: 0, subscriptionMounts: 0 },
  Pass: ({ children }: { children?: ReactNode }) => children ?? null,
}))

vi.mock('@/components/ui/DesktopSidebar', () => ({
  default: function Sidebar() {
    const [n, setN] = useState(0)
    useEffect(() => { counts.sidebarMounts++ }, [])
    return <button onClick={() => setN(n + 1)}>sidebar-clicks:{n}</button>
  },
}))
vi.mock('@/components/SubscriptionProvider', () => ({
  default: function Sub({ children }: { children: ReactNode }) {
    useEffect(() => { counts.subscriptionMounts++ }, [])
    return <>{children}</>
  },
}))
vi.mock('@/components/Navbar', () => ({ default: () => null }))
vi.mock('@/components/ui/BottomNavigation', () => ({ BottomNavigation: () => null }))
vi.mock('@/components/OfflineBanner', () => ({ default: Pass }))
vi.mock('@/components/ToastProvider', () => ({ default: Pass }))
vi.mock('@/components/UnhandledErrorBoundary', () => ({ default: () => null }))
vi.mock('@/components/SyncBoundary', () => ({ default: Pass }))
vi.mock('@/components/SyncIndicator', () => ({ default: () => null }))
vi.mock('@/components/KeyboardShortcutsHelp', () => ({ default: () => null }))
vi.mock('@/components/access/LockedRedirectListener', () => ({ default: () => null }))
vi.mock('@/components/premium/PremiumCelebrationGate', () => ({ default: () => null }))
vi.mock('@/hooks/useDarkMode', () => ({ useDarkMode: () => ({ isDark: false }) }))
vi.mock('@/hooks/useKeyboardShortcuts', () => ({
  useKeyboardShortcuts: () => ({ showHelp: false, setShowHelp: () => {} }),
}))
vi.mock('@/lib/engine/warmup', () => ({ prewarmEngines: vi.fn(), warmMaiaLazy: vi.fn() }))
vi.mock('@/lib/cache/CacheAuthSync', () => ({ CacheAuthSync: () => null }))

import ClientShell from '../ClientShell'

function ThemedPage({ label }: { label: string }) {
  const theme = useTheme()
  return <p>{label}:{theme.shape.borderRadius}</p>
}

beforeEach(() => {
  counts.sidebarMounts = 0
  counts.subscriptionMounts = 0
  pathname = '/learn'
  window.matchMedia = (() => ({ matches: false })) as never
})
afterEach(cleanup)

describe('ClientShell stable tree', () => {
  it('keeps the shell instance across /learn → /puzzle → /learn', () => {
    const { rerender } = render(<ClientShell><p>learn</p></ClientShell>)
    fireEvent.click(screen.getByText('sidebar-clicks:0'))
    expect(screen.getByText('sidebar-clicks:1')).toBeTruthy()

    act(() => { pathname = '/puzzle' })
    rerender(<ClientShell><p>puzzle</p></ClientShell>)
    expect(screen.getByText('puzzle')).toBeTruthy()
    expect(screen.getByText('sidebar-clicks:1')).toBeTruthy()

    act(() => { pathname = '/learn' })
    rerender(<ClientShell><p>learn again</p></ClientShell>)
    expect(screen.getByText('sidebar-clicks:1')).toBeTruthy()

    expect(counts.sidebarMounts).toBe(1)
    expect(counts.subscriptionMounts).toBe(1)
  })

  it('provides the Chesster MUI theme on every route, including /play and /coach', () => {
    for (const p of ['/play', '/coach', '/learn', '/puzzle']) {
      pathname = p
      render(<ClientShell><ThemedPage label={p} /></ClientShell>)
      // chessterLightTheme sets shape.borderRadius = 12 (MUI default is 4)
      expect(screen.getByText(`${p}:12`)).toBeTruthy()
      cleanup()
    }
  })

  it('applies the global CssBaseline reset only on MUI routes', () => {
    const marginReset = () =>
      Array.from(document.querySelectorAll('style')).some(s => /body\s*\{[^}]*margin:\s*0/.test(s.textContent ?? ''))

    pathname = '/learn'
    const { rerender } = render(<ClientShell><p>x</p></ClientShell>)
    expect(marginReset()).toBe(false)

    act(() => { pathname = '/puzzle' })
    rerender(<ClientShell><p>x</p></ClientShell>)
    expect(marginReset()).toBe(false)

    act(() => { pathname = '/database' })
    rerender(<ClientShell><p>x</p></ClientShell>)
    expect(marginReset()).toBe(true)
  })
})
