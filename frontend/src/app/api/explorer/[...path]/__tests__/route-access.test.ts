/**
 * Nav speed P4 — the explorer proxy checks its in-memory cache before the
 * access check: a hit (no upstream cost) is gated by the per-user cached
 * policy, a miss by a fresh one. A restricted member is refused either way.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';

const access = vi.hoisted(() => ({ calls: [] as Array<boolean | undefined>, deny: false }));
vi.mock('@/lib/require-api-access', () => ({
  requireApiAccess: async (opts: { fresh?: boolean } = {}) => {
    access.calls.push(opts.fresh);
    return access.deny ? NextResponse.json({ error: 'MEMBERSHIP_RESTRICTED' }, { status: 403 }) : null;
  },
}));

import { GET } from '../route';
import { explorerCache, circuitBreaker } from '@/lib/explorer-cache';

const req = () => new NextRequest('http://localhost:3000/api/explorer/masters?fen=x');
const params = () => ({ params: Promise.resolve({ path: ['masters'] }) });

beforeEach(() => {
  explorerCache.clear();
  circuitBreaker.reset();
  access.calls = [];
  access.deny = false;
  global.fetch = vi.fn(async () => ({ ok: true, json: async () => ({ moves: [] }) })) as never;
});

describe('explorer access check', () => {
  it('miss → fresh check; hit → cached check; never calls upstream on a hit', async () => {
    expect((await GET(req(), params())).status).toBe(200);
    expect((await GET(req(), params())).status).toBe(200);
    expect(access.calls).toEqual([true, false]);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('a restricted member is refused on a cache hit too', async () => {
    await GET(req(), params());
    access.deny = true;
    expect((await GET(req(), params())).status).toBe(403);
  });
});
