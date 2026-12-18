'use client';

import { usePathname } from 'next/navigation';
import PrefetchLink from '@/components/PrefetchLink';
import { warmMaiaLazy } from '@/lib/engine/warmup';
import { useLocalStorage } from 'usehooks-ts';
import { useTranslations } from 'next-intl';
import { UserButton, useAuth } from '@clerk/nextjs';
import Image from 'next/image';
import { useState, useEffect } from 'react';
import LanguageSwitcher from '@/components/LanguageSwitcher';
import { useBranding, useOrganization } from '@/contexts/OrganizationContext';
import AddFamilyMember from '@/components/AddFamilyMember';
import AddFamilyIcon from '@/components/AddFamilyIcon';
import {
  Gamepad2,
  GraduationCap,
  House,
  Library,
  Lock,
  Puzzle,
  Settings,
  Sparkles,
  SquarePen,
  Swords,
  User,
  type LucideIcon,
} from 'lucide-react';
import { useMembership } from '@/components/providers/MembershipProvider';
import { isRouteAllowed, featureKeyForPath } from '@/lib/access-policy';
import LockedFeatureModal from '@/components/access/LockedFeatureModal';
import useMediaQuery from '@/hooks/useMediaQuery';
import { burstFromElement } from '@/lib/xmas';
import XmasLogoHat from '@/components/xmas/XmasLogoHat';
import SnowToggle from '@/components/xmas/SnowToggle';

interface SidebarItem {
  href: string;
  labelKey: string;
  Icon: LucideIcon;
  shortcut?: string;
}

// The five primary sections, in the same order as the phone tab bar.
const primaryItems: SidebarItem[] = [
  { href: '/dashboard', labelKey: 'dashboard', Icon: House, shortcut: 'D' },
  { href: '/play', labelKey: 'playBot', Icon: Swords, shortcut: 'B' },
  { href: '/games', labelKey: 'games', Icon: Gamepad2, shortcut: 'G' },
  { href: '/coach', labelKey: 'coach', Icon: Sparkles, shortcut: 'C' },
  { href: '/learn', labelKey: 'learn', Icon: GraduationCap, shortcut: 'L' },
];

// Tools below the divider.
const toolItems: SidebarItem[] = [
  { href: '/puzzle', labelKey: 'puzzles', Icon: Puzzle, shortcut: 'P' },
  { href: '/database', labelKey: 'database', Icon: Library, shortcut: 'O' },
  { href: '/editor', labelKey: 'editor', Icon: SquarePen, shortcut: 'E' },
];

const bottomItems: SidebarItem[] = [
  { href: '/settings', labelKey: 'settings', Icon: Settings },
  { href: '/profile', labelKey: 'profile', Icon: User },
];

/** Full sidebar from Tailwind `lg`; icon-only rail between `md` and `lg`. */
export const SIDEBAR_FULL_QUERY = '(min-width: 1024px)';

/**
 * - `responsive`: before mount — pure CSS (icon rail below lg, full at lg+), so
 *   the server HTML and first client render match at every width.
 * - `collapsed` / `expanded`: after mount. At lg+ the persisted manual toggle
 *   wins; on tablets the rail is the default and the toggle expands it for the
 *   session only.
 */
export type SidebarMode = 'responsive' | 'collapsed' | 'expanded';

export function resolveSidebarMode({
  mounted,
  isFullWidth,
  storedCollapsed,
  tabletExpanded,
}: {
  mounted: boolean;
  isFullWidth: boolean;
  storedCollapsed: boolean;
  tabletExpanded: boolean;
}): SidebarMode {
  if (!mounted) return 'responsive';
  if (isFullWidth) return storedCollapsed ? 'collapsed' : 'expanded';
  return tabletExpanded ? 'expanded' : 'collapsed';
}

// Literal class strings per mode so Tailwind can see them.
const MODE_CLASSES = {
  responsive: {
    width: 'w-[64px] lg:w-[220px]',
    center: 'justify-center lg:justify-start',
    label: 'sr-only lg:not-sr-only',
    inline: 'hidden lg:inline',
    block: 'hidden lg:block',
  },
  collapsed: {
    width: 'w-[64px]',
    center: 'justify-center',
    label: 'sr-only',
    inline: 'hidden',
    block: 'hidden',
  },
  expanded: {
    width: 'w-[220px]',
    center: '',
    label: '',
    inline: '',
    block: '',
  },
} as const;

export default function DesktopSidebar() {
  const pathname = usePathname();
  const t = useTranslations('navigation');
  const [collapsedStored, setCollapsed] = useLocalStorage('sidebar_collapsed', false);
  const { isSignedIn } = useAuth();
  const branding = useBranding();
  const { org } = useOrganization();
  const { policy } = useMembership();
  // Feature key of the locked item the user tapped — drives the upsell modal.
  const [lockedFeature, setLockedFeature] = useState<string | null>(null);
  // Same gate as the mobile Navbar: the universal "add family member" flow is a
  // Chess Empire feature. Both UserButton instances (this sidebar + the mobile
  // Navbar) are mounted at once — Clerk only reliably honors custom MenuItems that
  // are DIRECT children of a UserButton, so the family action must be inlined on
  // BOTH instances (a plain instance would otherwise win and show the default menu).
  const isChessEmpire = org?.slug === 'chess-empire';
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);

  const isFullWidth = useMediaQuery(SIDEBAR_FULL_QUERY);
  const [tabletExpanded, setTabletExpanded] = useState(false);

  // Until mounted, render the CSS-only `responsive` mode so the server HTML and
  // the first client render are byte-identical. `useLocalStorage` returns the
  // default on the server but the persisted value on the client's first render —
  // applying it before mount would render a structurally different tree and
  // trigger a hydration mismatch (React #418).
  const mode = resolveSidebarMode({
    mounted,
    isFullWidth,
    storedCollapsed: collapsedStored,
    tabletExpanded,
  });
  const cls = MODE_CLASSES[mode];
  const toggleCollapsed = () => {
    if (isFullWidth) setCollapsed(!collapsedStored);
    else setTabletExpanded((v) => !v);
  };

  const isActive = (href: string) => {
    if (!pathname) return false;
    if (href === '/dashboard') return pathname === '/' || pathname === '/dashboard';
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  const renderItem = (item: SidebarItem) => {
    const active = isActive(item.href);

    // Restricted (frozen/expired) members keep every item VISIBLE, but a locked
    // one renders muted with a lock and opens the upsell modal instead of
    // navigating. Kept a real <button> so it stays keyboard-accessible.
    const locked =
      policy.mode === 'restricted' && !isRouteAllowed(policy, item.href);
    if (locked) {
      return (
        <button
          key={item.href}
          type="button"
          aria-disabled="true"
          onClick={() =>
            setLockedFeature(featureKeyForPath(item.href) ?? item.labelKey)
          }
          title={mode === 'expanded' ? undefined : t(item.labelKey)}
          className={`flex w-full items-center gap-3 px-3 py-2.5 rounded-xl text-left transition-all duration-150 text-gray-400 dark:text-gray-600 hover:bg-gray-50 dark:hover:bg-white/5 ${cls.center}`}
        >
          <item.Icon className="w-5 h-5 flex-shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span className={`text-sm truncate ${cls.label}`}>{t(item.labelKey)}</span>
          <Lock className={`ml-auto h-3.5 w-3.5 flex-shrink-0 ${cls.inline}`} data-testid="nav-lock" />
        </button>
      );
    }

    return (
      <PrefetchLink
        key={item.href}
        href={item.href}
        onWarmup={item.href === '/play' ? warmMaiaLazy : undefined}
        onTouchStart={item.href === '/play' ? warmMaiaLazy : undefined}
        aria-current={active ? 'page' : undefined}
        title={mode === 'expanded' ? undefined : item.shortcut ? `${t(item.labelKey)} (${item.shortcut})` : t(item.labelKey)}
        className={`flex items-center gap-3 px-3 py-2.5 rounded-xl transition-all duration-150 group relative ${
          active
            ? 'bg-brand-50 dark:bg-brand-900/30 text-brand-700 dark:text-brand-300 font-semibold'
            : 'text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-white/5 hover:text-gray-900 dark:hover:text-gray-200'
        } ${cls.center}`}
      >
        {active && (
          <div className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-6 bg-brand-600 dark:bg-brand-400 rounded-r-full" />
        )}
        {/* Outline when idle; bold stroke + soft fill when active. */}
        <item.Icon
          className="w-5 h-5 flex-shrink-0"
          aria-hidden="true"
          strokeWidth={active ? 2.25 : 1.75}
          fill={active ? 'currentColor' : 'none'}
          fillOpacity={active ? 0.18 : undefined}
        />
        <span className={`text-sm truncate ${cls.label}`}>{t(item.labelKey)}</span>
        {item.shortcut && (
          <kbd className={`ml-auto text-[10px] text-gray-400 dark:text-gray-500 bg-gray-100 dark:bg-white/10 px-1.5 py-0.5 rounded font-mono opacity-0 group-hover:opacity-100 transition-opacity ${cls.inline}`}>
            {item.shortcut}
          </kbd>
        )}
      </PrefetchLink>
    );
  };

  return (
    <aside
      data-sidebar-mode={mode}
      className={`sticky top-0 h-screen bg-white dark:bg-[#141414] border-r border-gray-200 dark:border-[#2a2a2a] flex flex-col transition-all duration-200 overflow-visible ${cls.width}`}
    >
      {/* Logo — a click only fires the holiday snow burst (no-op off-season). */}
      <div
        data-testid="sidebar-logo"
        onClick={(e) => burstFromElement(e.currentTarget.firstElementChild ?? e.currentTarget)}
        className={`h-16 flex items-center border-b border-gray-100 dark:border-[#2a2a2a] px-3 gap-2 ${cls.center}`}
      >
        {branding.logoMarkUrl || branding.logoUrl ? (
          // Tenant logos live on Supabase Storage which isn't in next.config images.remotePatterns,
          // so use a plain <img> instead of next/image.
          <span className="relative h-10 w-10 shrink-0">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={branding.logoMarkUrl || branding.logoUrl || ''}
              alt={branding.name}
              width={40}
              height={40}
              className="h-10 w-10 rounded object-contain"
            />
            {isChessEmpire && <XmasLogoHat />}
          </span>
        ) : (
          <Image
            src="/static/images/chesster-logo-v3.png"
            alt={branding.name}
            width={28}
            height={28}
          />
        )}
        <span className={`font-bold text-gray-900 dark:text-gray-100 text-lg truncate ${cls.inline}`}>
          {branding.name}
        </span>
      </div>

      {/* Main nav */}
      <nav className="flex-1 px-2 py-3 space-y-1 overflow-y-auto">
        {primaryItems.map(renderItem)}
        <div role="separator" className="px-1 py-2">
          <div className="border-t border-gray-100 dark:border-[#2a2a2a]" />
        </div>
        {toolItems.map(renderItem)}
      </nav>

      {/* Separator */}
      <div className="border-t border-gray-100 dark:border-[#2a2a2a] mx-3" />

      {/* Bottom items */}
      <div className="px-2 py-2 space-y-1">
        {bottomItems.map(renderItem)}
      </div>

      {/* Language + User */}
      <div className={`px-3 py-3 border-t border-gray-100 dark:border-[#2a2a2a] flex items-center gap-3 ${cls.center}`}>
        <div className={cls.block}>
          <LanguageSwitcher variant="minimal" dropUp align="left" />
        </div>
        {mounted && isSignedIn && (
          <div className={cls.block}>
            <SnowToggle />
          </div>
        )}
        {mounted && isSignedIn && (
          <UserButton
            appearance={{
              elements: {
                avatarBox: "w-8 h-8"
              }
            }}
          >
            {isChessEmpire && (
              <UserButton.MenuItems>
                <UserButton.Action
                  label="Добавить члена семьи"
                  labelIcon={<AddFamilyIcon />}
                  open="add-family"
                />
              </UserButton.MenuItems>
            )}
            {isChessEmpire && (
              <UserButton.UserProfilePage
                label="Добавить члена семьи"
                url="add-family"
                labelIcon={<AddFamilyIcon />}
              >
                <AddFamilyMember />
              </UserButton.UserProfilePage>
            )}
          </UserButton>
        )}
      </div>

      {/* Collapse toggle */}
      <button
        onClick={toggleCollapsed}
        className="absolute -right-3 top-20 w-6 h-6 bg-white dark:bg-[#1a1a1a] border border-gray-200 dark:border-[#2a2a2a] rounded-full shadow-sm flex items-center justify-center text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 hover:shadow-md transition-all z-30"
      >
        <svg className={`w-3 h-3 transition-transform ${
          mode === 'collapsed' ? 'rotate-180' : mode === 'responsive' ? 'rotate-180 lg:rotate-0' : ''
        }`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
        </svg>
      </button>

      {lockedFeature && (
        <LockedFeatureModal
          featureKey={lockedFeature}
          reason={policy.reason}
          upgradePath={policy.upgradePath}
          onClose={() => setLockedFeature(null)}
        />
      )}
    </aside>
  );
}
