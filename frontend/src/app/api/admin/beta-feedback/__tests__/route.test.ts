/**
 * /api/admin/beta-feedback — super-admin (2FA) list + status change.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const state: { userId: string | null; role: string; twoFactor: boolean } = {
  userId: 'admin_1',
  role: 'super_admin',
  twoFactor: true,
};
const filters: Array<[string, unknown]> = [];
const updates: Array<{ patch: unknown; id: unknown }> = [];

vi.mock('@clerk/nextjs/server', () => ({
  auth: async () => ({ userId: state.userId }),
  currentUser: async () => ({ publicMetadata: { platform_role: state.role }, twoFactorEnabled: state.twoFactor }),
}));

const rows = [
  { id: 'f1', type: 'bug', status: 'new', screenshot_paths: ['f1/1.png', 'f1/2.png'] },
  { id: 'f2', type: 'idea', status: 'new', screenshot_paths: [] },
];

vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from: () => {
      const q = {
        select: () => q,
        order: () => q,
        limit: () => q,
        eq: (col: string, val: unknown) => {
          filters.push([col, val]);
          return q;
        },
        then: (resolve: (v: unknown) => unknown) => resolve({ data: rows, error: null }),
        update: (patch: unknown) => ({
          eq: async (_c: string, id: unknown) => {
            updates.push({ patch, id });
            return { error: null };
          },
        }),
      };
      return q;
    },
    storage: {
      from: () => ({
        createSignedUrls: async (paths: string[], seconds: number) => ({
          data: paths.map((p) => ({ path: p, signedUrl: `https://signed/${p}?ttl=${seconds}` })),
          error: null,
        }),
      }),
    },
  },
}));

import { GET, PATCH } from '../route';

beforeEach(() => {
  state.userId = 'admin_1';
  state.role = 'super_admin';
  state.twoFactor = true;
  filters.length = 0;
  updates.length = 0;
});

describe('/api/admin/beta-feedback', () => {
  it('denies non super-admins and admins without 2FA', async () => {
    state.userId = null;
    expect((await GET(new NextRequest('http://localhost/api/admin/beta-feedback'))).status).toBe(401);
    state.userId = 'user_1';
    state.role = 'user';
    expect((await GET(new NextRequest('http://localhost/api/admin/beta-feedback'))).status).toBe(403);
    state.role = 'super_admin';
    state.twoFactor = false;
    expect((await GET(new NextRequest('http://localhost/api/admin/beta-feedback'))).status).toBe(403);
  });

  it('lists feedback with filters and short-lived signed screenshot URLs', async () => {
    const res = await GET(new NextRequest('http://localhost/api/admin/beta-feedback?status=new&type=bug'));
    expect(res.status).toBe(200);
    expect(filters).toEqual([['status', 'new'], ['type', 'bug']]);
    const { feedback } = await res.json();
    expect(feedback[0].screenshot_urls).toEqual(['https://signed/f1/1.png?ttl=600', 'https://signed/f1/2.png?ttl=600']);
    expect(feedback[1].screenshot_urls).toEqual([]);
  });

  it('rejects unknown filters', async () => {
    expect((await GET(new NextRequest('http://localhost/api/admin/beta-feedback?status=lost'))).status).toBe(400);
  });

  it('changes a status and rejects bad ones', async () => {
    const patch = (body: unknown) =>
      PATCH(new NextRequest('http://localhost/api/admin/beta-feedback', { method: 'PATCH', body: JSON.stringify(body) }));
    expect((await patch({ id: 'f1', status: 'done' })).status).toBe(200);
    expect(updates).toEqual([{ patch: { status: 'done' }, id: 'f1' }]);
    expect((await patch({ id: 'f1', status: 'archived' })).status).toBe(400);
    expect((await patch({ status: 'seen' })).status).toBe(400);
  });
});
