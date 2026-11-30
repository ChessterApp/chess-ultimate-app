/**
 * Nav speed P4 — org-level gamification reads through the shared cache: the
 * rank ladder, config, legion-by-branch and season standings are loaded once
 * per org and served to every student; per-student rows are not cached; the
 * org's tags are dropped by admin edits and ledger writes.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { nextCacheStore } from '../../../../test/next-cache-model';

vi.mock('next/cache', async () => (await import('../../../../test/next-cache-model')).nextCacheModel);

const db = vi.hoisted(() => ({
  calls: {} as Record<string, number>,
  rows: {} as Record<string, unknown[]>,
}));
vi.mock('@/lib/supabase-admin', () => {
  function chain(table: string) {
    let single = false;
    const result = () => {
      const rows = db.rows[table] ?? [];
      return { data: single ? rows[0] ?? null : rows, error: null };
    };
    const q: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'in', 'order', 'gte', 'lt', 'lte', 'range', 'limit']) q[m] = () => q;
    q.maybeSingle = () => {
      single = true;
      return q;
    };
    q.then = (ok: (v: unknown) => unknown, err?: (e: unknown) => unknown) =>
      Promise.resolve(result()).then(ok, err);
    return q;
  }
  return {
    supabaseAdmin: {
      from: (table: string) => {
        db.calls[table] = (db.calls[table] ?? 0) + 1;
        return chain(table);
      },
    },
  };
});

const branches = vi.hoisted(() => ({ calls: 0, map: {} as Record<string, string> }));
vi.mock('@/lib/chess-empire-client', () => ({
  getStudentBranches: async (ids: string[]) => {
    branches.calls++;
    return new Map(ids.filter((i) => branches.map[i]).map((i) => [i, branches.map[i]]));
  },
}));

import { loadGamificationProfile } from '../store';
import { invalidateGamificationOrg, invalidateGamificationStandings } from '../cache-tags';

beforeEach(() => {
  nextCacheStore.clear();
  db.calls = {};
  db.rows = {
    gamification_ranks: [{ code: 'r1', name_ru: 'R', name_kk: 'R', name_en: 'R', min_xp: 0, icon_url: null, sort_order: 1 }],
    gamification_settings: [{ config: {} }],
    legions: [{ id: 'leg-1', name: 'Lions', totem: '🦁', crest_url: null, color_primary: null, color_secondary: null }],
    player_gamification: [],
    streak_state: [],
    player_items: [],
  };
  branches.calls = 0;
  branches.map = { 'stu-1': 'br-1', 'stu-2': 'br-1' };
});

describe('loadGamificationProfile — shared org reads', () => {
  it('ranks, config and the branch legion load once for two students of the org', async () => {
    const a = await loadGamificationProfile('org-1', 'stu-1');
    const b = await loadGamificationProfile('org-1', 'stu-2');
    expect(db.calls.gamification_ranks).toBe(1);
    expect(db.calls.gamification_settings).toBe(1);
    expect(db.calls.legions).toBe(1);
    // Per-student rows are never shared.
    expect(db.calls.player_gamification).toBe(2);
    expect(db.calls.streak_state).toBe(2);
    expect(db.calls.player_items).toBe(2);
    // One CE branch lookup per student, each cached under its own id.
    expect(branches.calls).toBe(2);
    await loadGamificationProfile('org-1', 'stu-1');
    expect(branches.calls).toBe(2);
    expect(a.linked && a.legion?.id).toBe('leg-1');
    expect(b.linked && b.legion?.id).toBe('leg-1');
  });

  it('another org never reads this org’s entries', async () => {
    await loadGamificationProfile('org-1', 'stu-1');
    await loadGamificationProfile('org-2', 'stu-1');
    expect(db.calls.gamification_ranks).toBe(2);
    expect(db.calls.legions).toBe(2);
  });

  it('an admin edit (org invalidation) reloads the ladder; a ledger write does not', async () => {
    await loadGamificationProfile('org-1', 'stu-1');
    invalidateGamificationStandings('org-1');
    await loadGamificationProfile('org-1', 'stu-1');
    expect(db.calls.gamification_ranks).toBe(1);
    invalidateGamificationOrg('org-1');
    await loadGamificationProfile('org-1', 'stu-1');
    expect(db.calls.gamification_ranks).toBe(2);
    expect(db.calls.legions).toBe(2);
  });
});
