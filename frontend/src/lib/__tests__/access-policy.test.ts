/**
 * Unit tests for the pure access-policy module: state → policy mapping and
 * route matching for every membership state.
 */
import { describe, it, expect } from 'vitest';
import {
  getAccessPolicy,
  isRouteAllowed,
  featureKeyForPath,
  LOCKED_FEATURES,
  ALLOWED_RESTRICTED_ROUTES,
} from '../access-policy';
import type { MembershipState } from '../chess-empire-member';

describe('getAccessPolicy', () => {
  it('frozen → restricted, upgrade path /upgrade/continue', () => {
    const p = getAccessPolicy('frozen');
    expect(p.mode).toBe('restricted');
    expect(p.reason).toBe('frozen');
    expect(p.upgradePath).toBe('/upgrade/continue');
    expect(p.allowedRoutes).toEqual([...ALLOWED_RESTRICTED_ROUTES]);
  });

  it('expired → restricted, upgrade path /upgrade/expired', () => {
    const p = getAccessPolicy('expired');
    expect(p.mode).toBe('restricted');
    expect(p.reason).toBe('expired');
    expect(p.upgradePath).toBe('/upgrade/expired');
  });

  it.each<MembershipState | null | undefined>([
    'no_link',
    'verified',
    'pending_confirm',
    null,
    undefined,
  ])('%s → full access', (state) => {
    const p = getAccessPolicy(state);
    expect(p.mode).toBe('full');
    expect(p.reason).toBeNull();
  });
});

describe('getAccessPolicy — personal-subscription override', () => {
  it('frozen + active sub → full access (override lifts restriction)', () => {
    const p = getAccessPolicy('frozen', true);
    expect(p.mode).toBe('full');
    expect(p.reason).toBeNull();
  });

  it('frozen + no sub → restricted', () => {
    const p = getAccessPolicy('frozen', false);
    expect(p.mode).toBe('restricted');
    expect(p.reason).toBe('frozen');
  });

  it('expired + active sub → full access', () => {
    const p = getAccessPolicy('expired', true);
    expect(p.mode).toBe('full');
    expect(p.reason).toBeNull();
  });

  it('expired + no sub → restricted', () => {
    const p = getAccessPolicy('expired', false);
    expect(p.mode).toBe('restricted');
    expect(p.reason).toBe('expired');
  });

  it('verified + no sub → full access (override irrelevant)', () => {
    const p = getAccessPolicy('verified', false);
    expect(p.mode).toBe('full');
  });

  it('override never adds a restriction to a non-restricted state', () => {
    for (const state of ['verified', 'no_link', 'pending_confirm'] as const) {
      expect(getAccessPolicy(state, true).mode).toBe('full');
      expect(getAccessPolicy(state, false).mode).toBe('full');
    }
  });
});

describe('isRouteAllowed', () => {
  const restricted = getAccessPolicy('frozen');
  const full = getAccessPolicy('verified');

  it('full access allows any route', () => {
    for (const path of ['/play', '/coach', '/database', '/anything']) {
      expect(isRouteAllowed(full, path)).toBe(true);
    }
  });

  it('restricted allows only the paused screen, upgrade and sign-in/up', () => {
    for (const path of ['/paused', '/upgrade', '/sign-in', '/sign-up']) {
      expect(isRouteAllowed(restricted, path)).toBe(true);
    }
  });

  it('restricted keeps account deletion and the legal pages open', () => {
    for (const policy of [restricted, getAccessPolicy('expired')]) {
      for (const path of ['/delete-account', '/privacy', '/terms']) {
        expect(isRouteAllowed(policy, path)).toBe(true);
      }
    }
  });

  it('restricted allows nested allowed routes (prefix match)', () => {
    expect(isRouteAllowed(restricted, '/upgrade/expired')).toBe(true);
    expect(isRouteAllowed(restricted, '/sign-in/factor-one')).toBe(true);
  });

  it('restricted pauses every other page, home and Learn included', () => {
    for (const path of ['/', '/dashboard', '/learn', '/learn/openings/italian', '/settings',
      '/profile', '/leaderboard', '/shop', '/games/puzzlerush', '/games/tug-of-war']) {
      expect(isRouteAllowed(restricted, path)).toBe(false);
    }
    expect(isRouteAllowed(getAccessPolicy('expired'), '/dashboard')).toBe(false);
  });

  it('restricted blocks locked features', () => {
    for (const path of Object.keys(LOCKED_FEATURES)) {
      expect(isRouteAllowed(restricted, path)).toBe(false);
    }
    expect(isRouteAllowed(restricted, '/games/wheel')).toBe(false);
  });

  it('does not allow a route that merely shares a name prefix', () => {
    // `/upgraded` must NOT be treated as under `/upgrade`.
    expect(isRouteAllowed(restricted, '/upgraded')).toBe(false);
  });
});

describe('featureKeyForPath', () => {
  it('maps locked routes to their feature key', () => {
    expect(featureKeyForPath('/play')).toBe('play');
    expect(featureKeyForPath('/coach')).toBe('coach');
    expect(featureKeyForPath('/database')).toBe('database');
    expect(featureKeyForPath('/puzzle')).toBe('puzzles');
    expect(featureKeyForPath('/games')).toBe('games');
    expect(featureKeyForPath('/editor')).toBe('editor');
  });

  it('matches nested locked routes', () => {
    expect(featureKeyForPath('/games/tug-of-war')).toBe('games');
  });

  it('returns null for allowed / unknown routes', () => {
    expect(featureKeyForPath('/learn')).toBeNull();
    expect(featureKeyForPath('/dashboard')).toBeNull();
  });
});
