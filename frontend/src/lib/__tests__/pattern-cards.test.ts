import { describe, it, expect, vi, beforeEach } from 'vitest';
import { row } from '@/components/pattern-cards/__tests__/fixtures';

vi.mock('server-only', () => ({}));

const sb = vi.hoisted(() => ({ result: { data: [] as unknown[] | null, error: null as { message: string } | null }, calls: [] as string[][] }));
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from: (table: string) => {
      sb.calls.push(['from', table]);
      const q = {
        select: (cols: string) => (sb.calls.push(['select', cols]), q),
        eq: (col: string, val: string) => (sb.calls.push(['eq', col, val]), Promise.resolve(sb.result)),
      };
      return q;
    },
  },
}));

import { fetchPatternCards } from '../pattern-cards';

describe('fetchPatternCards', () => {
  beforeEach(() => {
    sb.calls = [];
  });

  it('reads published rows only and returns them ordered', async () => {
    // Even if a non-published row slipped through, it is dropped.
    sb.result = { data: [row('B1·1', 'noir'), row('A1·2', 'ivory', { status: 'draft' }), row('A1·1', 'ivory')], error: null };
    const deck = await fetchPatternCards();
    expect(sb.calls).toContainEqual(['from', 'pattern_cards']);
    expect(sb.calls).toContainEqual(['eq', 'status', 'published']);
    expect(deck.map((c) => c.card_id)).toEqual(['A1·1', 'B1·1']);
  });

  it('throws on a failed read (never caches an empty deck)', async () => {
    sb.result = { data: null, error: { message: 'boom' } };
    await expect(fetchPatternCards()).rejects.toThrow('boom');
  });
});
