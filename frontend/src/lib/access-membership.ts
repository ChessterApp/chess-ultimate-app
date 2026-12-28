/**
 * Shared server-side resolver for the signed-in user's membership state, used
 * by the access layer (root-layout `MembershipProvider` + the `requireAccess`
 * route guard). Wraps `getMembershipStateForUser` — the same by-user lookup the
 * `/api/chess-empire/link/status` route uses — and is deliberately tolerant:
 * unauthenticated / non-member users and any lookup error resolve to `null`
 * (full access), so the access layer never blocks the app on a transient
 * failure.
 */
import 'server-only';
import { auth } from '@clerk/nextjs/server';
import {
  getMembershipState,
  getMembershipStateForUser,
  type MembershipState,
  type MembershipStateResult,
} from '@/lib/chess-empire-member';
import { getAccessPolicy, type AccessPolicy } from '@/lib/access-policy';
import { getPersonalSubscription } from '@/lib/personal-subscription';
import { cachedPerUser } from '@/lib/access-cache';

export async function resolveMembershipState(): Promise<MembershipState | null> {
  try {
    const { userId } = await auth();
    if (!userId) return null;
    const membership = await getMembershipStateForUser(userId);
    return membership.state;
  } catch (err) {
    console.error('[access] membership resolve failed', err);
    return null;
  }
}

export interface MembershipContext {
  state: MembershipState | null;
  /** True when the user has an active personal Whop subscription. */
  personalSubActive: boolean;
}

async function loadMembershipContext(userId: string): Promise<MembershipContext> {
  const membership = await getMembershipStateForUser(userId);
  const state = membership.state;
  if (state !== 'frozen' && state !== 'expired') {
    return { state, personalSubActive: false };
  }
  return { state, personalSubActive: await personalSubActiveOrFalse(userId) };
}

/**
 * Whether a paused member's personal subscription lifts the pause. A lookup
 * that fails even after its retry is "no override": the member stays
 * restricted (never more permissive than the link) and, being paused, is not
 * cached — the next request asks again.
 */
export async function personalSubActiveOrFalse(userId: string): Promise<boolean> {
  try {
    return (await getPersonalSubscription(userId)).active;
  } catch {
    return false;
  }
}

const isPausedState = (state: MembershipState | null) =>
  state === 'frozen' || state === 'expired';

/** A paused member's context is never cached, so a thaw applies on their next request. */
const loadCachedMembershipContext = cachedPerUser(
  'membership-context',
  loadMembershipContext,
  (ctx) => !isPausedState(ctx.state) || ctx.personalSubActive,
);

/**
 * Org-scoped membership row state through the per-user access cache (≤60 s,
 * dropped by the same invalidation points as the layout guards; a paused
 * state is never cached). For READ
 * paths only (dashboard routing, gamification GETs); mutations keep the fresh
 * `getMembershipState`. A failed lookup throws and is never cached.
 */
export function getMembershipStateCached(
  orgId: string,
  userId: string,
): Promise<MembershipStateResult> {
  return cachedPerUser(
    `membership-state:${orgId}`,
    (uid) => getMembershipState({ orgId, clerkUserId: uid }),
    (result) => !isPausedState(result.state),
  )(userId);
}

export interface ResolveOptions {
  /**
   * Skip the cross-request access cache. API guards that hand out paid value
   * (coach, explorer) pass this so a just-revoked membership is denied at once.
   */
  fresh?: boolean;
}

/**
 * Resolve the signed-in user's membership state AND whether they hold an active
 * personal subscription — the two inputs the access policy needs. The personal
 * subscription is only looked up when the state is actually restricted
 * (`frozen`/`expired`): for everyone else the override is irrelevant, so we skip
 * the extra Supabase round-trip. Page guards read through the per-user access
 * cache (`access-cache.ts`, ≤60 s). Best-effort throughout — any failure
 * resolves to full access, and a failure is never cached.
 */
export async function resolveMembershipContext(
  { fresh = false }: ResolveOptions = {},
): Promise<MembershipContext> {
  try {
    const { userId } = await auth();
    if (!userId) return { state: null, personalSubActive: false };
    return fresh
      ? await loadMembershipContext(userId)
      : await loadCachedMembershipContext(userId);
  } catch (err) {
    console.error('[access] membership context resolve failed', err);
    return { state: null, personalSubActive: false };
  }
}

/**
 * Resolve the caller's effective access policy, applying the personal-
 * subscription override. This is the server-side entry point shared by the
 * route guard, the Learn ceiling resolver and the API guard.
 */
export async function resolveAccessPolicy(
  options: ResolveOptions = {},
): Promise<AccessPolicy> {
  const { state, personalSubActive } = await resolveMembershipContext(options);
  return getAccessPolicy(state, personalSubActive);
}
