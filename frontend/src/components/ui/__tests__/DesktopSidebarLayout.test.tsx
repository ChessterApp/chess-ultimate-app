// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';
import React from 'react';
import { getAccessPolicy } from '@/lib/access-policy';
import DesktopSidebar, { resolveSidebarMode, SIDEBAR_FULL_QUERY } from '../DesktopSidebar';

vi.mock('next/navigation', () => ({ usePathname: () => '/games/puzzlerush' }));
const storage = { collapsed: false };
vi.mock('usehooks-ts', () => ({
  useLocalStorage: () => [storage.collapsed, (v: boolean) => { storage.collapsed = v; }],
}));
vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => `[${key}]`,
  useLocale: () => 'en',
}));
vi.mock('@clerk/nextjs', () => ({
  useAuth: () => ({ isSignedIn: false }),
  UserButton: () => <div data-testid="clerk-userbutton" />,
}));
vi.mock('next/image', () => ({
  __esModule: true,
  default: (props: Record<string, unknown>) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img {...(props as { alt?: string })} alt={(props.alt as string) || ''} />
  ),
}));
vi.mock('@/components/PrefetchLink', () => ({
  __esModule: true,
  default: ({
    children,
    onWarmup: _onWarmup,
    ...rest
  }: { children: React.ReactNode; href: string; onWarmup?: () => void }) => (
    <a {...rest}>{children}</a>
  ),
}));
vi.mock('@/components/LanguageSwitcher', () => ({
  __esModule: true,
  default: (props: { dropUp?: boolean; align?: string }) => (
    <div data-testid="lang-switcher" data-dropup={String(!!props.dropUp)} data-align={props.align ?? 'right'} />
  ),
}));
vi.mock('@/contexts/OrganizationContext', () => ({
  useBranding: () => ({ name: 'Chesster', logoUrl: null, primaryColor: '#1a73e8' }),
  useOrganization: () => ({ org: null }),
}));
vi.mock('@/lib/engine/warmup', () => ({ warmMaiaLazy: vi.fn() }));
vi.mock('@/components/providers/MembershipProvider', () => ({
  useMembership: () => ({ state: null, policy: getAccessPolicy(null) }),
}));
vi.mock('@/components/access/LockedFeatureModal', () => ({
  __esModule: true,
  default: () => null,
}));

/** Emulate a viewport width for `matchMedia('(min-width: Npx)')` queries. */
function setViewport(width: number) {
  window.matchMedia = ((query: string) => {
    const min = Number(/min-width:\s*(\d+)px/.exec(query)?.[1] ?? 0);
    return {
      matches: width >= min,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    };
  }) as unknown as typeof window.matchMedia;
}

afterEach(cleanup);
beforeEach(() => {
  storage.collapsed = false;
});

const mode = (c: HTMLElement) => c.querySelector('aside')!.getAttribute('data-sidebar-mode');

describe('DesktopSidebar breakpoint logic', () => {
  it('is CSS-responsive before mount so SSR and hydration match', () => {
    expect(
      resolveSidebarMode({ mounted: false, isFullWidth: true, storedCollapsed: true, tabletExpanded: false }),
    ).toBe('responsive');
  });

  it('is an icon rail on tablets and full from lg', () => {
    expect(SIDEBAR_FULL_QUERY).toBe('(min-width: 1024px)');
    const base = { mounted: true, storedCollapsed: false, tabletExpanded: false };
    expect(resolveSidebarMode({ ...base, isFullWidth: false })).toBe('collapsed');
    expect(resolveSidebarMode({ ...base, isFullWidth: true })).toBe('expanded');
  });

  it('respects the manual toggle', () => {
    const base = { mounted: true, tabletExpanded: false };
    expect(resolveSidebarMode({ ...base, isFullWidth: true, storedCollapsed: true })).toBe('collapsed');
    expect(
      resolveSidebarMode({ mounted: true, isFullWidth: false, storedCollapsed: false, tabletExpanded: true }),
    ).toBe('expanded');
  });

  it('renders collapsed at 768 with labels kept as accessible names + tooltips', () => {
    setViewport(768);
    const { container } = render(<DesktopSidebar />);
    expect(mode(container)).toBe('collapsed');
    expect(container.querySelector('aside')!.className).toContain('w-[64px]');
    const games = container.querySelector('a[href="/games"]')!;
    expect(games.getAttribute('title')).toBe('[games] (G)');
    expect(games.querySelector('span.sr-only')!.textContent).toBe('[games]');
  });

  it('renders expanded at 1440', () => {
    setViewport(1440);
    const { container } = render(<DesktopSidebar />);
    expect(mode(container)).toBe('expanded');
    expect(container.querySelector('aside')!.className).toContain('w-[220px]');
    expect(container.querySelector('a[href="/games"]')!.getAttribute('title')).toBeNull();
  });

  it('keeps a manual collapse at 1440', () => {
    setViewport(1440);
    storage.collapsed = true;
    const { container } = render(<DesktopSidebar />);
    expect(mode(container)).toBe('collapsed');
  });

  it('expands the tablet rail for the session when toggled', () => {
    setViewport(768);
    const { container } = render(<DesktopSidebar />);
    const toggle = container.querySelector('aside > button:last-of-type') as HTMLButtonElement;
    fireEvent.click(toggle);
    expect(mode(container)).toBe('expanded');
    expect(storage.collapsed).toBe(false); // the persisted lg preference is untouched
  });
});

describe('DesktopSidebar order', () => {
  it('lists the 5 sections, a divider, then Puzzles, Database, Editor, then Settings/Profile', () => {
    setViewport(1440);
    const { container } = render(<DesktopSidebar />);
    const hrefs = Array.from(container.querySelectorAll('aside a')).map((a) => a.getAttribute('href'));
    expect(hrefs).toEqual([
      '/dashboard', '/play', '/games', '/coach', '/learn',
      '/puzzle', '/database', '/editor',
      '/settings', '/profile',
    ]);
    const nav = container.querySelector('aside nav')!;
    const children = Array.from(nav.children);
    expect(children[5].getAttribute('role')).toBe('separator');
  });

  it('marks Games active on a Games sub-route', () => {
    setViewport(1440);
    const { container } = render(<DesktopSidebar />);
    const current = container.querySelectorAll('a[aria-current="page"]');
    expect(current).toHaveLength(1);
    expect(current[0].getAttribute('href')).toBe('/games');
  });
});

describe('DesktopSidebar language switch', () => {
  it('sits in the bottom user block, opening upward and aligned to the left edge', () => {
    setViewport(1440);
    const { getByTestId, container } = render(<DesktopSidebar />);
    const sw = getByTestId('lang-switcher');
    expect(sw.dataset.dropup).toBe('true');
    expect(sw.dataset.align).toBe('left');
    // Same block as the avatar: the last bordered row before the collapse toggle.
    const userBlock = sw.closest('div.border-t');
    expect(userBlock).not.toBeNull();
    expect(container.querySelector('aside')!.contains(userBlock)).toBe(true);
  });

  it('hides it on the collapsed icon rail', () => {
    setViewport(768);
    const { getByTestId } = render(<DesktopSidebar />);
    expect(getByTestId('lang-switcher').parentElement!.className).toContain('hidden');
  });
});
