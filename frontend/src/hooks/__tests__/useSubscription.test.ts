/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';

// ─── Mocks ───────────────────────────────

// Feature flag — default to legacy mode
let mockLocalFirstSubscription = false;
vi.mock('@/lib/feature-flags', () => ({
  get LOCAL_FIRST_SUBSCRIPTION() { return mockLocalFirstSubscription; },
}));

const mockIsLoaded = vi.fn().mockReturnValue(true);
const mockIsSignedIn = vi.fn().mockReturnValue(true);
const mockUserId = vi.fn().mockReturnValue('user-123');
vi.mock('@clerk/nextjs', () => ({
  useAuth: () => ({
    isLoaded: mockIsLoaded(),
    isSignedIn: mockIsSignedIn(),
    userId: mockUserId(),
  }),
}));

// Mock useQuery from @powersync/react
const mockQueryResult = vi.fn().mockReturnValue({
  data: undefined,
  isLoading: false,
  error: undefined,
});
vi.mock('@powersync/react', () => ({
  useQuery: () => mockQueryResult(),
}));

// Mock fetch for legacy mode
const mockFetchResponse = vi.fn();
global.fetch = vi.fn().mockImplementation(() =>
  Promise.resolve({
    ok: true,
    json: () => Promise.resolve(mockFetchResponse()),
  })
) as any;

import { useSubscriptionFetch, SUBSCRIPTION_RETRY_DELAYS_MS } from '../useSubscription';
import { __resetQueryCacheForTests } from '@/lib/cache/queryCache';

// ─── Tests ───────────────────────────────

describe('useSubscription', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockLocalFirstSubscription = false;
    mockIsLoaded.mockReturnValue(true);
    mockIsSignedIn.mockReturnValue(true);
    mockUserId.mockReturnValue('user-123');
  });

  describe('legacy mode (feature flag off)', () => {
    it('should start in loading state', () => {
      mockFetchResponse.mockReturnValue({ active: true, plan: 'pro' });
      const { result } = renderHook(() => useSubscriptionFetch());
      expect(result.current.loading).toBe(true);
    });

    it('should fetch subscription status', async () => {
      mockFetchResponse.mockReturnValue({
        active: true,
        plan: 'pro',
        status: 'active',
        trialEnd: null,
      });

      const { result } = renderHook(() => useSubscriptionFetch());

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      expect(result.current.active).toBe(true);
      expect(result.current.plan).toBe('pro');
      expect(result.current.status).toBe('active');
    });

    it('should return inactive when not signed in', async () => {
      mockIsSignedIn.mockReturnValue(false);

      const { result } = renderHook(() => useSubscriptionFetch());

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      expect(result.current.active).toBe(false);
      expect(result.current.plan).toBeNull();
    });

    // A failed check is retried, then reported as an error — never as "free"
    // (see 'legacy mode — failed checks' below).
    it('should handle fetch errors without reporting inactive', async () => {
      (global.fetch as any).mockImplementationOnce(() => Promise.reject(new Error('Network error')));

      const { result } = renderHook(() => useSubscriptionFetch());
      await act(async () => {});

      expect(result.current.loading).toBe(true);
      expect(result.current.error).toBeFalsy();
    });
  });

  describe('legacy mode — Clerk load race (paywall flash, 2026-10-14)', () => {
    it('stays loading while Clerk has not loaded', async () => {
      mockIsLoaded.mockReturnValue(false);
      mockIsSignedIn.mockReturnValue(undefined);
      mockUserId.mockReturnValue(undefined);

      const { result } = renderHook(() => useSubscriptionFetch());
      await act(async () => {});

      expect(result.current.loading).toBe(true);
      expect(global.fetch).not.toHaveBeenCalled();
    });

    it('never reports "loaded, inactive" between Clerk loading and the status answer', async () => {
      mockIsLoaded.mockReturnValue(false);
      mockIsSignedIn.mockReturnValue(undefined);
      mockUserId.mockReturnValue(undefined);

      let resolveStatus: (v: unknown) => void = () => {};
      (global.fetch as any).mockImplementationOnce(
        () => new Promise((resolve) => {
          resolveStatus = resolve;
        }),
      );

      const seen: Array<{ loading: boolean; active: boolean }> = [];
      const { result, rerender } = renderHook(() => {
        const s = useSubscriptionFetch();
        seen.push({ loading: s.loading, active: s.active });
        return s;
      });
      await act(async () => {});

      // Clerk finishes loading: signed in as a premium user.
      mockIsLoaded.mockReturnValue(true);
      mockIsSignedIn.mockReturnValue(true);
      mockUserId.mockReturnValue('user-123');
      rerender();
      expect(result.current.loading).toBe(true);

      await act(async () => {
        resolveStatus({ ok: true, json: () => Promise.resolve({ active: true, plan: 'pro', status: 'active' }) });
      });

      await waitFor(() => expect(result.current.active).toBe(true));
      // The paywall shows on { loading: false, active: false } — no render may see that.
      expect(seen.some((s) => !s.loading && !s.active)).toBe(false);
    });

    it('goes back to loading when the user changes, until the new status answers', async () => {
      mockFetchResponse.mockReturnValue({ active: true, plan: 'pro' });
      const { result, rerender } = renderHook(() => useSubscriptionFetch());
      await waitFor(() => expect(result.current.active).toBe(true));

      (global.fetch as any).mockImplementationOnce(() => new Promise(() => {}));
      mockUserId.mockReturnValue('user-456');
      rerender();

      expect(result.current.loading).toBe(true);
    });
  });

  describe('PowerSync mode (feature flag on)', () => {
    beforeEach(() => {
      mockLocalFirstSubscription = true;
      mockFetchResponse.mockReturnValue({ active: false, plan: null, status: 'none' });
    });

    // Regression (2026-12-02): before PowerSync connects, useQuery returns
    // `isLoading:false` + "PowerSync not configured" and no rows, which came
    // out as "loaded, inactive" — premium users got the paywall sheet.
    it('defers to the server while PowerSync has no row yet (premium user)', async () => {
      mockQueryResult.mockReturnValue({
        data: [],
        isLoading: false,
        error: new Error('PowerSync not configured.'),
      });
      mockFetchResponse.mockReturnValue({ active: true, plan: 'manual', status: 'active' });

      const { result } = renderHook(() => useSubscriptionFetch());
      expect(result.current).toMatchObject({ loading: true, active: false });
      await waitFor(() => expect(result.current.loading).toBe(false));
      expect(result.current.active).toBe(true);
      expect(result.current.plan).toBe('manual');
    });

    it('should return loading when PowerSync not ready', () => {
      mockQueryResult.mockReturnValue({
        data: undefined,
        isLoading: true,
        error: undefined,
      });

      const { result } = renderHook(() => useSubscriptionFetch());
      expect(result.current.loading).toBe(true);
    });

    it('should return data from live query', () => {
      mockQueryResult.mockReturnValue({
        data: [{
          id: 'sub-1',
          plan_type: 'pro',
          status: 'active',
          trial_end: null,
          current_period_end: '2999-01-01T00:00:00Z',
        }],
        isLoading: false,
        error: undefined,
      });

      const { result } = renderHook(() => useSubscriptionFetch());
      expect(result.current.loading).toBe(false);
      expect(result.current.active).toBe(true);
      expect(result.current.plan).toBe('pro');
      expect(result.current.status).toBe('active');
    });

    // Regression: the hook used to read a non-existent `active` column, so a
    // real synced row (which never has it) always came out inactive.
    it('treats a real synced row without an `active` column as active', () => {
      mockQueryResult.mockReturnValue({
        data: [{
          id: 'sub-1',
          clerk_user_id: 'user_1',
          plan_type: 'manual',
          status: 'active',
          trial_end: null,
          current_period_end: '2999-09-28T00:00:00Z',
        }],
        isLoading: false,
        error: undefined,
      });

      const { result } = renderHook(() => useSubscriptionFetch());
      expect(result.current.active).toBe(true);
      expect(result.current.plan).toBe('manual');
    });

    it('treats a row whose billing period has elapsed as inactive', async () => {
      mockQueryResult.mockReturnValue({
        data: [{
          id: 'sub-1',
          plan_type: 'pro',
          status: 'active',
          trial_end: null,
          current_period_end: '2000-01-01T00:00:00Z',
        }],
        isLoading: false,
        error: undefined,
      });

      const { result } = renderHook(() => useSubscriptionFetch());
      await waitFor(() => expect(result.current.loading).toBe(false));
      expect(result.current.active).toBe(false);
      expect(result.current.plan).toBeNull();
    });

    it('treats a canceled row as inactive', () => {
      mockQueryResult.mockReturnValue({
        data: [{ id: 'sub-1', plan_type: 'pro', status: 'canceled', trial_end: null, current_period_end: null }],
        isLoading: false,
        error: undefined,
      });

      const { result } = renderHook(() => useSubscriptionFetch());
      expect(result.current.active).toBe(false);
    });

    it('should return inactive when no row exists and the server agrees', async () => {
      mockQueryResult.mockReturnValue({
        data: [],
        isLoading: false,
        error: undefined,
      });

      const { result } = renderHook(() => useSubscriptionFetch());
      await waitFor(() => expect(result.current.loading).toBe(false));
      expect(result.current.active).toBe(false);
    });

    it('should return loading while Clerk has not loaded', () => {
      mockIsLoaded.mockReturnValue(false);
      mockUserId.mockReturnValue(undefined);
      mockQueryResult.mockReturnValue({ data: [], isLoading: false, error: undefined });

      const { result } = renderHook(() => useSubscriptionFetch());
      expect(result.current.loading).toBe(true);
    });

    it('should return inactive when not signed in', () => {
      mockUserId.mockReturnValue(undefined);

      const { result } = renderHook(() => useSubscriptionFetch());
      expect(result.current.loading).toBe(false);
      expect(result.current.active).toBe(false);
    });
  });
});

describe('useSubscription legacy mode — failed checks never show the paywall (VIP report, 2026-12-28)', () => {
  const defaultFetch = (global.fetch as any).getMockImplementation();
  const json = (body: unknown, status = 200) =>
    Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) });
  const ACTIVE = { active: true, plan: 'vip', status: 'active' };
  const FREE = { active: false, plan: null, status: 'none' };
  const TOTAL_RETRY_MS = SUBSCRIPTION_RETRY_DELAYS_MS.reduce((a, b) => a + b, 0);
  /** The paywall shows on exactly this state. */
  const paywalled = (s: { loading: boolean; active: boolean; error?: boolean }) =>
    !s.loading && !s.active && !s.error;

  const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

  function renderRecorded() {
    const seen: Array<{ loading: boolean; active: boolean; error?: boolean }> = [];
    const hook = renderHook(() => {
      const s = useSubscriptionFetch();
      seen.push({ loading: s.loading, active: s.active, error: s.error });
      return s;
    });
    return { ...hook, seen };
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-28T10:00:00Z'));
    __resetQueryCacheForTests();
    sessionStorage.clear();
    (global.fetch as any).mockClear();
    mockLocalFirstSubscription = false;
    mockIsLoaded.mockReturnValue(true);
    mockIsSignedIn.mockReturnValue(true);
    mockUserId.mockReturnValue('user-123');
  });

  afterEach(() => {
    vi.useRealTimers();
    (global.fetch as any).mockImplementation(defaultFetch);
  });

  it('retries a failed check with backoff while showing loading, then recovers', async () => {
    const fetchMock = global.fetch as any;
    fetchMock
      .mockImplementationOnce(() => json({ error: 'not_authenticated' }, 401))
      .mockImplementationOnce(() => json({ error: 'lookup_failed' }, 503))
      .mockImplementation(() => json(ACTIVE));

    const { result, seen } = renderRecorded();
    await advance(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.current.loading).toBe(true);

    await advance(SUBSCRIPTION_RETRY_DELAYS_MS[0]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.current.loading).toBe(true);

    await advance(SUBSCRIPTION_RETRY_DELAYS_MS[1]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(result.current).toMatchObject({ loading: false, active: true, plan: 'vip' });
    expect(seen.some(paywalled)).toBe(false);
  });

  it('retries are bounded: then "couldn\'t check" with Try again, never the paywall', async () => {
    const fetchMock = global.fetch as any;
    fetchMock.mockImplementation(() => json({ error: 'lookup_failed' }, 503));

    const { result, seen } = renderRecorded();
    await advance(0);
    await advance(TOTAL_RETRY_MS);
    expect(fetchMock).toHaveBeenCalledTimes(1 + SUBSCRIPTION_RETRY_DELAYS_MS.length);
    expect(result.current).toMatchObject({ loading: false, active: false, error: true });
    expect(typeof result.current.retry).toBe('function');

    // No more automatic checks once retries ran out.
    await advance(60_000);
    expect(fetchMock).toHaveBeenCalledTimes(1 + SUBSCRIPTION_RETRY_DELAYS_MS.length);
    expect(seen.some(paywalled)).toBe(false);

    // Try again → a real answer.
    fetchMock.mockImplementation(() => json(ACTIVE));
    await act(async () => { result.current.retry?.(); });
    await advance(0);
    expect(result.current).toMatchObject({ loading: false, active: true });
    expect(result.current.error).toBeFalsy();
  });

  it('a genuine free user still gets the paywall state', async () => {
    (global.fetch as any).mockImplementation(() => json(FREE));
    const { result } = renderRecorded();
    await advance(0);
    expect(result.current).toMatchObject({ loading: false, active: false });
    expect(result.current.error).toBeFalsy();
  });

  it('a known active answer survives a later failed check', async () => {
    const fetchMock = global.fetch as any;
    fetchMock.mockImplementation(() => json(ACTIVE));
    const first = renderRecorded();
    await advance(0);
    expect(first.result.current.active).toBe(true);
    first.unmount();

    vi.setSystemTime(Date.now() + 61_000); // stale → the next mount re-checks
    fetchMock.mockImplementation(() => json({ error: 'lookup_failed' }, 503));
    const second = renderRecorded();
    await advance(0);
    await advance(TOTAL_RETRY_MS);
    expect(fetchMock.mock.calls.length).toBeGreaterThan(1);
    expect(second.seen.every((s) => s.active)).toBe(true);
    expect(second.result.current).toMatchObject({ loading: false, active: true });
  });

  it('an already-stale cached "inactive" does not flash the paywall while it is refreshed', async () => {
    const fetchMock = global.fetch as any;
    fetchMock.mockImplementation(() => json(FREE));
    const first = renderRecorded();
    await advance(0);
    expect(paywalled(first.result.current)).toBe(true);
    first.unmount();

    // A minute later (they bought a plan meanwhile) the cached "inactive" is stale.
    vi.setSystemTime(Date.now() + 61_000);
    let answer: (v: unknown) => void = () => {};
    fetchMock.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    const second = renderRecorded();
    await advance(0);
    expect(second.result.current.loading).toBe(true);

    await act(async () => { answer(await json(ACTIVE)); });
    await advance(0);
    expect(second.result.current).toMatchObject({ loading: false, active: true });
    expect(second.seen.some(paywalled)).toBe(false);
  });

  it('a stale cached "inactive" whose refresh fails never shows the paywall', async () => {
    const fetchMock = global.fetch as any;
    fetchMock.mockImplementation(() => json(FREE));
    const first = renderRecorded();
    await advance(0);
    first.unmount();

    vi.setSystemTime(Date.now() + 61_000);
    fetchMock.mockImplementation(() => json({ error: 'lookup_failed' }, 503));
    const second = renderRecorded();
    await advance(0);
    await advance(TOTAL_RETRY_MS);
    expect(second.seen.some(paywalled)).toBe(false);
    expect(second.result.current.error).toBe(true);
  });
});

describe('subscriptionStatusQuery (Nav P4)', () => {
  it('persists, is fresh for a minute, and never caches a failed lookup', async () => {
    const { subscriptionStatusQuery } = await import('@/lib/cache/queries');
    const def = subscriptionStatusQuery<{ active: boolean }>();
    expect(def.persist).toBe(true);
    expect(def.staleTime).toBe(60_000);
    (global.fetch as any).mockImplementationOnce(() =>
      Promise.resolve({ ok: true, json: () => Promise.resolve({ active: false, plan: null, error: 'db down' }) }),
    );
    await expect(def.fetcher(async () => null)).rejects.toThrow('db down');
    (global.fetch as any).mockImplementationOnce(() => Promise.resolve({ ok: false, status: 500, json: () => Promise.resolve({}) }));
    await expect(def.fetcher(async () => null)).rejects.toThrow('500');
    (global.fetch as any).mockImplementationOnce(() =>
      Promise.resolve({ ok: true, json: () => Promise.resolve({ active: true, plan: 'pro' }) }),
    );
    await expect(def.fetcher(async () => null)).resolves.toEqual({ active: true, plan: 'pro' });
  });
});
