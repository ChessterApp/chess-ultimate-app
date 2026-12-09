/**
 * Access policy for Chess Empire members in a restricted state.
 *
 * A `frozen` (school paused) or `expired` (online trial ended) membership is
 * fully paused: every page shows the "membership paused" screen (`/paused`,
 * rendered in place by `MembershipGate`), and only sign-in/sign-up, the paused
 * screen, the upgrade pages, account deletion and the legal pages stay open. A personal
 * subscription lifts the pause. This module is the single source of truth for
 * that policy — a pure, React-free module so both client (gate, nav locks) and
 * server (route guard) layers share the exact same rules.
 *
 * Route/feature data is derived from the nav arrays in
 * `src/components/ui/DesktopSidebar.tsx` and
 * `src/components/ui/BottomNavigation.tsx`.
 */
import type { MembershipState } from '@/lib/chess-empire-member';

export type AccessMode = 'full' | 'restricted';
export type RestrictionReason = 'frozen' | 'expired' | null;

export interface AccessPolicy {
  mode: AccessMode;
  reason: RestrictionReason;
  /** Where the primary upgrade CTA points for this restriction. */
  upgradePath: string;
  /** Route prefixes a restricted user may still open (prefix match). */
  allowedRoutes: string[];
}

/** The "membership paused" screen. */
export const PAUSED_PATH = '/paused';

/**
 * Routes a restricted member keeps: the paused screen, the upgrade funnel
 * (a personal plan lifts the pause), sign-in/sign-up, and the account-deletion
 * and legal pages (app stores require in-app deletion to stay reachable).
 * Prefix-matched, so `/upgrade/expired` and `/sign-in/factor-one` are allowed.
 */
export const ALLOWED_RESTRICTED_ROUTES = [
  PAUSED_PATH,
  '/upgrade',
  '/sign-in',
  '/sign-up',
  '/delete-account',
  '/privacy',
  '/terms',
] as const;

/**
 * Locked feature routes → feature key. The key names the feature in the lock
 * modal (i18n `access.feature.<key>`) and is echoed in the
 * `/dashboard?locked=<key>` redirect. Derived from the nav arrays: everything a
 * member sees that is NOT in `ALLOWED_RESTRICTED_ROUTES`.
 */
export const LOCKED_FEATURES: Record<string, string> = {
  '/play': 'play',
  '/coach': 'coach',
  '/database': 'database',
  '/puzzle': 'puzzles',
  '/games': 'games',
  '/editor': 'editor',
};

/** Full, unrestricted access — the default for everyone who isn't gated. */
const FULL_ACCESS: AccessPolicy = {
  mode: 'full',
  reason: null,
  upgradePath: '',
  allowedRoutes: [],
};

/**
 * Resolve the access policy for a membership state. Only `frozen`/`expired`
 * restrict; every other state (including null/undefined, `no_link`,
 * `verified`, `pending_confirm`) gets full access.
 *
 * `personalSubActive` is the personal-subscription override (Phase 3): a user
 * who pays for their own plan keeps full access even when their school link is
 * paused (`frozen`) or elapsed (`expired`). The override only lifts a
 * restriction — it never adds one — so it is a no-op for every non-restricted
 * state. The underlying `MembershipState` is left untouched; the override lives
 * purely at policy resolution.
 */
export function getAccessPolicy(
  state: MembershipState | null | undefined,
  personalSubActive = false,
): AccessPolicy {
  if (personalSubActive && (state === 'frozen' || state === 'expired')) {
    return FULL_ACCESS;
  }
  if (state === 'frozen') {
    return {
      mode: 'restricted',
      reason: 'frozen',
      upgradePath: '/upgrade/continue',
      allowedRoutes: [...ALLOWED_RESTRICTED_ROUTES],
    };
  }
  if (state === 'expired') {
    return {
      mode: 'restricted',
      reason: 'expired',
      upgradePath: '/upgrade/expired',
      allowedRoutes: [...ALLOWED_RESTRICTED_ROUTES],
    };
  }
  return FULL_ACCESS;
}

/** True when `pathname` sits under `prefix` (exact match or `<prefix>/...`). */
function matchesPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

/** Whether a restricted user may open `pathname`. Always true under full access. */
export function isRouteAllowed(policy: AccessPolicy, pathname: string): boolean {
  if (policy.mode === 'full') return true;
  return policy.allowedRoutes.some((route) => matchesPrefix(pathname, route));
}

/**
 * Feature key for a locked route (e.g. `/play` → `play`, `/games/wheel` →
 * `games`), or null if the path maps to no locked feature.
 */
export function featureKeyForPath(pathname: string): string | null {
  for (const [prefix, key] of Object.entries(LOCKED_FEATURES)) {
    if (matchesPrefix(pathname, prefix)) return key;
  }
  return null;
}
