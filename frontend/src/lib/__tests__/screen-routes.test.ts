import { describe, it, expect } from 'vitest';
import en from '../../../messages/en.json';
import ru from '../../../messages/ru.json';
import kz from '../../../messages/kz.json';
import { TAB_ROOTS, isTabRoot, isWorkspaceRoute, parentRoute, screenTitleKey } from '../screen-routes';

describe('screen routes', () => {
  it('tab roots have no parent', () => {
    for (const root of TAB_ROOTS) {
      expect(isTabRoot(root), root).toBe(true);
      expect(parentRoute(root), root).toBeNull();
    }
  });

  it.each([
    ['/games/puzzlerush', '/games'],
    ['/games/tug-of-war', '/games'],
    ['/games/wheel', '/games'],
    ['/puzzle', '/games'],
    ['/database', '/learn'],
    ['/settings', '/profile'],
    ['/profile', '/dashboard'],
    ['/shop', '/profile'],
    ['/avatar', '/profile'],
    ['/legion', '/profile'],
    ['/cup', '/profile'],
    ['/coins', '/shop'],
    ['/cards', '/profile'],
    ['/leaderboard', '/dashboard'],
    ['/learn/openings', '/learn'],
    ['/learn/openings/italian', '/learn/openings'],
    ['/tournaments/7/register', '/tournaments/7'],
    ['/play/live/abc', '/play'],
    ['/dashboard/analysis', '/dashboard'],
  ])('%s goes back to %s', (path, parent) => {
    expect(isTabRoot(path)).toBe(false);
    expect(parentRoute(path)).toBe(parent);
  });

  it('board/chat workspaces are whole-segment matches', () => {
    expect(isWorkspaceRoute('/database')).toBe(true);
    expect(isWorkspaceRoute('/play/live/x')).toBe(true);
    expect(isWorkspaceRoute('/games')).toBe(false);
    expect(isWorkspaceRoute('/puzzles-x')).toBe(false);
    expect(isWorkspaceRoute('/settings')).toBe(false);
  });

  it('every title key exists in en, ru and kz', () => {
    const paths = [...TAB_ROOTS, '/games/puzzlerush', '/games/tug-of-war', '/games/wheel', '/puzzle', '/database',
      '/editor', '/analyze', '/opponent', '/review', '/settings', '/profile', '/leaderboard', '/shop', '/avatar',
      '/legion', '/cup', '/coins', '/cards', '/tournaments', '/dashboard/analysis'];
    for (const path of paths) {
      const key = screenTitleKey(path);
      expect(key, path).toBeTruthy();
      for (const [locale, messages] of [['en', en], ['ru', ru], ['kz', kz]] as const) {
        const value = key!.split('.').reduce<unknown>((node, k) => (node as Record<string, unknown>)?.[k], messages);
        expect(typeof value, `${locale} ${key}`).toBe('string');
      }
    }
  });

  it('detail screens use their own h1 as the title', () => {
    expect(screenTitleKey('/learn/openings')).toBeNull();
    expect(screenTitleKey('/tournaments/7')).toBeNull();
  });
});
