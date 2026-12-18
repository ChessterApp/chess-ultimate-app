// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';

const nav = vi.hoisted(() => ({ pathname: '/dashboard' }));
vi.mock('next/navigation', () => ({ usePathname: () => nav.pathname }));
const site = vi.hoisted(() => ({ theme: 'chesster' }));
vi.mock('@/theme/SiteThemeContext', () => ({ useSiteTheme: () => site.theme }));
// The real canvas is covered in Snowfall.test; here only whether/how it mounts.
vi.mock('next/dynamic', () => ({
  default: () =>
    function SnowfallStub(props: { tint: string }) {
      return <canvas data-testid="xmas-snow" data-tint={props.tint} data-props={Object.keys(props).sort().join(',')} />;
    },
}));

import XmasSnow from '../XmasSnow';
import { SNOW_PREF_KEY, writeSnowPref } from '@/lib/xmas';

let reduceMotion = false;

function setUrl(search: string) {
  window.history.replaceState(null, '', `/dashboard${search}`);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 20, 12));
  nav.pathname = '/dashboard';
  site.theme = 'chesster';
  reduceMotion = false;
  sessionStorage.clear();
  localStorage.clear();
  localStorage.setItem(SNOW_PREF_KEY, 'on');
  setUrl('');
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(prefers-reduced-motion: reduce)' && reduceMotion,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('XmasSnow', () => {
  it('is off by default in the window until the user turns it on', () => {
    localStorage.clear();
    render(<XmasSnow />);
    expect(screen.queryByTestId('xmas-snow')).toBeNull();
    act(() => writeSnowPref(true));
    expect(screen.getByTestId('xmas-snow')).toBeTruthy();
    expect(localStorage.getItem(SNOW_PREF_KEY)).toBe('on');
  });

  it('remembers "on" across reloads and stops when turned off', () => {
    const { unmount } = render(<XmasSnow />);
    unmount();
    render(<XmasSnow />);
    expect(screen.getByTestId('xmas-snow')).toBeTruthy();
    act(() => writeSnowPref(false));
    expect(screen.queryByTestId('xmas-snow')).toBeNull();
    expect(localStorage.getItem(SNOW_PREF_KEY)).toBeNull();
  });

  it('?xmas=on previews even with the toggle off', () => {
    localStorage.clear();
    setUrl('?xmas=on');
    render(<XmasSnow />);
    expect(screen.getByTestId('xmas-snow')).toBeTruthy();
  });

  it('snows white in the window on Chesster (toggle on)', () => {
    render(<XmasSnow />);
    expect(screen.getByTestId('xmas-snow').getAttribute('data-tint')).toBe('255,255,255');
  });

  it('snows white on Chess Empire too', () => {
    site.theme = 'chess-empire';
    render(<XmasSnow />);
    expect(screen.getByTestId('xmas-snow').getAttribute('data-tint')).toBe('255,255,255');
  });

  it('is off outside the window (Dec 12)', () => {
    vi.setSystemTime(new Date(2026, 11, 12, 23, 59));
    render(<XmasSnow />);
    expect(screen.queryByTestId('xmas-snow')).toBeNull();
  });

  it('?xmas=on previews outside the window and survives client navigation', () => {
    vi.setSystemTime(new Date(2026, 11, 13));
    setUrl('?xmas=on');
    const { rerender } = render(<XmasSnow />);
    expect(screen.getByTestId('xmas-snow')).toBeTruthy();

    setUrl('');
    nav.pathname = '/learn';
    rerender(<XmasSnow />);
    expect(screen.getByTestId('xmas-snow')).toBeTruthy();
  });

  it('?xmas=off hides it inside the window', () => {
    setUrl('?xmas=off');
    render(<XmasSnow />);
    expect(screen.queryByTestId('xmas-snow')).toBeNull();
  });

  it.each(['/play', '/game/123', '/puzzles', '/games/tug-of-war', '/analysis'])('keeps snowing on board screens (%s)', (path) => {
    const { rerender } = render(<XmasSnow />);
    expect(screen.getByTestId('xmas-snow')).toBeTruthy();
    nav.pathname = path;
    act(() => rerender(<XmasSnow />));
    expect(screen.getByTestId('xmas-snow')).toBeTruthy();
  });

  it('gives Reduce Motion devices the same full snowfall as everyone else', () => {
    reduceMotion = true;
    render(<XmasSnow />);
    expect(screen.getByTestId('xmas-snow').getAttribute('data-props')).toBe('tint');
  });
});
