'use client';

import { createContext, useCallback, useContext, useEffect, useState } from 'react';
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
  /**
   * The check failed and its automatic retries ran out: we don't know. Show
   * "couldn't check your subscription" with `retry`, never the paywall.
   */
  error?: boolean;
  /** Check again now (the "Try again" button). */
  retry?: () => void;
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

/** Waits before each automatic re-check of a failed lookup (bounded: then "Try again"). */
export const SUBSCRIPTION_RETRY_DELAYS_MS: readonly number[] = [1_000, 3_000, 9_000];

/**
 * Legacy fetch-based subscription fetch, through the client data cache
 * (`subscription/status`, invalidated on checkout return).
 *
 * Only a real answer can show the paywall (display only: access is enforced
 * server-side):
 *  - until Clerk has loaded and the route has answered for this user it is
 *    `loading` — never "inactive" (paywall flash at premium users, 2026-10-14);
 *  - a cached "inactive" that was already stale when this mounted (restored
 *    after a reload, or invalidated on checkout return) is `loading` while it
 *    is refreshed — it may predate a purchase;
 *  - a failed check (401 while the session settles, 5xx, network) is retried
 *    with backoff while showing `loading`, then becomes `error` with `retry`;
 *  - a known "active" answer stays active through a later failed check.
 */
function useSubscriptionLegacy(
  isLoaded: boolean | undefined,
  isSignedIn: boolean | undefined,
  userId: string | null | undefined,
): SubscriptionState {
  const signedIn = !!(isLoaded && isSignedIn && userId);
  const def = signedIn ? subscriptionStatusQuery<SubscriptionStatusResponse>() : null;
  const { data, error, isValidating, updatedAt, refetch } = useQueryDef(def);
  // Automatic re-checks used since the last good answer.
  const [retries, setRetries] = useState(0);
  // An answer already stale when this mounted (e.g. restored from
  // sessionStorage after a reload) waits for its refresh.
  const [mountedAt] = useState(() => Date.now());
  const failed = error !== undefined;

  // A good answer resets the budget for the next failure.
  const [wasFailed, setWasFailed] = useState(failed);
  if (wasFailed !== failed) {
    setWasFailed(failed);
    if (!failed) setRetries(0);
  }

  useEffect(() => {
    if (!signedIn || !failed || isValidating || retries >= SUBSCRIPTION_RETRY_DELAYS_MS.length) return;
    const timer = setTimeout(() => {
      setRetries((n) => n + 1);
      void refetch();
    }, SUBSCRIPTION_RETRY_DELAYS_MS[retries]);
    return () => clearTimeout(timer);
  }, [signedIn, failed, isValidating, retries, refetch]);

  const retry = useCallback(() => {
    setRetries(0);
    void refetch();
  }, [refetch]);

  if (!isLoaded) return LOADING;
  if (!signedIn) return INACTIVE;
  if (data?.active) {
    return {
      loading: false,
      active: true,
      plan: data.plan || null,
      status: data.status || null,
      trialEnd: data.trialEnd || null,
    };
  }
  if (failed) {
    return retries < SUBSCRIPTION_RETRY_DELAYS_MS.length || isValidating
      ? LOADING
      : { ...INACTIVE, error: true, retry };
  }
  if (!data) return LOADING;
  const stale = updatedAt === 0 || mountedAt - updatedAt >= (def?.staleTime ?? 0);
  if (stale) return LOADING;
  return {
    loading: false,
    active: false,
    plan: data.plan || null,
    status: data.status || null,
    trialEnd: data.trialEnd || null,
  };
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
