// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';
import React from 'react';
import { getAccessPolicy } from '@/lib/access-policy';
import { BottomNavigation, isTabActive } from '../BottomNavigation';

const nav = { pathname: '/dashboard' };
vi.mock('next/navigation', () => ({ usePathname: () => nav.pathname }));
vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => `[${key}]`,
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
vi.mock('@/lib/engine/warmup', () => ({ warmMaiaLazy: vi.fn() }));

const membershipStore = { policy: getAccessPolicy(null) };
vi.mock('@/components/providers/MembershipProvider', () => ({
  useMembership: () => ({ state: null, policy: membershipStore.policy }),
}));
vi.mock('@/components/access/LockedFeatureModal', () => ({
  __esModule: true,
  default: (props: { featureKey: string }) => (
    <div data-testid="locked-modal" data-feature={props.featureKey} />
  ),
}));

afterEach(cleanup);
beforeEach(() => {
  nav.pathname = '/dashboard';
  membershipStore.policy = getAccessPolicy(null);
});

const hrefs = (container: HTMLElement) =>
  Array.from(container.querySelectorAll('nav a')).map((a) => a.getAttribute('href'));

describe('BottomNavigation tabs', () => {
  it('renders exactly Home, Play, Games, Coach, Learn in order', () => {
    const { container } = render(<BottomNavigation />);
    expect(hrefs(container)).toEqual(['/dashboard', '/play', '/games', '/coach', '/learn']);
    expect(container.textContent).toBe('[home][play][games][coach][learn]');
  });

  it('marks Games active on a Games sub-route', () => {
    nav.pathname = '/games/puzzlerush';
    const { container } = render(<BottomNavigation />);
    const current = container.querySelectorAll('a[aria-current="page"]');
    expect(current).toHaveLength(1);
    expect(current[0].getAttribute('href')).toBe('/games');
  });

  it('matches section prefixes on segment boundaries only', () => {
    expect(isTabActive('/play', '/play')).toBe(true);
    expect(isTabActive('/play', '/play/bot')).toBe(true);
    expect(isTabActive('/play', '/playground')).toBe(false);
    expect(isTabActive('/dashboard', '/')).toBe(true);
    expect(isTabActive('/games', null)).toBe(false);
  });

  it('scrolls to top when the active tab is re-tapped on its root', () => {
    nav.pathname = '/games';
    const scrollTo = vi.fn();
    window.scrollTo = scrollTo as unknown as typeof window.scrollTo;
    const { container } = render(<BottomNavigation />);
    const games = container.querySelector('a[href="/games"]')!;
    const notPrevented = fireEvent.click(games);
    expect(notPrevented).toBe(false);
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
  });

  it('lets the active tab navigate back to the section root from a sub-route', () => {
    nav.pathname = '/games/puzzlerush';
    const scrollTo = vi.fn();
    window.scrollTo = scrollTo as unknown as typeof window.scrollTo;
    const { container } = render(<BottomNavigation />);
    const notPrevented = fireEvent.click(container.querySelector('a[href="/games"]')!);
    expect(notPrevented).toBe(true);
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('locks a disallowed tab (Games included) for restricted members', () => {
    membershipStore.policy = getAccessPolicy('frozen');
    const { container, getAllByTestId, getByTestId } = render(<BottomNavigation />);
    expect(container.querySelector('a[href="/games"]')).toBeNull();
    expect(getAllByTestId('nav-lock')).toHaveLength(5);
    const gamesButton = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent === '[games]',
    )!;
    fireEvent.click(gamesButton);
    expect(getByTestId('locked-modal').getAttribute('data-feature')).toBe('games');
  });
});
