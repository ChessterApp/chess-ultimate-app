'use client';

import { createContext, useContext } from 'react';
import { useAuth } from '@clerk/nextjs';
import { LOCAL_FIRST_SUBSCRIPTION } from '@/lib/feature-flags';
import { useQuery } from '@powersync/react';
import { isSubscriptionActive } from '@/lib/subscription-status';
import { subscriptionStatusQuery } from '@/lib/cache/queries';
import { useQueryDef } from '@/lib/cache/useCachedQuery';

interface SubscriptionStatusResponse {
  active?: boolean;
  plan?: string | null;
  status?: string | null;
  trialEnd?: string | null;
}

export interface SubscriptionState {
  loading: boolean;
  active: boolean;
  plan: string | null;
  status: string | null;
  trialEnd: string | null;
}

const SubscriptionContext = createContext<SubscriptionState>({
  loading: true,
  active: false,
  plan: null,
  status: null,
  trialEnd: null,
});

export function useSubscription() {
  return useContext(SubscriptionContext);
}

export { SubscriptionContext };

/**
 * PowerSync-backed subscription fetch.
 * Reads subscription status from local SQLite via @powersync/react useQuery.
 */
function useSubscriptionPowerSync(isLoaded: boolean | undefined, userId: string | undefined): SubscriptionState {
  const { data, isLoading } = useQuery(
    'SELECT * FROM subscriptions WHERE clerk_user_id = ? ORDER BY updated_at DESC LIMIT 1',
    [userId ?? ''],
  );

  if (!isLoaded) {
    return { loading: true, active: false, plan: null, status: null, trialEnd: null };
  }

  if (!userId) {
    return { loading: false, active: false, plan: null, status: null, trialEnd: null };
  }

  if (isLoading) {
    return { loading: true, active: false, plan: null, status: null, trialEnd: null };
  }

  const row = data?.[0] as {
    id: string;
    plan_type: string | null;
    status: string | null;
    trial_end: string | null;
    current_period_end: string | null;
  } | undefined;
  if (!row) {
    return { loading: false, active: false, plan: null, status: null, trialEnd: null };
  }

  const active = isSubscriptionActive(row.status, row.current_period_end);
  return {
    loading: false,
    active,
    // Same shape as /api/subscription/status: no plan for an inactive row.
    plan: active ? row.plan_type ?? null : null,
    status: row.status ?? null,
    trialEnd: row.trial_end ?? null,
  };
}

const LOADING: SubscriptionState = { loading: true, active: false, plan: null, status: null, trialEnd: null };
const INACTIVE: SubscriptionState = { loading: false, active: false, plan: null, status: null, trialEnd: null };

/**
 * Legacy fetch-based subscription fetch, through the client data cache
 * (`subscription/status`, invalidated on checkout return).
 *
 * Until Clerk has loaded, and until /api/subscription/status has answered for
 * the current user, it is `loading` — never "inactive", which would flash the
 * paywall at premium users (2026-10-14). Display only: access is enforced
 * server-side.
 */
function useSubscriptionLegacy(
  isLoaded: boolean | undefined,
  isSignedIn: boolean | undefined,
  userId: string | null | undefined,
): SubscriptionState {
  const signedIn = !!(isLoaded && isSignedIn && userId);
  const { data, error } = useQueryDef(
    signedIn ? subscriptionStatusQuery<SubscriptionStatusResponse>() : null,
  );

  if (!isLoaded) return LOADING;
  if (!signedIn) return INACTIVE;
  if (data) {
    return {
      loading: false,
      active: data.active || false,
      plan: data.plan || null,
      status: data.status || null,
      trialEnd: data.trialEnd || null,
    };
  }
  return error ? INACTIVE : LOADING;
}

export function useSubscriptionFetch(): SubscriptionState {
  const { isLoaded, isSignedIn, userId } = useAuth();
  const server = useSubscriptionLegacy(isLoaded, isSignedIn, userId);
  // Feature flag is a module-level constant, so hook order is stable across renders.
  if (LOCAL_FIRST_SUBSCRIPTION) {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    const local = useSubscriptionPowerSync(isLoaded, userId ?? undefined);
    // The local copy can only say "active". Before PowerSync has connected and
    // done its first sync (fresh browser, init failure) it has no row, which
    // looked like "free" and put premium users behind the paywall (2026-12-02).
    // So anything short of an active local row defers to the server's answer.
    return local.active ? local : server;
  }
  return server;
}
