/**
 * The per-user access cache behind the layout guards (Nav speed P3): allowed,
 * denied, expired-membership-after-TTL, user switch, invalidation, and that a
 * failed lookup is never cached. `next/cache` is replaced by a small in-memory
 * model of `unstable_cache` that — like the real one — keeps serving a stale
 * entry while it revalidates in the background.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('server-only', () => ({}));

const store = new Map<string, { value: unknown; at: number; tags: string[]; ttl: number }>();
vi.mock('next/cache', () => ({
  unstable_cache:
    (fn: () => Promise<unknown>, keyParts: string[], opts: { revalidate: number; tags: string[] }) =>
    async () => {
      const key = JSON.stringify(keyParts);
      const entry = store.get(key);
      const save = (value: unknown) =>
        store.set(key, { value, at: Date.now(), tags: opts.tags, ttl: opts.revalidate });
      if (entry) {
        // Stale-while-revalidate, as in Next's implementation.
        if (Date.now() - entry.at > entry.ttl * 1000) void fn().then(save, () => {});
        return entry.value;
      }
      const value = await fn();
      save(value);
      return value;
    },
  revalidateTag: (tag: string) => {
    for (const [key, entry] of store) if (entry.tags.includes(tag)) store.delete(key);
  },
}));

let currentUser: string | null = 'user_a';
vi.mock('@clerk/nextjs/server', () => ({
  auth: async () => ({ userId: currentUser }),
}));

const memberStates: Record<string, string> = {};
const memberLookup = vi.fn(async (userId: string) => {
  const state = memberStates[userId];
  if (state === 'boom') throw new Error('supabase down');
  return { state: state ?? 'no_link' };
});
vi.mock('@/lib/chess-empire-member', () => ({
  getMembershipStateForUser: (userId: string) => memberLookup(userId),
}));

const subLookup = vi.fn(async () => ({ active: false }));
vi.mock('@/lib/personal-subscription', () => ({
  getPersonalSubscription: () => subLookup(),
}));

const redirectMock = vi.fn();
vi.mock('next/navigation', () => ({
  redirect: (url: string) => redirectMock(url),
}));

import {
  personalSubActiveOrFalse,
  resolveAccessPolicy,
  resolveMembershipContext,
} from '../access-membership';
import { invalidateAccessCache, ACCESS_CACHE_TTL_S } from '../access-cache';
import { requireAccess } from '../require-access';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-30T12:00:00Z'));
  store.clear();
  memberLookup.mockClear();
  subLookup.mockClear();
  redirectMock.mockClear();
  for (const k of Object.keys(memberStates)) delete memberStates[k];
  currentUser = 'user_a';
});

afterEach(() => {
  vi.useRealTimers();
});

describe('per-user access cache', () => {
  it('allowed: a verified member passes and the second nav skips the lookup', async () => {
    memberStates.user_a = 'verified';
    await requireAccess('/play');
    await requireAccess('/coach');
    expect(redirectMock).not.toHaveBeenCalled();
    expect(memberLookup).toHaveBeenCalledTimes(1);
  });

  it('denied: a frozen member is redirected every time and never cached', async () => {
    memberStates.user_a = 'frozen';
    await requireAccess('/play');
    await requireAccess('/play');
    expect(redirectMock).toHaveBeenCalledTimes(2);
    expect(redirectMock).toHaveBeenCalledWith('/paused');
    expect(memberLookup).toHaveBeenCalledTimes(2);
  });

  it('thaw written anywhere (e.g. the hourly reconcile) applies on the very next request', async () => {
    memberStates.user_a = 'frozen';
    expect((await resolveAccessPolicy()).mode).toBe('restricted');
    memberStates.user_a = 'verified'; // no invalidate call, no clock change
    expect((await resolveAccessPolicy()).mode).toBe('full');
  });

  it('expired membership is denied once the TTL elapses (stale entry never served)', async () => {
    memberStates.user_a = 'verified';
    expect((await resolveAccessPolicy()).mode).toBe('full');

    memberStates.user_a = 'expired';
    vi.advanceTimersByTime((ACCESS_CACHE_TTL_S - 1) * 1000);
    expect((await resolveAccessPolicy()).mode).toBe('full');

    vi.advanceTimersByTime(2000);
    const policy = await resolveAccessPolicy();
    expect(policy.mode).toBe('restricted');
  });

  it('user switch: never serves one user the other user’s answer', async () => {
    memberStates.user_a = 'verified';
    memberStates.user_b = 'frozen';
    expect((await resolveAccessPolicy()).mode).toBe('full');
    currentUser = 'user_b';
    expect((await resolveAccessPolicy()).mode).toBe('restricted');
    currentUser = 'user_a';
    expect((await resolveAccessPolicy()).mode).toBe('full');
    expect(memberLookup.mock.calls.map((c) => c[0])).toEqual(['user_a', 'user_b']);
  });

  it('invalidateAccessCache(user) forces a fresh read for that user only', async () => {
    memberStates.user_a = 'verified';
    memberStates.user_b = 'verified';
    await resolveAccessPolicy();
    currentUser = 'user_b';
    await resolveAccessPolicy();

    memberStates.user_a = 'frozen';
    invalidateAccessCache('user_a');
    currentUser = 'user_a';
    expect((await resolveAccessPolicy()).mode).toBe('restricted');
    currentUser = 'user_b';
    await resolveAccessPolicy();
    expect(memberLookup).toHaveBeenCalledTimes(3);
  });

  it('invalidateAccessCache() without a user drops every entry', async () => {
    memberStates.user_a = 'verified';
    await resolveAccessPolicy();
    memberStates.user_a = 'frozen';
    invalidateAccessCache();
    expect((await resolveAccessPolicy()).mode).toBe('restricted');
  });

  it('fresh: true bypasses the cache', async () => {
    memberStates.user_a = 'verified';
    await resolveAccessPolicy();
    memberStates.user_a = 'frozen';
    expect((await resolveAccessPolicy({ fresh: true })).mode).toBe('restricted');
  });

  it('a failed lookup resolves to full access and is not cached', async () => {
    memberStates.user_a = 'boom';
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await resolveMembershipContext()).state).toBeNull();
    memberStates.user_a = 'frozen';
    expect((await resolveMembershipContext()).state).toBe('frozen');
  });

  it('caches the personal-subscription override with the membership', async () => {
    memberStates.user_a = 'frozen';
    subLookup.mockResolvedValue({ active: true });
    expect(await resolveMembershipContext()).toEqual({ state: 'frozen', personalSubActive: true });
    await resolveMembershipContext();
    expect(subLookup).toHaveBeenCalledTimes(1);
  });

  it('a paused member whose subscription lookup fails stays restricted and is not cached', async () => {
    memberStates.user_a = 'expired';
    subLookup.mockRejectedValue(new Error('subscriptions read failed twice'));
    for (const fresh of [false, true]) {
      const policy = await resolveAccessPolicy({ fresh });
      expect(policy.mode).toBe('restricted');
      expect(policy.reason).toBe('expired');
    }
    await requireAccess('/play');
    expect(redirectMock).toHaveBeenCalledWith('/paused');
    // Never cached: the lookup recovering lifts the pause on the next request.
    subLookup.mockResolvedValue({ active: true });
    expect((await resolveAccessPolicy()).mode).toBe('full');
  });

  it('personalSubActiveOrFalse: the plan when known, false when the lookup fails', async () => {
    subLookup.mockResolvedValueOnce({ active: true });
    expect(await personalSubActiveOrFalse('user_a')).toBe(true);
    subLookup.mockRejectedValueOnce(new Error('lookup failed'));
    expect(await personalSubActiveOrFalse('user_a')).toBe(false);
  });

  it('signed-out callers get full access without touching the cache', async () => {
    currentUser = null;
    expect(await resolveMembershipContext()).toEqual({ state: null, personalSubActive: false });
    expect(memberLookup).not.toHaveBeenCalled();
    expect(store.size).toBe(0);
  });
});
