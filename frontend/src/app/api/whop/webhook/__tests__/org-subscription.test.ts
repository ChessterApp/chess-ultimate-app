import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { signedRequest, TEST_SECRET } from './whop-v1-test-utils';
import { computeOrgStatus, extractProratedAmount } from '../route';

// PRD §11.2 #8 — annual prorate / org-subscription webhook tests.

describe('computeOrgStatus', () => {
  it('returns suspended for membership.deactivated', () => {
    expect(computeOrgStatus('membership.deactivated', 'active')).toBe('suspended');
  });

  it('returns active for active/trialing/completed', () => {
    expect(computeOrgStatus('membership.updated', 'active')).toBe('active');
    expect(computeOrgStatus('membership.updated', 'trialing')).toBe('active');
    expect(computeOrgStatus('payment.succeeded', 'completed')).toBe('active');
  });

  it('returns suspended for unknown statuses', () => {
    expect(computeOrgStatus('membership.updated', 'paused')).toBe('suspended');
    expect(computeOrgStatus('membership.updated', undefined)).toBe('suspended');
  });
});

describe('extractProratedAmount', () => {
  it('reads prorated_next_charge_cents first', () => {
    const body = { data: { prorated_next_charge_cents: 1234 } };
    expect(extractProratedAmount(body)).toBe(1234);
  });

  it('falls back to next_billing_amount_cents', () => {
    const body = { data: { next_billing_amount_cents: 4321 } };
    expect(extractProratedAmount(body)).toBe(4321);
  });

  it('falls back to prorated_amount_cents', () => {
    const body = { data: { prorated_amount_cents: 999 } };
    expect(extractProratedAmount(body)).toBe(999);
  });

  it('returns null when no amount present', () => {
    expect(extractProratedAmount({ data: {} })).toBeNull();
    expect(extractProratedAmount({})).toBeNull();
  });

  it('coerces numeric strings', () => {
    expect(extractProratedAmount({ data: { next_billing_amount_cents: '4500' } })).toBe(4500);
  });

  it('ignores non-numeric junk', () => {
    expect(extractProratedAmount({ data: { next_billing_amount_cents: 'oops' } })).toBeNull();
  });
});

// ─── End-to-end webhook tests for subscription.updated + canceled ────────

const supabaseCalls: Record<string, unknown[]> = { upsert: [], update: [], insert: [] };

vi.mock('@/lib/supabase-admin', () => {
  const builder = {
    upsert: (row: unknown) => {
      supabaseCalls.upsert.push(row);
      return Promise.resolve({ error: null });
    },
    insert: (row: unknown) => {
      supabaseCalls.insert.push(row);
      return Promise.resolve({ error: null });
    },
    update: (patch: unknown) => {
      supabaseCalls.update.push(patch);
      return {
        eq: () => Promise.resolve({ error: null }),
      };
    },
  };
  return {
    supabaseAdmin: {
      from: () => builder,
    },
  };
});

describe('Whop v1 webhook — org membership.updated + deactivated', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    supabaseCalls.upsert.length = 0;
    supabaseCalls.update.length = 0;
    supabaseCalls.insert.length = 0;
    process.env.WHOP_WEBHOOK_SECRET = TEST_SECRET;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.env = { ...originalEnv };
  });

  it('records prorate amount on membership.updated', async () => {
    const { POST } = await import('../route');
    const body = {
      type: 'membership.updated',
      data: {
        id: 'mem_123',
        status: 'active',
        plan: { id: 'plan_pro_annual' },
        metadata: {
          kind: 'org_subscription',
          org_id: 'org_abc',
          tier: 'pro',
          billing_cycle: 'annual',
        },
        prorated_next_charge_cents: 24500,
      },
    };
    const res = await POST(signedRequest(body) as never);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.updated).toBe(true);
    expect(data.prorated_next_charge_cents).toBe(24500);
    const upserted = supabaseCalls.upsert[0] as Record<string, unknown>;
    expect(upserted.plan).toBe('pro');
    expect(upserted.billing_cycle).toBe('annual');
    expect(upserted.next_charge_amount_cents).toBe(24500);
    expect(upserted.whop_plan_id).toBe('plan_pro_annual');
    expect(supabaseCalls.insert).toContainEqual(
      expect.objectContaining({ event_type: 'membership.updated', subscription_id: null }),
    );
  });

  it('suspends the org on membership.deactivated (canceled)', async () => {
    const { POST } = await import('../route');
    const body = {
      type: 'membership.deactivated',
      data: {
        id: 'mem_456',
        status: 'canceled',
        plan: { id: 'plan_growth_monthly' },
        metadata: {
          kind: 'org_subscription',
          org_id: 'org_def',
          tier: 'growth',
          billing_cycle: 'monthly',
        },
      },
    };
    const res = await POST(signedRequest(body) as never);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.canceled).toBe(true);
    const upserted = supabaseCalls.upsert[0] as Record<string, unknown>;
    expect(upserted).toHaveProperty('canceled_at');
    const orgUpdate = supabaseCalls.update[0] as Record<string, unknown>;
    expect(orgUpdate.status).toBe('suspended');
  });
});
