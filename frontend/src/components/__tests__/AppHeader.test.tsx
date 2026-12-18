// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

const nav = vi.hoisted(() => ({ pathname: '/dashboard', back: vi.fn(), push: vi.fn() }));
vi.mock('next/navigation', () => ({
  usePathname: () => nav.pathname,
  useRouter: () => ({ back: nav.back, push: nav.push }),
}));
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
const ME = { imageUrl: 'https://img.example/me.png', hasImage: true, firstName: 'vasco' };
const auth = vi.hoisted(() => ({ isSignedIn: true, user: null as Record<string, unknown> | null }));
vi.mock('@clerk/nextjs', () => ({
  useAuth: () => ({ isSignedIn: auth.isSignedIn }),
  useUser: () => ({ user: auth.isSignedIn ? auth.user : null }),
}));
const site = vi.hoisted(() => ({ theme: 'chesster' }));
vi.mock('@/theme/SiteThemeContext', () => ({ useSiteTheme: () => site.theme }));
vi.mock('next/image', () => ({
  default: (props: { src: string; alt: string; width?: number; height?: number; className?: string }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={props.src} alt={props.alt} width={props.width} height={props.height} className={props.className} />
  ),
}));
vi.mock('@/components/LanguageSwitcher', () => ({ default: () => <div data-testid="lang-switcher" /> }));
const branding = vi.hoisted(() => ({ name: 'Chesster', logoUrl: null as string | null, logoMarkUrl: null as string | null }));
vi.mock('@/contexts/OrganizationContext', () => ({ useBranding: () => branding }));

// Captures the large-title observer so a test can "scroll" it away.
let observed: { cb: IntersectionObserverCallback; target: Element | null } | null = null;
class FakeIO {
  constructor(cb: IntersectionObserverCallback) {
    observed = { cb, target: null };
  }
  observe(el: Element) {
    if (observed) observed.target = el;
  }
  disconnect() {}
}

import AppHeader, { resetHeaderHistory } from '../AppHeader';
import { XMAS_BURST_EVENT } from '@/lib/xmas';

function renderAt(path: string, page: React.ReactNode = null) {
  nav.pathname = path;
  return render(
    <main>
      <AppHeader />
      {page}
    </main>,
  );
}

beforeEach(() => {
  vi.stubGlobal('IntersectionObserver', FakeIO);
  auth.isSignedIn = true;
  auth.user = { ...ME };
  site.theme = 'chesster';
  branding.logoUrl = null;
  branding.logoMarkUrl = null;
  observed = null;
  resetHeaderHistory();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  nav.back.mockReset();
  nav.push.mockReset();
});

describe('AppHeader back', () => {
  it.each(['/dashboard', '/play', '/games', '/coach', '/learn'])('tab root %s shows no back', (path) => {
    renderAt(path);
    expect(screen.queryByTestId('app-header-back')).toBeNull();
  });

  it.each([
    ['/games/puzzlerush', '/games'],
    ['/games/tug-of-war', '/games'],
    ['/settings', '/profile'],
    ['/profile', '/dashboard'],
    ['/leaderboard', '/dashboard'],
    ['/learn/openings', '/learn'],
    ['/learn/openings/italian', '/learn/openings'],
  ])('sub-screen %s shows one back to %s', (path, parent) => {
    renderAt(path);
    const backs = screen.getAllByTestId('app-header-back');
    expect(backs).toHaveLength(1);
    expect(backs[0].getAttribute('href')).toBe(parent);
    expect(backs[0].getAttribute('aria-label')).toBe('actions.back');
  });

  it('follows the parent href on a deep link (no in-app history)', () => {
    renderAt('/settings');
    const back = screen.getByTestId('app-header-back');
    const event = new MouseEvent('click', { bubbles: true, cancelable: true });
    back.dispatchEvent(event);
    expect(nav.back).not.toHaveBeenCalled();
  });

  it('goes back in history after an in-app navigation', () => {
    const { rerender } = renderAt('/profile');
    nav.pathname = '/settings';
    rerender(
      <main>
        <AppHeader />
      </main>,
    );
    fireEvent.click(screen.getByTestId('app-header-back'));
    expect(nav.back).toHaveBeenCalledTimes(1);
  });
});

describe('AppHeader chrome', () => {
  it('has no language switch for a signed-in user', () => {
    renderAt('/dashboard');
    expect(screen.queryByTestId('lang-switcher')).toBeNull();
  });

  it('keeps the language switch for signed-out visitors', () => {
    auth.isSignedIn = false;
    renderAt('/learn');
    expect(screen.getByTestId('lang-switcher')).toBeTruthy();
  });

  it('puts the ❄️ snow toggle directly left of the avatar, tab roots + signed in only', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 20, 12));
    try {
      renderAt('/dashboard');
      const toggle = screen.getByTestId('snow-toggle');
      expect(toggle.nextElementSibling).toBe(screen.getByTestId('app-header-avatar'));
      expect(toggle.getAttribute('aria-pressed')).toBe('false');
      cleanup();
      renderAt('/games/puzzlerush');
      expect(screen.queryByTestId('snow-toggle')).toBeNull();
      cleanup();
      auth.isSignedIn = false;
      renderAt('/dashboard');
      expect(screen.queryByTestId('snow-toggle')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows the avatar → /profile on tab roots only', () => {
    renderAt('/games');
    expect(screen.getByTestId('app-header-avatar').getAttribute('href')).toBe('/profile');
    cleanup();
    renderAt('/games/puzzlerush');
    expect(screen.queryByTestId('app-header-avatar')).toBeNull();
  });

  it("shows Clerk's image on chesster, even the generated default", () => {
    auth.user = { ...ME, hasImage: false };
    renderAt('/dashboard');
    const avatar = screen.getByTestId('app-header-avatar');
    expect(avatar.querySelector('img')?.getAttribute('src')).toBe(ME.imageUrl);
    expect(screen.queryByTestId('app-header-initial')).toBeNull();
  });

  it('on Chess Empire, replaces the generated default with a burgundy initial', () => {
    site.theme = 'chess-empire';
    auth.user = { ...ME, hasImage: false };
    renderAt('/dashboard');
    const initial = screen.getByTestId('app-header-initial');
    expect(initial.textContent).toBe('V');
    expect(initial.className).toContain('bg-brand-600');
    expect(initial.className).toContain('text-white');
    expect(screen.getByTestId('app-header-avatar').querySelector('img')).toBeNull();
  });

  it('on Chess Empire, keeps a real uploaded photo', () => {
    site.theme = 'chess-empire';
    renderAt('/dashboard');
    expect(screen.getByTestId('app-header-avatar').querySelector('img')?.getAttribute('src')).toBe(ME.imageUrl);
    expect(screen.queryByTestId('app-header-initial')).toBeNull();
  });

  it('on Chess Empire, takes the initial from the email when there is no name', () => {
    site.theme = 'chess-empire';
    auth.user = { firstName: null, primaryEmailAddress: { emailAddress: 'alex@chessempire.kz' }, hasImage: false };
    renderAt('/dashboard');
    expect(screen.getByTestId('app-header-initial').textContent).toBe('A');
  });

  it('falls back to a person icon (user not loaded): grey on chesster, burgundy tint on Chess Empire', () => {
    auth.user = null;
    renderAt('/dashboard');
    expect(screen.getByTestId('app-header-avatar').querySelector('span')?.className).toContain('bg-gray-200 text-gray-500');
    cleanup();
    site.theme = 'chess-empire';
    renderAt('/dashboard');
    expect(screen.getByTestId('app-header-avatar').querySelector('span')?.className).toContain(
      'bg-[var(--brand-100)] text-[var(--brand-600)]',
    );
  });

  it('shows the tenant logo mark on tab roots', () => {
    branding.name = 'Chess Empire';
    branding.logoUrl = 'https://cdn.example.com/ce/logo.png';
    branding.logoMarkUrl = 'https://cdn.example.com/ce/mark.png';
    renderAt('/dashboard');
    expect((screen.getByAltText('Chess Empire') as HTMLImageElement).src).toContain('ce/mark.png');
    branding.name = 'Chesster';
  });

  it('hides from md up on tab roots and workspaces, stays on sub-screens', () => {
    renderAt('/learn');
    expect(screen.getByTestId('app-header').className).toContain('md:hidden');
    cleanup();
    renderAt('/database');
    expect(screen.getByTestId('app-header').className).toContain('md:hidden');
    cleanup();
    renderAt('/settings');
    expect(screen.getByTestId('app-header').className).not.toContain('md:hidden');
  });
});

// Logo and avatar match the 24px BottomNavigation tab icons (`w-6 h-6`); the 44px tap targets stay.
describe('AppHeader sizes', () => {
  const is24 = (el: Element | null | undefined) => {
    expect(el, 'element').toBeTruthy()
    expect(el!.getAttribute('class')).toMatch(/(^|\s)h-6(\s|$)/)
    expect(el!.getAttribute('class')).toMatch(/(^|\s)w-6(\s|$)/)
  }

  it('renders the Chesster logo at 24px', () => {
    renderAt('/dashboard');
    const logo = screen.getByAltText('Chesster');
    is24(logo);
    expect(logo.getAttribute('width')).toBe('24');
    expect(logo.getAttribute('height')).toBe('24');
    expect(logo.parentElement!.className).toContain('h-11 w-11');
  });

  it('renders the tenant logo mark at 24px', () => {
    branding.logoMarkUrl = 'https://cdn.example.com/ce/mark.png';
    renderAt('/dashboard');
    const logo = screen.getByAltText('Chesster');
    is24(logo);
    expect(logo.getAttribute('width')).toBe('24');
    expect(logo.closest('a')!.className).toContain('h-11 w-11');
  });

  const is36 = (el: Element | null | undefined) => {
    expect(el, 'element').toBeTruthy()
    expect(el!.getAttribute('class')).toMatch(/(^|\s)h-9(\s|$)/)
    expect(el!.getAttribute('class')).toMatch(/(^|\s)w-9(\s|$)/)
  }

  it('renders the avatar photo at 24px in a 44px target', () => {
    renderAt('/dashboard');
    const avatar = screen.getByTestId('app-header-avatar');
    expect(avatar.className).toContain('h-11 w-11');
    is24(avatar.querySelector('img'));
    cleanup();
    auth.user = null;
    renderAt('/dashboard');
    const fallback = screen.getByTestId('app-header-avatar').querySelector('span');
    is24(fallback);
    expect(fallback!.querySelector('svg')!.getAttribute('class')).toContain('h-4 w-4');
  });

  // Chess Empire: logo and avatar 50% larger (36px), still inside the 44px tap targets.
  it('renders the CE logo, avatar photo, initial and fallback at 36px', () => {
    site.theme = 'chess-empire';
    renderAt('/dashboard');
    const logo = screen.getByAltText('Chesster');
    is36(logo);
    expect(logo.getAttribute('width')).toBe('36');
    expect(logo.closest('a')!.className).toContain('h-11 w-11');
    const avatar = screen.getByTestId('app-header-avatar');
    expect(avatar.className).toContain('h-11 w-11');
    is36(avatar.querySelector('img'));
    cleanup();
    auth.user = { ...ME, hasImage: false };
    renderAt('/dashboard');
    is36(screen.getByTestId('app-header-initial'));
    cleanup();
    auth.user = null;
    renderAt('/dashboard');
    const fallback = screen.getByTestId('app-header-avatar').querySelector('span');
    is36(fallback);
    expect(fallback!.querySelector('svg')!.getAttribute('class')).toContain('h-5 w-5');
  });

  it('keeps the 48px bar with a 15px semibold title', () => {
    renderAt('/settings');
    const title = screen.getByTestId('app-header-title');
    expect(title.className).toContain('text-[15px]');
    expect(title.className).toContain('font-semibold');
    expect(title.className).not.toContain('text-base');
    expect((title.parentElement as HTMLElement).style.height).toBe('48px');
  });
});

describe('AppHeader on a dark game screen', () => {
  it('matches the Tug of War lobby', () => {
    renderAt('/games/tug-of-war');
    expect(screen.getByTestId('app-header').className).toContain('bg-slate-950');
    cleanup();
    renderAt('/games/puzzlerush');
    expect(screen.getByTestId('app-header').className).not.toContain('bg-slate-950');
  });
});

describe('AppHeader large title', () => {
  it('fades the compact title in once the page h1 scrolls under the bar', () => {
    renderAt('/settings', <h1>Settings</h1>);
    const title = screen.getByTestId('app-header-title');
    expect(title.textContent).toBe('settingsPage.title');
    expect(title.className).toContain('opacity-0');
    expect(observed?.target?.tagName).toBe('H1');

    act(() => {
      observed!.cb(
        [{ isIntersecting: false, boundingClientRect: { top: -40 } } as unknown as IntersectionObserverEntry],
        {} as IntersectionObserver,
      );
    });
    expect(title.className).toContain('opacity-100');
    expect(screen.getByTestId('app-header').getAttribute('data-collapsed')).toBe('true');
  });

  it('uses the h1 text on detail screens without a title key', () => {
    renderAt('/learn/openings', <h1>Italian Game</h1>);
    expect(screen.getByTestId('app-header-title').textContent).toBe('Italian Game');
  });

  it('shows the compact title at once when the screen has no h1', () => {
    renderAt('/leaderboard');
    expect(screen.getByTestId('app-header-title').className).toContain('opacity-100');
  });

  // Regression: /play has no h1, so the bar never "collapsed" and stayed
  // transparent while the page scrolled under the logo and avatar.
  it('gets its background once a screen without an h1 scrolls', () => {
    renderAt('/play');
    const bar = screen.getByTestId('app-header');
    expect(bar.getAttribute('data-collapsed')).toBeNull();

    act(() => {
      Object.defineProperty(window, 'scrollY', { value: 120, configurable: true });
      window.dispatchEvent(new Event('scroll'));
    });
    expect(bar.getAttribute('data-collapsed')).toBe('true');
    expect(bar.className).toContain('backdrop-blur');

    act(() => {
      Object.defineProperty(window, 'scrollY', { value: 0, configurable: true });
      window.dispatchEvent(new Event('scroll'));
    });
    expect(bar.getAttribute('data-collapsed')).toBeNull();
  });

  // Regression: on screens whose h1 sits below other content (/upgrade,
  // /tournaments, /database's 404), that content scrolled under a transparent
  // bar until the h1 itself reached it. Any scroll now gives the bar its
  // background; the compact title still waits for the h1.
  it('gets its background on any scroll even while the h1 is still visible', () => {
    renderAt('/settings', <h1>Settings</h1>);
    const bar = screen.getByTestId('app-header');
    const title = screen.getByTestId('app-header-title');

    act(() => {
      Object.defineProperty(window, 'scrollY', { value: 40, configurable: true });
      window.dispatchEvent(new Event('scroll'));
    });
    expect(bar.className).toContain('backdrop-blur');
    expect(bar.getAttribute('data-scrolled')).toBe('true');
    expect(title.className).toContain('opacity-0');

    act(() => {
      Object.defineProperty(window, 'scrollY', { value: 0, configurable: true });
      window.dispatchEvent(new Event('scroll'));
    });
    expect(bar.className).not.toContain('backdrop-blur');
  });
});

describe('AppHeader logo snow burst', () => {
  it('a click on the brand mark fires the burst and keeps the link navigating', () => {
    renderAt('/dashboard');
    const logo = screen.getByTestId('app-header-logo');
    expect(logo.getAttribute('href')).toBe('/dashboard');

    const bursts: Event[] = [];
    const listener = (e: Event) => bursts.push(e);
    window.addEventListener(XMAS_BURST_EVENT, listener);
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    fireEvent(logo, click);
    window.removeEventListener(XMAS_BURST_EVENT, listener);

    expect(bursts).toHaveLength(1);
    expect(click.defaultPrevented).toBe(false);
  });
});

describe('AppHeader Chess Empire logo hat', () => {
  beforeEach(() => {
    branding.logoMarkUrl = 'https://cdn.example.com/ce/mark.png';
    window.sessionStorage.clear();
  });

  it('puts the hat on the CE logo mark in the holiday window', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 20));
    site.theme = 'chess-empire';
    renderAt('/dashboard');
    const hat = screen.getByTestId('xmas-logo-hat');
    expect(hat.getAttribute('src')).toMatch(/xmas-ce-logo-hat-v\d+\.png$/);
    expect(hat.getAttribute('aria-hidden')).toBe('true');
    // Sits over the mark itself, inside the logo link.
    expect(hat.parentElement).toBe(screen.getByAltText('Chesster').parentElement);
    vi.useRealTimers();
  });

  it('no hat outside the window, or on Chesster', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 1, 1));
    site.theme = 'chess-empire';
    renderAt('/dashboard');
    expect(screen.queryByTestId('xmas-logo-hat')).toBeNull();
    cleanup();
    vi.setSystemTime(new Date(2026, 11, 20));
    site.theme = 'chesster';
    renderAt('/dashboard');
    expect(screen.queryByTestId('xmas-logo-hat')).toBeNull();
    vi.useRealTimers();
  });
});
