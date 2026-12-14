import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createFakeSupabase, signedRequest, TEST_SECRET } from './whop-v1-test-utils';

const db = vi.hoisted(() => ({ current: null as ReturnType<typeof createFakeSupabase> | null }));
const getUserList = vi.hoisted(() => vi.fn());

vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: { from: (name: string) => db.current!.client.from(name) },
}));
vi.mock('@/lib/access-cache', () => ({ invalidateAccessCache: vi.fn() }));
vi.mock('@clerk/nextjs/server', () => ({
  clerkClient: async () => ({ users: { getUserList } }),
}));

import { POST } from '../route';

const AIZHAN_CLERK = 'user_3JSadjyxr8JrqLEZOoKKaGPGMqQ';
const AIZHAN_MEM = 'mem_qUeGdCl8cIF5Y3';
const YEARLY = 'plan_U4dKEGLY0rEzs';

const subs = () => db.current!.tables.subscriptions ?? [];
const events = () => db.current!.tables.subscription_events ?? [];

async function send(body: Record<string, unknown>) {
  const res = await POST(signedRequest(body) as never);
  return { status: res.status, json: await res.json() };
}

function membership(type: string, data: Record<string, unknown>) {
  return { id: 'msg_1', api_version: 'v1', type, data };
}

describe('Whop v1 webhook — individual subscriptions', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    db.current = createFakeSupabase();
    getUserList.mockReset().mockResolvedValue({ data: [] });
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('WHOP_WEBHOOK_SECRET', TEST_SECRET);
    vi.stubEnv('WHOP_API_KEY', '');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('membership.activated with metadata creates a linked row and logs the event', async () => {
    const r = await send(
      membership('membership.activated', {
        id: 'mem_new',
        status: 'active',
        plan: { id: YEARLY },
        user: { id: 'user_whop_1' },
        metadata: { clerk_user_id: 'user_clerk_1' },
      }),
    );
    expect(r.status).toBe(200);
    expect(subs()).toHaveLength(1);
    expect(subs()[0]).toMatchObject({
      whop_membership_id: 'mem_new',
      clerk_user_id: 'user_clerk_1',
      whop_user_id: 'user_whop_1',
      plan_id: YEARLY,
      plan_type: 'yearly',
      status: 'active',
    });
    expect(events()).toHaveLength(1);
    expect(events()[0]).toMatchObject({
      subscription_id: subs()[0].id,
      event_type: 'membership.activated',
    });
    expect(getUserList).not.toHaveBeenCalled();
  });

  it('renewal membership.updated without a clerk id keeps the existing link (Aizhan)', async () => {
    db.current!.tables.subscriptions = [
      {
        id: '9fd6b390',
        clerk_user_id: AIZHAN_CLERK,
        whop_membership_id: AIZHAN_MEM,
        plan_id: YEARLY,
        plan_type: 'yearly',
        status: 'active',
      },
    ];
    const r = await send(
      membership('membership.updated', {
        id: AIZHAN_MEM,
        status: 'active',
        variant_id: YEARLY,
        user: { id: 'user_whop_aizhan' },
        metadata: {},
      }),
    );
    expect(r.status).toBe(200);
    expect(subs()).toHaveLength(1);
    expect(subs()[0].clerk_user_id).toBe(AIZHAN_CLERK);
    expect(subs()[0].status).toBe('active');
    expect(events()[0]).toMatchObject({ subscription_id: '9fd6b390', event_type: 'membership.updated' });
    expect(getUserList).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('never writes clerk_user_id over an existing link, even if metadata disagrees', async () => {
    db.current!.tables.subscriptions = [
      { id: 'sub_1', clerk_user_id: AIZHAN_CLERK, whop_membership_id: AIZHAN_MEM, plan_id: YEARLY, status: 'active' },
    ];
    await send(
      membership('membership.updated', {
        id: AIZHAN_MEM,
        status: 'active',
        metadata: { clerk_user_id: 'user_someone_else' },
      }),
    );
    expect(subs()[0].clerk_user_id).toBe(AIZHAN_CLERK);
  });

  it('links an existing "unknown" row once a clerk id resolves', async () => {
    db.current!.tables.subscriptions = [
      { id: 'sub_1', clerk_user_id: 'unknown', whop_membership_id: 'mem_x', plan_id: YEARLY, status: 'active' },
    ];
    await send(
      membership('membership.updated', { id: 'mem_x', status: 'active', metadata: { clerk_user_id: 'user_fixed' } }),
    );
    expect(subs()).toHaveLength(1);
    expect(subs()[0].clerk_user_id).toBe('user_fixed');
  });

  it('falls back to the Whop user email → Clerk user', async () => {
    getUserList.mockResolvedValue({ data: [{ id: 'user_by_email' }] });
    await send(
      membership('membership.activated', {
        id: 'mem_email',
        status: 'active',
        plan: { id: YEARLY },
        user: { id: 'user_whop_2', email: 'kid@example.com' },
      }),
    );
    expect(getUserList).toHaveBeenCalledWith({ emailAddress: ['kid@example.com'], limit: 2 });
    expect(subs()[0]).toMatchObject({ whop_membership_id: 'mem_email', clerk_user_id: 'user_by_email' });
  });

  it('fetches the email from the Whop API when the event has none', async () => {
    vi.stubEnv('WHOP_API_KEY', 'whop_key');
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ id: 'mber_1', user: { email: 'parent@example.com' } }), { status: 200 }),
    );
    getUserList.mockResolvedValue({ data: [{ id: 'user_from_api' }] });
    await send(
      membership('membership.activated', {
        id: 'mem_api',
        status: 'active',
        plan: { id: YEARLY },
        member: { id: 'mber_1' },
        user: { id: 'user_whop_3' },
      }),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.whop.com/api/v1/members/mber_1',
      { headers: { Authorization: 'Bearer whop_key' } },
    );
    expect(getUserList).toHaveBeenCalledWith({ emailAddress: ['parent@example.com'], limit: 2 });
    expect(subs()[0].clerk_user_id).toBe('user_from_api');
  });

  it('does not guess when the email matches several Clerk users', async () => {
    getUserList.mockResolvedValue({ data: [{ id: 'a' }, { id: 'b' }] });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await send(membership('membership.activated', { id: 'mem_amb', status: 'active', user: { email: 'x@example.com' } }));
    expect(subs()).toHaveLength(0);
  });

  it('maps Whop "canceled" to canceled and stamps canceled_at', async () => {
    db.current!.tables.subscriptions = [
      { id: 'sub_1', clerk_user_id: 'user_c', whop_membership_id: 'mem_c', plan_id: YEARLY, status: 'active' },
    ];
    await send(membership('membership.deactivated', { id: 'mem_c', status: 'canceled' }));
    expect(subs()[0].status).toBe('canceled');
    expect(subs()[0].canceled_at).toEqual(expect.any(String));
  });

  it('maps a deactivation without a status to expired', async () => {
    db.current!.tables.subscriptions = [
      { id: 'sub_1', clerk_user_id: 'user_c', whop_membership_id: 'mem_c', plan_id: YEARLY, status: 'active' },
    ];
    await send(membership('membership.deactivated', { id: 'mem_c' }));
    expect(subs()[0].status).toBe('expired');
  });

  it('an unlinkable event writes no row but is still logged, loudly', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const r = await send(
      membership('membership.activated', { id: 'mem_orphan', status: 'active', plan: { id: YEARLY }, user: { id: 'user_whop_9' } }),
    );
    expect(r.status).toBe(200);
    expect(r.json.linked).toBe(false);
    expect(subs()).toHaveLength(0);
    expect(events()).toHaveLength(1);
    expect(events()[0]).toMatchObject({ subscription_id: null, event_type: 'membership.activated' });
    expect(err.mock.calls.some((c) => c.includes('mem_orphan'))).toBe(true);
  });

  it('payment.succeeded reads membership, plan and checkout metadata from the payment', async () => {
    await send({
      id: 'msg_pay',
      type: 'payment.succeeded',
      data: {
        id: 'pay_rrOXhaF5E1VuXx',
        status: 'paid',
        plan: { id: YEARLY },
        membership: { id: 'mem_paid', status: 'active' },
        user: { id: 'user_whop_4' },
        metadata: { clerk_user_id: 'user_payer' },
      },
    });
    expect(subs()[0]).toMatchObject({
      whop_membership_id: 'mem_paid',
      clerk_user_id: 'user_payer',
      plan_type: 'yearly',
      status: 'active',
    });
  });

  it('reads clerk_user_id from checkout_configuration metadata', async () => {
    await send(
      membership('membership.activated', {
        id: 'mem_cc',
        status: 'active',
        checkout_configuration: { id: 'ch_1', metadata: { clerk_user_id: 'user_cc' } },
      }),
    );
    expect(subs()[0].clerk_user_id).toBe('user_cc');
  });

  it('a returning subscriber reuses their row instead of duplicating clerk_user_id', async () => {
    db.current!.tables.subscriptions = [
      { id: 'sub_old', clerk_user_id: 'user_back', whop_membership_id: 'mem_old', plan_id: 'plan_2PeIExuNwZt4h', status: 'expired' },
    ];
    await send(
      membership('membership.activated', {
        id: 'mem_new2',
        status: 'active',
        plan: { id: YEARLY },
        metadata: { clerk_user_id: 'user_back' },
      }),
    );
    expect(subs()).toHaveLength(1);
    expect(subs()[0]).toMatchObject({ id: 'sub_old', whop_membership_id: 'mem_new2', status: 'active', plan_type: 'yearly' });
  });

  it('a deactivation of an unrecorded membership leaves the user\'s current row alone', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    db.current!.tables.subscriptions = [
      { id: 'sub_cur', clerk_user_id: 'user_cur', whop_membership_id: 'mem_cur', plan_id: YEARLY, status: 'active' },
    ];
    await send(
      membership('membership.deactivated', { id: 'mem_stray', status: 'expired', metadata: { clerk_user_id: 'user_cur' } }),
    );
    expect(subs()[0]).toMatchObject({ whop_membership_id: 'mem_cur', status: 'active' });
    expect(events()[0]).toMatchObject({ event_type: 'membership.deactivated', subscription_id: null });
  });

  it('maps plan ids from the NEXT_PUBLIC_WHOP_*_PLAN env vars', async () => {
    vi.stubEnv('NEXT_PUBLIC_WHOP_MONTHLY_PLAN', 'plan_env_monthly');
    await send(
      membership('membership.activated', {
        id: 'mem_env',
        status: 'active',
        plan: { id: 'plan_env_monthly' },
        metadata: { clerk_user_id: 'user_env' },
      }),
    );
    expect(subs()[0].plan_type).toBe('monthly');
  });

  it('logs and 200s unknown event types', async () => {
    const r = await send({ id: 'msg_u', type: 'entry.created', data: { id: 'entry_1' } });
    expect(r.status).toBe(200);
    expect(r.json.ignored).toBe('entry.created');
    expect(events()[0]).toMatchObject({ event_type: 'entry.created', subscription_id: null });
    expect(subs()).toHaveLength(0);
  });

  it('a subscription_events failure does not 500 the webhook', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    db.current!.failInserts.add('subscription_events');
    const r = await send(
      membership('membership.activated', { id: 'mem_ok', status: 'active', metadata: { clerk_user_id: 'user_ok' } }),
    );
    expect(r.status).toBe(200);
    expect(subs()[0].clerk_user_id).toBe('user_ok');
  });
});

describe('Whop v1 webhook — signature handling', () => {
  const body = membership('membership.activated', { id: 'mem_sig', metadata: { clerk_user_id: 'u' } });

  beforeEach(() => {
    db.current = createFakeSupabase();
    vi.stubEnv('WHOP_WEBHOOK_SECRET', TEST_SECRET);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('tampered body → 401, nothing written', async () => {
    const res = await POST(signedRequest(body, { tamper: true }) as never);
    expect(res.status).toBe(401);
    expect(db.current!.tables.subscriptions ?? []).toHaveLength(0);
    expect(db.current!.tables.subscription_events ?? []).toHaveLength(0);
  });

  it('stale timestamp → 401', async () => {
    const stale = Math.floor(Date.now() / 1000) - 10 * 60;
    const res = await POST(signedRequest(body, { timestamp: stale }) as never);
    expect(res.status).toBe(401);
  });

  it('missing webhook headers → 401', async () => {
    const res = await POST(
      new Request('http://localhost/api/whop/webhook', { method: 'POST', body: JSON.stringify(body) }) as never,
    );
    expect(res.status).toBe(401);
  });

  it('legacy x-whop-signature (hex HMAC of body) → 401', async () => {
    const raw = JSON.stringify(body);
    const { createHmac } = await import('crypto');
    const res = await POST(
      new Request('http://localhost/api/whop/webhook', {
        method: 'POST',
        headers: { 'x-whop-signature': createHmac('sha256', TEST_SECRET).update(raw).digest('hex') },
        body: raw,
      }) as never,
    );
    expect(res.status).toBe(401);
  });

  it('missing secret → 500 webhook_not_configured', async () => {
    vi.stubEnv('WHOP_WEBHOOK_SECRET', '');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await POST(signedRequest(body) as never);
    expect(res.status).toBe(500);
    expect((await res.json()).error).toBe('webhook_not_configured');
  });
});
