'use client'

import { useEffect, useRef, useState, type MouseEvent } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useAuth, useUser } from '@clerk/nextjs'
import { ChevronLeft, User } from 'lucide-react'
import LanguageSwitcher from '@/components/LanguageSwitcher'
import { useBranding } from '@/contexts/OrganizationContext'
import { useHydrated } from '@/hooks/useHydrated'
import { useSiteTheme } from '@/theme/SiteThemeContext'
import { burstFromElement } from '@/lib/xmas'
import XmasLogoHat from '@/components/xmas/XmasLogoHat'
import SnowToggle from '@/components/xmas/SnowToggle'
import { isDarkRoute, isTabRoot, isWorkspaceRoute, parentRoute, screenTitleKey } from '@/lib/screen-routes'

/** Compact bar height (px) — the large title counts as scrolled away under it. */
const BAR_HEIGHT = 48

// Pathnames visited in this tab, so Back can tell an in-app history entry
// (router.back) from a deep link (go to the parent instead).
const visited: string[] = []

function recordVisit(pathname: string) {
  if (visited[visited.length - 1] === pathname) return
  if (visited[visited.length - 2] === pathname) visited.pop()
  else visited.push(pathname)
}

type ClerkUser = NonNullable<ReturnType<typeof useUser>['user']>

/** First letter of the user's name (or email) for an initial avatar. */
function userInitial(user: ClerkUser) {
  const name = user.firstName || user.fullName || user.username || user.primaryEmailAddress?.emailAddress || '?'
  return name.trim().charAt(0).toUpperCase() || '?'
}

/** Test hook: forget the in-app history. */
export function resetHeaderHistory() {
  visited.length = 0
}

/**
 * Tracks the screen's large title — the first <h1> in <main> — and reports
 * whether it has scrolled up under the compact bar (or, with no h1, whether
 * the page has scrolled at all), plus its text. `scrolled` is whether anything
 * sits under the bar yet: the bar's background follows it, so content above a
 * low h1 never slides under a transparent bar.
 */
function useLargeTitle(pathname: string) {
  const barRef = useRef<HTMLDivElement>(null)
  const [collapsed, setCollapsed] = useState(false)
  const [hasTitle, setHasTitle] = useState(false)
  const [titleText, setTitleText] = useState<string | null>(null)
  const [scrolled, setScrolled] = useState(false)

  // The bar takes its background as soon as the page scrolls under it; screens
  // without a large title (e.g. /play) also use this to show the compact title.
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 0)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [pathname])

  useEffect(() => {
    const main = barRef.current?.closest('main')
    if (!main) return
    let current: HTMLElement | null = null
    let io: IntersectionObserver | null = null

    const attach = () => {
      const h1 = main.querySelector('h1')
      if (h1 === current) return
      io?.disconnect()
      current = h1
      setHasTitle(!!h1)
      setTitleText(h1?.textContent?.trim() || null)
      setCollapsed(false)
      if (!h1 || typeof IntersectionObserver === 'undefined') return
      io = new IntersectionObserver(
        ([entry]) => setCollapsed(!entry.isIntersecting && entry.boundingClientRect.top < BAR_HEIGHT),
        { rootMargin: `-${BAR_HEIGHT}px 0px 0px 0px` },
      )
      io.observe(h1)
    }

    attach()
    // Pages render their title after data loads or swap it per state.
    const mo = new MutationObserver(attach)
    mo.observe(main, { childList: true, subtree: true })
    return () => {
      mo.disconnect()
      io?.disconnect()
    }
  }, [pathname])

  return { barRef, collapsed: hasTitle ? collapsed : scrolled, scrolled, hasTitle, titleText }
}

/**
 * The one header every in-app screen shares: back (sub-screens) or brand mark +
 * avatar (tab roots) in a compact bar whose title fades in once the screen's
 * large title scrolls under it. From `md` up the sidebar carries the nav, so
 * the bar only appears where there is a back to show.
 */
export default function AppHeader({ showLanguage = false }: { showLanguage?: boolean }) {
  const pathname = usePathname() ?? '/'
  const router = useRouter()
  const t = useTranslations()
  const { isSignedIn } = useAuth()
  const { user } = useUser()
  const branding = useBranding()
  const ce = useSiteTheme() === 'chess-empire'
  const mounted = useHydrated()
  useEffect(() => recordVisit(pathname), [pathname])

  const { barRef, collapsed, scrolled, hasTitle, titleText } = useLargeTitle(pathname)
  const solid = collapsed || scrolled

  const tabRoot = isTabRoot(pathname)
  const parent = parentRoute(pathname)
  const titleKey = screenTitleKey(pathname)
  const title = titleKey ? t(titleKey) : titleText
  const showTitle = !!title && (collapsed || !hasTitle)
  const signedIn = mounted && !!isSignedIn
  const desktopHidden = tabRoot || isWorkspaceRoute(pathname)
  const dark = isDarkRoute(pathname)
  // Chess Empire: brand mark and avatar at 36px (50% over the 24px default), still inside the 44px tap target.
  const mark = ce ? 'h-9 w-9' : 'h-6 w-6'
  const markPx = ce ? 36 : 24

  const goBack = (e: MouseEvent<HTMLAnchorElement>) => {
    if (visited.length < 2) return // deep link: follow the href to the parent
    e.preventDefault()
    router.back()
  }

  return (
    <div
      ref={barRef}
      data-testid="app-header"
      data-collapsed={collapsed || undefined}
      data-scrolled={scrolled || undefined}
      className={`sticky top-0 z-40 pt-[env(safe-area-inset-top)] transition-colors duration-150 ${
        dark
          ? 'dark border-b border-transparent bg-slate-950'
          : solid
            ? 'border-b border-gray-200 bg-white/90 backdrop-blur dark:border-[#2a2a2a] dark:bg-[#141414]/90'
            : 'border-b border-transparent'
      } ${desktopHidden ? 'md:hidden' : ''}`}
    >
      <div className="relative flex items-center gap-2 px-2" style={{ height: BAR_HEIGHT }}>
        <div className="flex min-w-11 shrink-0 items-center">
          {parent ? (
            <Link
              href={parent}
              onClick={goBack}
              aria-label={t('actions.back')}
              data-testid="app-header-back"
              className="flex h-11 w-11 items-center justify-center rounded-full text-gray-700 transition-colors hover:bg-gray-200/70 dark:text-gray-200 dark:hover:bg-white/10"
            >
              <ChevronLeft className="h-6 w-6" aria-hidden />
            </Link>
          ) : (
            <Link
              href={signedIn ? '/dashboard' : '/'}
              onClick={(e) => burstFromElement(e.currentTarget)}
              aria-label={branding.name}
              data-testid="app-header-logo"
              className="flex h-11 w-11 items-center justify-center"
            >
              {branding.logoMarkUrl || branding.logoUrl ? (
                <span className={`relative ${mark}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={branding.logoMarkUrl || branding.logoUrl || ''} alt={branding.name} width={markPx} height={markPx} className={`${mark} rounded object-contain`} />
                  {ce && <XmasLogoHat />}
                </span>
              ) : (
                <Image src="/static/images/chesster-logo-v3.png" alt={branding.name} width={markPx} height={markPx} className={mark} unoptimized />
              )}
            </Link>
          )}
        </div>

        <span
          aria-hidden={!showTitle}
          data-testid="app-header-title"
          className={`min-w-0 flex-1 truncate text-center text-[15px] font-semibold text-gray-900 transition-opacity duration-150 dark:text-gray-100 ${
            showTitle ? 'opacity-100' : 'opacity-0'
          }`}
        >
          {title}
        </span>

        <div className="flex min-w-11 shrink-0 items-center justify-end gap-1">
          {(showLanguage || (mounted && !isSignedIn)) && <LanguageSwitcher variant="minimal" />}
          {tabRoot && signedIn && <SnowToggle className="md:hidden" />}
          {tabRoot && signedIn && (
            <Link
              href="/profile"
              aria-label={t('navigation.profile')}
              data-testid="app-header-avatar"
              className="flex h-11 w-11 items-center justify-center rounded-full md:hidden"
            >
              {/* Chess Empire: our own burgundy initial instead of Clerk's generated default image. */}
              {ce && user && !user.hasImage ? (
                <span
                  data-testid="app-header-initial"
                  className={`flex ${mark} items-center justify-center rounded-full bg-brand-600 text-sm font-semibold text-white`}
                >
                  {userInitial(user)}
                </span>
              ) : user?.imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={user.imageUrl} alt="" className={`${mark} rounded-full object-cover`} />
              ) : (
                <span
                  className={`flex ${mark} items-center justify-center rounded-full ${
                    ce ? 'bg-[var(--brand-100)] text-[var(--brand-600)]' : 'bg-gray-200 text-gray-500'
                  }`}
                >
                  <User className={ce ? 'h-5 w-5' : 'h-4 w-4'} aria-hidden />
                </span>
              )}
            </Link>
          )}
        </div>
      </div>
    </div>
  )
}
