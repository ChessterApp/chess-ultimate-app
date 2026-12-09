/**
 * School access across a freeze/thaw driven through the real
 * POST /api/chess-empire/sync/freeze-thaw route: a frozen student is refused by
 * the coach API guard and paused by the page guard; the very next request after
 * the thaw is allowed (no clock change, no sleep) and resolves the `school`
 * tier. One in-memory "world" stands in for both Supabase projects (CE
 * `students` + Chesster `organization_members`); `next/cache` is a small
 * tag-aware model of `unstable_cache`.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';

const store = new Map<string, { value: unknown; tags: string[] }>();
vi.mock('next/cache', () => ({
  unstable_cache:
    (fn: () => Promise<unknown>, keyParts: string[], opts: { tags: string[] }) =>
    async () => {
      const key = JSON.stringify(keyParts);
      const hit = store.get(key);
      if (hit) return hit.value;
      const value = await fn();
      store.set(key, { value, tags: opts.tags });
      return value;
    },
  revalidateTag: (tag: string) => {
    for (const [key, entry] of store) if (entry.tags.includes(tag)) store.delete(key);
  },
}));

const clerkOrgs = { createOrganizationMembership: vi.fn(), deleteOrganizationMembership: vi.fn() };
vi.mock('@clerk/nextjs/server', () => ({
  auth: async () => ({ userId: 'user_1' }),
  clerkClient: async () => ({ organizations: clerkOrgs }),
}));

vi.mock('@/lib/personal-subscription', () => ({
  getPersonalSubscription: async () => ({ active: false, plan: null, status: 'none', currentPeriodEnd: null }),
}));

const world = {
  ceStatus: 'frozen',
  member: {
    id: 'm1',
    organization_id: 'org1',
    user_id: 'user_1',
    external_student_id: 'stu-1',
    external_source: 'chess_empire',
    link_status: 'frozen',
    role: 'student',
    relationship: 'self',
    access_expires_at: null as string | null,
    organizations: { clerk_org_id: 'org_clerk' },
  },
};

/** One fake Supabase client: CE `students`, Chesster member reads and writes. */
function fakeClient() {
  return {
    from(table: string) {
      let patch: Record<string, unknown> | null = null;
      const rows = () => (table === 'organization_members' ? [{ ...world.member }] : []);
      const chain: Record<string, unknown> = {
        select: () => chain,
        eq: () => chain,
        in: () => chain,
        order: () => chain,
        limit: () => chain,
        update: (p: Record<string, unknown>) => {
          patch = p;
          return chain;
        },
        maybeSingle: async () => ({
          data: table === 'students' ? { status: world.ceStatus } : { ...world.member },
          error: null,
        }),
        single: async () => {
          if (patch) Object.assign(world.member, patch);
          return { data: { ...world.member }, error: null };
        },
        then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
          Promise.resolve({ data: rows(), error: null }).then(resolve, reject),
      };
      return chain;
    },
  };
}
vi.mock('@supabase/supabase-js', () => ({ createClient: () => fakeClient() }));

import { POST } from '../route';
import { __setAdminClientFactoryForTests } from '@/lib/chess-empire-admin';
import { requireApiAccess } from '@/lib/require-api-access';
import { resolveAccessPolicy } from '@/lib/access-membership';
import { resetTierCache, resolveUserTier } from '@/lib/subscription-tier';

function ceEvent(status: 'active' | 'frozen') {
  world.ceStatus = status;
  return POST(
    new NextRequest('https://chesster.io/api/chess-empire/sync/freeze-thaw', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer svc-token' },
      body: JSON.stringify({ external_student_id: 'stu-1', status }),
    }),
  );
}

beforeEach(() => {
  process.env.CE_SYNC_SERVICE_TOKEN = 'svc-token';
  process.env.CHESS_EMPIRE_SUPABASE_URL = 'https://ce.example';
  process.env.CHESS_EMPIRE_SERVICE_KEY = 'ce-key';
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://chesster.example';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'svc-key';
  delete process.env.COACH_DEFAULT_TIER;
  __setAdminClientFactoryForTests(() => fakeClient() as never);
  store.clear();
  resetTierCache();
  world.member.link_status = 'frozen';
  world.ceStatus = 'frozen';
});

describe('freeze-thaw route → access on the next request', () => {
  it('a frozen student is refused by the coach guard and paused everywhere', async () => {
    const denied = await requireApiAccess();
    expect(denied?.status).toBe(403);
    expect(await denied?.json()).toMatchObject({ error: 'MEMBERSHIP_RESTRICTED', reason: 'frozen' });
    expect((await resolveAccessPolicy()).mode).toBe('restricted');
  });

  it('thaw: the very next coach and page request is allowed, on the school tier', async () => {
    // Warm the page guard while frozen, as a student sitting on the paused screen would.
    expect((await resolveAccessPolicy()).mode).toBe('restricted');
    expect((await requireApiAccess())?.status).toBe(403);

    const res = await ceEvent('active');
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, action: 'thaw', linkStatus: 'verified' });

    expect(await requireApiAccess()).toBeNull();
    expect((await resolveAccessPolicy()).mode).toBe('full');
    expect(await resolveUserTier('user_1')).toBe('school');
  });

  it('freeze: the very next page request is paused (cache busted), then thaw restores it', async () => {
    world.member.link_status = 'verified';
    expect((await resolveAccessPolicy()).mode).toBe('full'); // cached as allowed

    expect((await ceEvent('frozen')).status).toBe(200);
    expect(world.member.link_status).toBe('frozen');
    expect((await resolveAccessPolicy()).mode).toBe('restricted');
    expect((await requireApiAccess())?.status).toBe(403);

    expect((await ceEvent('active')).status).toBe(200);
    expect((await resolveAccessPolicy()).mode).toBe('full');
  });
});
