import { NextResponse } from 'next/server';
import { auth } from '@clerk/nextjs/server';
import { getPersonalSubscription } from '@/lib/personal-subscription';

/**
 * GET /api/subscription/status — the client-facing premium check.
 *
 * Reports the caller's personal (individual) Whop subscription, resolved from
 * the `subscriptions` table via `getPersonalSubscription`. The Supabase client
 * is initialized lazily inside the helper, so this route no longer risks the
 * module-level init crash that forced the previous "everyone is premium" stub.
 *
 * Only a real answer is a 200 — clients cache it and show the paywall for
 * `active:false`, so "unknown" must never look like "free":
 *  - Not authenticated → 401 { error:'not_authenticated' }
 *  - Lookup failed     → 503 { error:'lookup_failed' }
 *  - Active row        → 200 { active:true, plan, status, currentPeriodEnd }
 *  - No row / inactive → 200 { active:false, plan:null, status:'none' }
 */
export async function GET() {
  let userId: string | null;
  try {
    userId = (await auth()).userId ?? null;
  } catch (err) {
    console.error('[Subscription Status] auth() threw', err);
    userId = null;
  }
  if (!userId) {
    return NextResponse.json({ error: 'not_authenticated' }, { status: 401 });
  }

  try {
    const sub = await getPersonalSubscription(userId);
    if (sub.active) {
      return NextResponse.json({
        active: true,
        plan: sub.plan,
        status: sub.status,
        currentPeriodEnd: sub.currentPeriodEnd,
      });
    }
    return NextResponse.json({ active: false, plan: null, status: 'none' });
  } catch (err: unknown) {
    console.error('[Subscription Status] lookup failed', err);
    return NextResponse.json({ error: 'lookup_failed' }, { status: 503 });
  }
}
