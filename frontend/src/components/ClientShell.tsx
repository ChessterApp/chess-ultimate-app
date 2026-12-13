"use client"

import { usePathname } from "next/navigation"
import { Suspense, useEffect, useState, type ReactNode } from "react"
import { prewarmEngines } from "@/lib/engine/warmup"
import PageTransition from "@/components/PageTransition"
import OfflineBanner from "@/components/OfflineBanner"
import ToastProvider from "@/components/ToastProvider"
import SubscriptionProvider from "@/components/SubscriptionProvider"
import UnhandledErrorCatcher from "@/components/UnhandledErrorBoundary"
import PageSkeleton from "@/components/PageSkeleton"
import AppHeader from "@/components/AppHeader"
import { BottomNavigation } from "@/components/ui/BottomNavigation"
import DesktopSidebar from "@/components/ui/DesktopSidebar"
import { useDarkMode } from "@/hooks/useDarkMode"
import { useKeyboardShortcuts } from "@/hooks/useKeyboardShortcuts"
import useOnScreenKeyboard from "@/hooks/useOnScreenKeyboard"
import useKeepFocusedFieldVisible from "@/hooks/useKeepFocusedFieldVisible"
import KeyboardShortcutsHelp from "@/components/KeyboardShortcutsHelp"
import SyncBoundary from "@/components/SyncBoundary"
import SyncIndicator from "@/components/SyncIndicator"
import { ChromeVisibilityProvider } from "@/components/ChromeVisibilityContext"
import PremiumCelebrationGate from "@/components/premium/PremiumCelebrationGate"
import MuiProvider from "@/components/providers/MuiProvider"
import { CacheAuthSync } from "@/lib/cache/CacheAuthSync"
import XmasSnow from "@/components/xmas/XmasSnow"

// Pages where the navigation should be hidden
const HIDE_NAV_PATHS = ['/sign-in', '/sign-up', '/', '/onboarding', '/admin', '/for-schools/start', '/landing-test', '/games/tug-of-war']

// Full-screen pages that still get the shared header (its back is the way out).
const HEADER_ONLY_PATHS = ['/games/tug-of-war']

// Registration screens: keep the header, with the language switch (parents
// need it), but drop the bottom nav so it never sits between the form and the
// keyboard.
const HIDE_BOTTOM_NAV_PATHS = ['/register', '/welcome', '/family/join']

// Routes whose pages were built against MUI's CssBaseline reset. The MUI theme
// itself is provided on every route (so the shell tree never changes shape);
// only the global CssBaseline is limited to these.
const MUI_ROUTES = ['/database', '/game', '/position', '/practice', '/courses']

// Whole-segment match: '/game' covers /game and /game/123 but not /games —
// a stray CssBaseline there SSRs an inline emotion <style> that broke
// hydration on /games/tug-of-war (React #418).
export function needsMuiBaseline(pathname: string | null | undefined): boolean {
  if (!pathname) return false
  return MUI_ROUTES.some(route => pathname === route || pathname.startsWith(route + '/'))
}

export default function ClientShell({ children }: { children: ReactNode }) {
  const pathname = usePathname()
  const hideNav = HIDE_NAV_PATHS.some(path => pathname === path || (path !== '/' && pathname?.startsWith(path)))
  const isLanding = pathname === '/'

  // A full-screen page (the in-game /play screen) can hide the chrome — the
  // header + BottomNavigation — while a game is active. The desktop sidebar
  // is intentionally left untouched. Reset by the page on unmount/phase change.
  const [chromeHidden, setChromeHidden] = useState(false)
  const mobileNavHidden = hideNav || chromeHidden
  const headerHidden = chromeHidden || (hideNav && !HEADER_ONLY_PATHS.some(path => pathname?.startsWith(path)))
  const isRegistration = HIDE_BOTTOM_NAV_PATHS.some(path => pathname?.startsWith(path))
  const bottomNavRouteHidden = mobileNavHidden || isRegistration
  // While the on-screen keyboard is open the bottom nav would sit on top of it.
  // Only the nav goes: <main> keeps its padding, so the page doesn't reflow by
  // 64px mid-animation and move the focused field.
  const keyboard = useOnScreenKeyboard()
  const bottomNavHidden = bottomNavRouteHidden || keyboard.open
  useKeepFocusedFieldVisible()

  // Apply dark mode class to <html> on every page load
  const { isDark } = useDarkMode()

  // Keyboard shortcuts
  const { showHelp, setShowHelp } = useKeyboardShortcuts()

  // Check if current route needs MUI's global CssBaseline reset
  const needsMui = needsMuiBaseline(pathname)

  // Pre-warm engines once the browser is idle so the first visit to /play feels
  // instant (engine code is loaded lazily, never in the shared bundle). Stockfish (7MB) is warmed, and the Maia model download is kicked
  // off in the background too (skipped on Save-Data connections) — so a
  // first-time visitor never has to wait on the ~24MB download at /play.
  useEffect(() => {
    if (typeof window === "undefined") return
    const ric = window.requestIdleCallback
    if (ric) {
      const id = ric(() => prewarmEngines())
      return () => window.cancelIdleCallback?.(id)
    }
    const id = window.setTimeout(prewarmEngines, 2000)
    return () => window.clearTimeout(id)
  }, [])

  // Always the same tree shape: crossing MUI ↔ non-MUI routes must never
  // remount the sidebar/nav/SubscriptionProvider.
  return (
    <MuiProvider cssBaseline={needsMui}>
    <ChromeVisibilityProvider value={{ setChromeHidden }}>
    <ToastProvider>
      <SubscriptionProvider>
        <CacheAuthSync />
        <UnhandledErrorCatcher />
        <OfflineBanner>
          <div className={!hideNav && !isLanding ? "md:flex min-h-screen" : ""}>
            {/* Desktop sidebar — hidden on mobile, auth pages, and landing */}
            {!hideNav && !isLanding && (
              <div className="hidden md:block flex-shrink-0 overflow-visible relative z-20">
                <DesktopSidebar />
              </div>
            )}

            {/* Main content area */}
            {/* gray-50 page surface: the header's transparent bar sits on it. */}
            <main className={`flex-1 min-w-0 min-h-screen bg-gray-50 ${bottomNavRouteHidden ? '' : 'pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-0'}`}>
              {/* Shared screen header — hidden on auth pages and while an
                  in-game page requests full-screen chrome. */}
              {!headerHidden && <AppHeader showLanguage={isRegistration} />}
              <Suspense fallback={<PageSkeleton />}>
                {/* Static marketing test page — no user data, skip the sync gate */}
                {pathname?.startsWith('/landing-test') ? children : (
                  <SyncBoundary>
                    {hideNav ? children : <PageTransition>{children}</PageTransition>}
                  </SyncBoundary>
                )}
              </Suspense>
            </main>

            {/* Mobile bottom nav — hidden on desktop, hidden on auth pages,
                registration screens, while an in-game page requests
                full-screen chrome, and while the on-screen keyboard is open. */}
            {!bottomNavHidden && (
              <div className="md:hidden">
                <BottomNavigation />
              </div>
            )}
          </div>
          <KeyboardShortcutsHelp open={showHelp} onClose={() => setShowHelp(false)} />
          <SyncIndicator />
          {/* One-time premium welcome ceremony — only inside the signed-in app
              chrome, never on landing/auth/public pages. */}
          {!hideNav && !isLanding && <PremiumCelebrationGate />}
          <XmasSnow />
        </OfflineBanner>
      </SubscriptionProvider>
    </ToastProvider>
    </ChromeVisibilityProvider>
    </MuiProvider>
  )
}
