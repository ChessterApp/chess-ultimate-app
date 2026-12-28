/**
 * Shared subscription-tier resolution for the coach proxies.
 *
 * Every coach proxy (`chat`, `tool`, `live-token`, `voice-usage`, `analysis`,
 * `analysis/stream`) resolves the
 * caller's tier server-side through THIS one helper and forwards it to Hermes as
 * the `x-subscription-tier` header, so tier logic lives in exactly one place.
 *
 * A verified Chess Empire coach (`role = 'coach'` on a verified, unexpired
 * `chess_empire` link) always gets the `pro` tier, whatever their personal plan
 * — every CE coach is unlimited (Alex, 2026-12-09). Users with an active `vip` personal subscription (`subscriptions.plan_type`,
 * granted manually by ops) get the `pro` tier — Hermes pairs it with
 * `VOICE_MINUTES_PRO=unlimited` for unrestricted coaching. A student with a
 * verified Chess Empire branch link who also has any other active personal plan
 * gets `school_plus` (Hermes: 30 voice min a month + 120 text-chat min an Almaty
 * day; every app feature unlimited — Alex, 2026-12-14); any other active
 * personal plan keeps the default tier. Without a personal plan, a CE student
 * gets the `school` tier (Hermes: 15 voice min + 300 text-chat min a month; the
 * backend caps Puzzle Rush/Tug of War at 3 starts a day —
 * backend/services/game_tickets.py mirrors this rule, a paid plan lifts it).
 * Everyone else gets the env `COACH_DEFAULT_TIER` (default `'free'`) so ops can
 * flip behavior without a code change. Mapping paid Whop plans to tiers slots in here later (see the
 * TODO), without touching any of the callers.
 *
 * IMPORTANT: never initialize a Supabase (or any other) client at module scope.
 * Standalone mode evaluates module bodies eagerly and a module-level client init
 * crashes the route (this is why `api/subscription/status` was stubbed). Any
 * client must be lazily constructed inside the function.
 */

import { getPersonalSubscription } from '@/lib/personal-subscription';
import { getVerifiedMembersForUser } from '@/lib/chess-empire-member';

export type SubscriptionTier = 'free' | 'premium' | 'pro' | 'school' | 'school_plus';

/** Tiers ops may set as `COACH_DEFAULT_TIER`; `school`/`school_plus` are only ever resolved from a branch link. */
const VALID_TIERS: readonly SubscriptionTier[] = ['free', 'premium', 'pro'];

/** Manually granted plan that unlocks the top coach tier. */
const VIP_PLAN = 'vip';

/** Read + validate the ops-configurable default tier from env. */
function defaultTier(): SubscriptionTier {
  const raw = (process.env.COACH_DEFAULT_TIER || 'free').trim().toLowerCase();
  return (VALID_TIERS as readonly string[]).includes(raw)
    ? (raw as SubscriptionTier)
    : 'free';
}

/**
 * The user's verified (unexpired) Chess Empire branch link — `chess_empire`
 * source, not an online trial: `coach` when any such link is a coach row,
 * `student` for any other, null without one. A failed lookup is null.
 */
async function schoolLink(userId: string): Promise<'coach' | 'student' | null> {
  try {
    const members = (await getVerifiedMembersForUser(userId)).filter(
      (m) => m.source === 'chess_empire',
    );
    if (members.some((m) => m.role === 'coach')) return 'coach';
    return members.length ? 'student' : null;
  } catch (err) {
    console.error('[subscription-tier] school link lookup failed', err);
    return null;
  }
}

/**
 * Resolve a Clerk user's subscription tier. Always returns a valid tier and
 * never throws — on any failure it falls back to the configured default so a
 * lookup outage never blocks the coach.
 *
 * @param userId Clerk user id.
 */
export async function resolveUserTier(
  userId: string,
): Promise<SubscriptionTier> {
  const now = Date.now();
  const kept = tierCache.get(userId);
  if (kept && kept.until > now) return kept.tier;
  try {
    // getPersonalSubscription constructs its Supabase client lazily. A failed
    // lookup (after its own retry) counts as no plan for this call only — the
    // tier is not kept, so the next call asks again.
    let lookupFailed = false;
    const [sub, link] = await Promise.all([
      getPersonalSubscription(userId).catch((err) => {
        console.error('[subscription-tier] personal subscription lookup failed', err);
        lookupFailed = true;
        return { active: false, plan: null };
      }),
      schoolLink(userId),
    ]);
    // TODO(billing): map paid Whop plans to tiers once billing tiers are defined.
    let tier: SubscriptionTier;
    if (link === 'coach') tier = 'pro';
    else if (sub.active && sub.plan?.toLowerCase() === VIP_PLAN) tier = 'pro';
    else if (sub.active) tier = link === 'student' ? 'school_plus' : defaultTier();
    else tier = link === 'student' ? 'school' : defaultTier();
    if (lookupFailed) return tier;
    if (tierCache.size >= TIER_CACHE_MAX) tierCache.clear();
    tierCache.set(userId, { tier, until: now + TIER_TTL_MS });
    return tier;
  } catch {
    return 'free';
  }
}

/**
 * The tier of a user, kept for a minute in this server instance (20.11): every step of a voice turn — the words
 * heard, each sentence read aloud, the chat — asked Supabase again before going to Hermes, a round trip each on
 * the voice's critical path. The coach's access is kept the same way (coach-access.ts, ALLOWED_TTL_MS); a plan
 * granted meanwhile shows within the minute. A failed lookup is not kept.
 */
const TIER_TTL_MS = 60_000;
const TIER_CACHE_MAX = 5_000;
const tierCache = new Map<string, { tier: SubscriptionTier; until: number }>();

/** Tests only: forget every kept tier. */
export function resetTierCache(): void {
  tierCache.clear();
}
