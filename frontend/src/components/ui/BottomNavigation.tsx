'use client';

import { usePathname } from 'next/navigation';
import PrefetchLink from '@/components/PrefetchLink';
import { warmMaiaLazy } from '@/lib/engine/warmup';
import { ReactNode, useState, type MouseEvent } from 'react';
import { useTranslations } from 'next-intl';
import {
  GraduationCap,
  Gamepad2,
  House,
  Lock,
  Sparkles,
  Swords,
  type LucideIcon,
} from 'lucide-react';
import { useMembership } from '@/components/providers/MembershipProvider';
import { isRouteAllowed, featureKeyForPath } from '@/lib/access-policy';
import LockedFeatureModal from '@/components/access/LockedFeatureModal';

export interface TabItem {
  href: string;
  /** Short one-line label in the `tab` messages namespace. */
  labelKey: 'home' | 'play' | 'games' | 'coach' | 'learn';
  Icon: LucideIcon;
}

// The five primary sections. Puzzles live in the Games hub and the Database is
// reached from Learn, so every route stays reachable on a phone.
export const tabItems: TabItem[] = [
  { href: '/dashboard', labelKey: 'home', Icon: House },
  { href: '/play', labelKey: 'play', Icon: Swords },
  { href: '/games', labelKey: 'games', Icon: Gamepad2 },
  { href: '/coach', labelKey: 'coach', Icon: Sparkles },
  { href: '/learn', labelKey: 'learn', Icon: GraduationCap },
];

/** Whether the tab owns `pathname` — its root or any sub-route. */
export function isTabActive(href: string, pathname: string | null): boolean {
  if (!pathname) return false;
  if (href === '/dashboard' && pathname === '/') return true;
  return pathname === href || pathname.startsWith(`${href}/`);
}

interface BottomNavigationProps {
  className?: string;
}

export function BottomNavigation({ className = '' }: BottomNavigationProps) {
  const pathname = usePathname();
  const t = useTranslations('tab');
  const { policy } = useMembership();
  const [lockedFeature, setLockedFeature] = useState<string | null>(null);

  // Re-tapping the active tab on its root scrolls to the top; on a sub-route
  // the link itself pops back to the section root.
  const handleActiveTap = (href: string) => (e: MouseEvent<HTMLAnchorElement>) => {
    if (pathname !== href) return;
    e.preventDefault();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <nav
      className={`fixed bottom-0 left-0 right-0 z-50 bg-white border-t border-gray-200 pb-safe md:hidden ${className}`}
    >
      <div className="flex items-center justify-around h-16">
        {tabItems.map(({ href, labelKey, Icon }) => {
          const active = isTabActive(href, pathname);

          // Restricted members see the item but locked: muted, lock badge, and a
          // tap opens the upsell modal rather than navigating.
          const locked =
            policy.mode === 'restricted' && !isRouteAllowed(policy, href);
          if (locked) {
            return (
              <button
                key={href}
                type="button"
                aria-disabled="true"
                onClick={() => setLockedFeature(featureKeyForPath(href) ?? labelKey)}
                className="relative flex flex-col items-center justify-start pt-2 flex-1 min-w-0 px-0.5 h-full text-gray-300"
              >
                <Icon className="w-6 h-6" strokeWidth={1.75} aria-hidden="true" />
                <span className="text-[11px] leading-tight text-center whitespace-nowrap mt-1 font-medium">{t(labelKey)}</span>
                <Lock
                  className="absolute top-2 right-1/4 h-3 w-3"
                  data-testid="nav-lock"
                />
              </button>
            );
          }

          return (
            <PrefetchLink
              key={href}
              href={href}
              aria-current={active ? 'page' : undefined}
              onClick={active ? handleActiveTap(href) : undefined}
              onWarmup={href === '/play' ? warmMaiaLazy : undefined}
              onTouchStart={href === '/play' ? warmMaiaLazy : undefined}
              className={`flex flex-col items-center justify-start pt-2 flex-1 min-w-0 px-0.5 h-full transition-colors ${
                active
                  ? 'text-purple-600'
                  : 'text-gray-500 hover:text-gray-700 active:text-purple-500'
              }`}
            >
              {/* Outline when idle; bold stroke + soft fill when active. */}
              <Icon
                className="w-6 h-6"
                aria-hidden="true"
                strokeWidth={active ? 2.25 : 1.75}
                fill={active ? 'currentColor' : 'none'}
                fillOpacity={active ? 0.18 : undefined}
              />
              <span className={`text-[11px] leading-tight text-center whitespace-nowrap mt-1 ${active ? 'font-semibold' : 'font-medium'}`}>
                {t(labelKey)}
              </span>
            </PrefetchLink>
          );
        })}
      </div>

      {lockedFeature && (
        <LockedFeatureModal
          featureKey={lockedFeature}
          reason={policy.reason}
          upgradePath={policy.upgradePath}
          onClose={() => setLockedFeature(null)}
        />
      )}
    </nav>
  );
}

// Spacer component to prevent content from being hidden behind the nav
export function BottomNavSpacer() {
  return <div className="h-16 md:hidden" />;
}

// Floating action button variant for special actions
interface FloatingActionButtonProps {
  onClick: () => void;
  icon?: ReactNode;
  label?: string;
  className?: string;
}

export function FloatingActionButton({
  onClick,
  icon,
  label,
  className = '',
}: FloatingActionButtonProps) {
  return (
    <button
      onClick={onClick}
      className={`fixed bottom-20 right-4 z-40 flex items-center gap-2 bg-purple-600 text-white px-4 py-3 rounded-full shadow-lg hover:bg-purple-700 active:scale-95 transition-all md:bottom-4 ${className}`}
    >
      {icon || (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
        </svg>
      )}
      {label && <span className="font-medium">{label}</span>}
    </button>
  );
}
