/**
 * Personal (individual) Whop subscription lookup.
 *
 * The single source of truth for "does this Clerk user have their own active
 * paid plan" — independent of any Chess Empire school link. Reads the
 * `subscriptions` table that the Whop webhook upserts (see
 * `src/app/api/whop/webhook/route.ts`, keyed `whop_membership_id`, linked to a
 * user via `clerk_user_id`).
 *
 * Used by:
 *  - `GET /api/subscription/status` (the client-facing premium check), and
 *  - the access layer's restriction override (`access-membership.ts`): a frozen
 *    or expired school membership is overridden to full access when the user
 *    pays for their own plan.
 *
 * The Supabase admin client is initialized lazily inside each call (via the
 * `supabaseAdmin` proxy) so importing this module is side-effect free — the old
 * status route was stubbed precisely because a module-level Supabase init
 * crashed in standalone mode.
 */
import 'server-only';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { isSubscriptionActive } from '@/lib/subscription-status';

export interface PersonalSubscription {
  active: boolean;
  plan: string | null;
  status: string;
  currentPeriodEnd: string | null;
}

const INACTIVE: PersonalSubscription = {
  active: false,
  plan: null,
  status: 'none',
  currentPeriodEnd: null,
};

/**
 * Thrown when the subscriptions table could not be read even after a retry —
 * "we don't know", which callers must never confuse with "no subscription".
 */
export class PersonalSubscriptionLookupError extends Error {
  constructor(cause: unknown) {
    super('personal subscription lookup failed', { cause });
    this.name = 'PersonalSubscriptionLookupError';
  }
}

async function readNewestRow(clerkUserId: string) {
  const { data, error } = await supabaseAdmin
    .from('subscriptions')
    .select('plan_type, status, current_period_end')
    .eq('clerk_user_id', clerkUserId)
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data;
}

/**
 * Resolve the caller's personal subscription. Returns `{active:false, ...
 * status:'none'}` when there is no user, no row, the row is inactive, or its
 * billing period has elapsed. A failed read is retried once; if it fails again
 * this throws `PersonalSubscriptionLookupError` so each caller decides what an
 * unknown answer means (the status route answers 5xx, a paused member stays
 * restricted, nothing caches it).
 */
export async function getPersonalSubscription(
  clerkUserId: string | null | undefined,
): Promise<PersonalSubscription> {
  if (!clerkUserId) return INACTIVE;

  let data;
  try {
    data = await readNewestRow(clerkUserId);
  } catch (first) {
    console.warn('[personal-subscription] lookup failed, retrying', first);
    try {
      data = await readNewestRow(clerkUserId);
    } catch (err) {
      console.error('[personal-subscription] lookup failed', err);
      throw new PersonalSubscriptionLookupError(err);
    }
  }
  if (!data) return INACTIVE;

  const status = (data.status as string | null) || 'none';
  const currentPeriodEnd = (data.current_period_end as string | null) ?? null;

  const active = isSubscriptionActive(status, currentPeriodEnd);

  if (!active) {
    return { active: false, plan: null, status, currentPeriodEnd };
  }
  return {
    active: true,
    plan: (data.plan_type as string | null) ?? null,
    status,
    currentPeriodEnd,
  };
}
