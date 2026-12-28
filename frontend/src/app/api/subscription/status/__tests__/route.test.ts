/**
 * GET /api/subscription/status answers 200 only for a real answer: clients
 * cache it and show the paywall for `active:false`, so an unauthenticated call
 * (401) or a failed lookup (5xx) must never look like "no subscription".
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const authMock = vi.fn();
vi.mock('@clerk/nextjs/server', () => ({ auth: () => authMock() }));

const getPersonalSubscription = vi.fn();
vi.mock('@/lib/personal-subscription', () => ({
  getPersonalSubscription: (...a: unknown[]) => getPersonalSubscription(...a),
}));

import { GET } from '../route';

beforeEach(() => {
  vi.clearAllMocks();
  authMock.mockResolvedValue({ userId: 'user_1' });
});

describe('GET /api/subscription/status', () => {
  it('401 when there is no session', async () => {
    authMock.mockResolvedValue({ userId: null });
    const res = await GET();
    expect(res.status).toBe(401);
    expect(await res.json()).not.toHaveProperty('active');
    expect(getPersonalSubscription).not.toHaveBeenCalled();
  });

  it('401 when auth() throws', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    authMock.mockRejectedValue(new Error('kid mismatch'));
    expect((await GET()).status).toBe(401);
  });

  it('503 when the lookup fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    getPersonalSubscription.mockRejectedValue(new Error('lookup failed'));
    const res = await GET();
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: 'lookup_failed' });
  });

  it('200 active for an active plan', async () => {
    getPersonalSubscription.mockResolvedValue({
      active: true, plan: 'vip', status: 'active', currentPeriodEnd: '2027-01-01T00:00:00Z',
    });
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      active: true, plan: 'vip', status: 'active', currentPeriodEnd: '2027-01-01T00:00:00Z',
    });
    expect(getPersonalSubscription).toHaveBeenCalledWith('user_1');
  });

  it('200 inactive when there is no plan', async () => {
    getPersonalSubscription.mockResolvedValue({
      active: false, plan: null, status: 'none', currentPeriodEnd: null,
    });
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ active: false, plan: null, status: 'none' });
  });
});
