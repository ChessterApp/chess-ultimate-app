/**
 * Nav speed P4 — shared standings cache + its invalidation points, the admin
 * proxies dropping the org's tags only on success, and the per-user cached
 * membership read in resolveStudent (GET routes) vs the fresh one (mutations).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { nextCacheStore } from '../../../../test/next-cache-model';

vi.mock('next/cache', async () => (await import('../../../../test/next-cache-model')).nextCacheModel);

const db = vi.hoisted(() => ({ calls: {} as Record<string, number> }));
vi.mock('@/lib/supabase-admin', () => {
  const q: Record<string, unknown> = {};
  for (const m of ['select', 'eq', 'in', 'order', 'maybeSingle']) q[m] = () => q;
  q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(ok);
  return {
    supabaseAdmin: {
      from: (t: string) => {
        db.calls[t] = (db.calls[t] ?? 0) + 1;
        return q;
      },
    },
  };
});
vi.mock('@/lib/chess-empire-client', () => ({ getStudentBranches: async () => new Map() }));

const authState = vi.hoisted(() => ({ userId: 'user_a' as string | null }));
vi.mock('@clerk/nextjs/server', () => ({ auth: async () => ({ userId: authState.userId }) }));
vi.mock('@/lib/org-from-headers', () => ({ loadOrgFromHeaders: async () => ({ id: 'org-1' }) }));
const member = vi.hoisted(() => ({ calls: 0, state: {} as Record<string, string> }));
vi.mock('@/lib/chess-empire-member', () => ({
  getMembershipState: async ({ clerkUserId }: { clerkUserId: string }) => {
    member.calls++;
    const state = member.state[clerkUserId] ?? 'no_link';
    return { state, studentId: state === 'verified' ? `stu-${clerkUserId}` : null };
  },
  getMembershipStateForUser: async () => ({ state: 'no_link' }),
}));

import { buildCurrentStandingsCached } from '../standings-store';
import { invalidateGamificationOrg, invalidateGamificationStandings } from '../cache-tags';
import { resolveStudent } from '../resolve-student';
import { invalidateAccessCache } from '@/lib/access-cache';
import { PUT as putRanks } from '@/app/api/admin/organizations/[orgId]/gamification/ranks/route';

beforeEach(() => {
  nextCacheStore.clear();
  db.calls = {};
  member.calls = 0;
  member.state = { user_a: 'verified', user_b: 'verified' };
  authState.userId = 'user_a';
});
afterEach(() => vi.unstubAllGlobals());

describe('buildCurrentStandingsCached', () => {
  it('hit per org; dropped by ledger and admin invalidation', async () => {
    await buildCurrentStandingsCached('org-1');
    await buildCurrentStandingsCached('org-1');
    expect(db.calls.seasons).toBe(1);
    await buildCurrentStandingsCached('org-2');
    expect(db.calls.seasons).toBe(2);
    invalidateGamificationStandings('org-1');
    await buildCurrentStandingsCached('org-1');
    expect(db.calls.seasons).toBe(3);
    invalidateGamificationOrg('org-1');
    await buildCurrentStandingsCached('org-1');
    expect(db.calls.seasons).toBe(4);
  });
});

describe('admin proxy invalidation', () => {
  const req = () =>
    new Request('http://x', { method: 'PUT', body: JSON.stringify({ ranks: [] }) }) as never;
  const ctx = { params: Promise.resolve({ orgId: 'org-1' }) };

  it('a successful ranks save drops the org’s cached reads', async () => {
    await buildCurrentStandingsCached('org-1');
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })));
    expect((await putRanks(req(), ctx)).status).toBe(200);
    await buildCurrentStandingsCached('org-1');
    expect(db.calls.seasons).toBe(2);
  });

  it('a rejected save leaves the cache alone', async () => {
    await buildCurrentStandingsCached('org-1');
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 403 })));
    expect((await putRanks(req(), ctx)).status).toBe(403);
    await buildCurrentStandingsCached('org-1');
    expect(db.calls.seasons).toBe(1);
  });
});

describe('resolveStudent membership read', () => {
  it('cached: one lookup per user across requests, users isolated', async () => {
    const a1 = await resolveStudent({ cached: true });
    const a2 = await resolveStudent({ cached: true });
    expect(member.calls).toBe(1);
    expect(a1).toEqual(a2);
    authState.userId = 'user_b';
    const b = await resolveStudent({ cached: true });
    expect(member.calls).toBe(2);
    expect(b.ok && b.studentId).toBe('stu-user_b');
  });

  it('a link change (access invalidation) is seen on the next cached read', async () => {
    await resolveStudent({ cached: true });
    member.state.user_a = 'frozen';
    invalidateAccessCache('user_a');
    const r = await resolveStudent({ cached: true });
    expect(r).toMatchObject({ ok: false, status: 403 });
  });

  it('default (mutations) always reads fresh', async () => {
    await resolveStudent({ cached: true });
    member.state.user_a = 'frozen';
    expect(await resolveStudent()).toMatchObject({ ok: false, status: 403 });
    expect(member.calls).toBe(2);
  });
});
