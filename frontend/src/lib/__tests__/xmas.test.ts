// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import {
  XMAS_BURST_EVENT,
  XMAS_STORAGE_KEY,
  burstFromElement,
  isXmasExcludedRoute,
  isXmasWindow,
  resolveXmasOverride,
  shouldShowSnow,
  shouldShowXmasDecor,
} from '../xmas';

const local = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min);

describe('isXmasWindow (local time)', () => {
  it.each([
    ['Dec 12 23:59', local(2026, 12, 12, 23, 59), false],
    ['Dec 13 00:00', local(2026, 12, 13, 0, 0), true],
    ['Dec 14 (launch day)', local(2026, 12, 14, 9, 36), true],
    ['Dec 31 23:59', local(2026, 12, 31, 23, 59), true],
    ['Jan 1 00:00 (across the year boundary)', local(2027, 1, 1, 0, 0), true],
    ['Jan 7 23:59', local(2027, 1, 7, 23, 59), true],
    ['Jan 8 00:00', local(2027, 1, 8, 0, 0), false],
    ['Nov 30', local(2026, 11, 30), false],
    ['Jul 1', local(2026, 7, 1), false],
  ])('%s → %s', (_label, date, expected) => {
    expect(isXmasWindow(date)).toBe(expected);
  });
});

describe('isXmasExcludedRoute', () => {
  it.each([
    '/play',
    '/play/bot',
    '/game',
    '/game/123',
    '/puzzles',
    '/puzzles/daily',
    '/puzzle',
    '/games/tug-of-war',
    '/games/puzzlerush',
    '/analysis',
    '/analyze',
    '/position',
    '/position/abc',
  ])('%s is snow-free', (path) => {
    expect(isXmasExcludedRoute(path)).toBe(true);
  });

  it.each(['/dashboard', '/games', '/learn', '/coach', '/profile', '/gamesx', '/player', '/'])('%s keeps the snow', (path) => {
    expect(isXmasExcludedRoute(path)).toBe(false);
  });
});

describe('resolveXmasOverride', () => {
  beforeEach(() => sessionStorage.clear());

  it('?xmas=on turns it on and persists for later navigations', () => {
    expect(resolveXmasOverride('?xmas=on', sessionStorage)).toBe('on');
    expect(sessionStorage.getItem(XMAS_STORAGE_KEY)).toBe('on');
    expect(resolveXmasOverride('', sessionStorage)).toBe('on');
  });

  it('?xmas=off turns it off and replaces an earlier on', () => {
    resolveXmasOverride('?xmas=on', sessionStorage);
    expect(resolveXmasOverride('?foo=1&xmas=off', sessionStorage)).toBe('off');
    expect(resolveXmasOverride('', sessionStorage)).toBe('off');
  });

  it('no param and nothing stored → no override; junk values are ignored', () => {
    expect(resolveXmasOverride('', sessionStorage)).toBeNull();
    expect(resolveXmasOverride('?xmas=maybe', sessionStorage)).toBeNull();
    expect(sessionStorage.getItem(XMAS_STORAGE_KEY)).toBeNull();
  });

  it('still honours the URL when storage throws', () => {
    const broken = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
    } as unknown as Storage;
    expect(resolveXmasOverride('?xmas=on', broken)).toBe('on');
    expect(resolveXmasOverride('', broken)).toBeNull();
  });
});

describe('shouldShowSnow', () => {
  const inWindow = local(2026, 12, 20);
  const outOfWindow = local(2026, 12, 12);
  const base = { pathname: '/dashboard', override: null, reducedMotion: false } as const;

  it('follows the date window by default', () => {
    expect(shouldShowSnow({ ...base, now: inWindow })).toBe(true);
    expect(shouldShowSnow({ ...base, now: outOfWindow })).toBe(false);
  });

  it('override on/off replaces the date check', () => {
    expect(shouldShowSnow({ ...base, now: outOfWindow, override: 'on' })).toBe(true);
    expect(shouldShowSnow({ ...base, now: inWindow, override: 'off' })).toBe(false);
  });

  it('excluded routes stay off, even with ?xmas=on', () => {
    expect(shouldShowSnow({ ...base, now: inWindow, pathname: '/play' })).toBe(false);
    expect(shouldShowSnow({ ...base, now: inWindow, pathname: '/game/1', override: 'on' })).toBe(false);
  });

  it('prefers-reduced-motion stays off, even with ?xmas=on', () => {
    expect(shouldShowSnow({ ...base, now: inWindow, reducedMotion: true })).toBe(false);
    expect(shouldShowSnow({ ...base, now: inWindow, reducedMotion: true, override: 'on' })).toBe(false);
  });
});

describe('shouldShowXmasDecor', () => {
  it('follows the date window, the override wins, and board routes do not matter', () => {
    expect(shouldShowXmasDecor({ now: local(2026, 12, 20), override: null })).toBe(true);
    expect(shouldShowXmasDecor({ now: local(2027, 1, 8), override: null })).toBe(false);
    expect(shouldShowXmasDecor({ now: local(2026, 11, 1), override: 'on' })).toBe(true);
    expect(shouldShowXmasDecor({ now: local(2026, 12, 20), override: 'off' })).toBe(false);
  });
});

describe('burstFromElement', () => {
  it('dispatches the burst at the element center', () => {
    const el = document.createElement('a');
    el.getBoundingClientRect = () => ({ left: 10, top: 20, width: 44, height: 44 }) as DOMRect;
    let detail: unknown = null;
    const listener = (e: Event) => (detail = (e as CustomEvent).detail);
    window.addEventListener(XMAS_BURST_EVENT, listener);
    burstFromElement(el);
    window.removeEventListener(XMAS_BURST_EVENT, listener);
    expect(detail).toEqual({ x: 32, y: 42 });
  });
});
