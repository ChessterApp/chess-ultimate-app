import { describe, it, expect } from 'vitest';
import type { KeyValueStore } from '../outbox';
import { initialRunState, runReducer, snapshotRun, snapshotTimedOut, type RunSnapshot } from '../runReducer';
import {
  claimSavedRun, EXPIRY_MS, findSavedRun, LEASE_MS, removeSavedRun, SAVED_RUNS_KEY, saveRun, triageSavedRuns,
  type SavedRun,
} from '../savedRun';
import { matePack } from './fixtures';

const NOW = Date.parse('2026-12-26T10:00:00Z');

function memStore(failWrites = false): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => {
      if (failWrites) throw new DOMException('quota', 'QuotaExceededError');
      data.set(k, v);
    },
    removeItem: (k) => { data.delete(k); },
  };
}

function snap(runId = '11111111-2222-4333-8444-555555555555', elapsedMs = 30_000): RunSnapshot {
  const s = [
    { type: 'START_REQUESTED' as const, mode: '3min' as const },
    { type: 'RUN_STARTED' as const, runId, seed: 'abcdef0123456789', puzzles: matePack(3) },
    { type: 'GO' as const, now: 0, wallNow: NOW },
  ].reduce(runReducer, initialRunState('3min'));
  return snapshotRun(s, elapsedMs)!;
}

const opts = (o: Partial<{ hold: boolean; lastRev: number | null; now: number }> = {}) => ({ hold: true, lastRev: null, now: NOW, ...o });
const triage = (store: KeyValueStore, owner: string, tab: string, now = NOW) =>
  triageSavedRuns(store, owner, tab, now, snapshotTimedOut);

describe('savedRun store', () => {
  it('saves, finds and removes a run', () => {
    const store = memStore();
    expect(saveRun(store, 'u1', 'tabA', snap(), opts())).toMatchObject({ tab: expect.any(String) });
    expect(findSavedRun(store, snap().runId)).toMatchObject({ owner: 'u1', tab: 'tabA', savedAt: NOW });
    removeSavedRun(store, snap().runId);
    expect(findSavedRun(store, snap().runId)).toBeNull();
    expect(store.data.has(SAVED_RUNS_KEY)).toBe(false);
  });

  it('a run belongs to its owner only; another owner\'s visit neither sees nor removes it', () => {
    const store = memStore();
    saveRun(store, 'u1', 'tabA', snap(), opts({ hold: false }));
    expect(triage(store, 'u2', 'tabB').resumable).toBeNull();
    expect(triage(store, 'guest', 'tabB').resumable).toBeNull();
    expect(claimSavedRun(store, 'u2', 'tabB', snap().runId, NOW)).toBeNull();
    saveRun(store, 'u2', 'tabB', snap('22222222-2222-4333-8444-555555555555'), opts());
    expect(triage(store, 'u1', 'tabC').resumable?.run.runId).toBe(snap().runId);
  });

  it('two tabs: a held run is not offered or claimable elsewhere until the lease lapses', () => {
    const store = memStore();
    saveRun(store, 'u1', 'tabA', snap(), opts());
    expect(triage(store, 'u1', 'tabB').resumable).toBeNull();
    expect(claimSavedRun(store, 'u1', 'tabB', snap().runId, NOW + 1)).toBeNull();
    // tab B can't overwrite it either: its save reports the run lost.
    expect(saveRun(store, 'u1', 'tabB', snap(), opts({ now: NOW + 1 }))).toBe('lost');
    // A killed tab stops heartbeating: the run frees up.
    expect(claimSavedRun(store, 'u1', 'tabB', snap().runId, NOW + LEASE_MS)).toMatchObject({ tab: 'tabB' });
    expect(saveRun(store, 'u1', 'tabA', snap(), opts({ now: NOW + LEASE_MS + 1, lastRev: 1 }))).toBe('lost');
  });

  it('a released run is claimable by exactly one tab', () => {
    const store = memStore();
    saveRun(store, 'u1', 'tabA', snap(), opts({ hold: false }));
    expect(claimSavedRun(store, 'u1', 'tabB', snap().runId, NOW + 5)).not.toBeNull();
    expect(claimSavedRun(store, 'u1', 'tabC', snap().runId, NOW + 6)).toBeNull();
  });

  it('a run this tab saved that disappeared was finished elsewhere: lost, not re-created', () => {
    const store = memStore();
    const mine = saveRun(store, 'u1', 'tabA', snap(), opts({ hold: false })) as SavedRun;
    removeSavedRun(store, snap().runId);
    expect(saveRun(store, 'u1', 'tabA', snap(), opts({ lastRev: mine.rev }))).toBe('lost');
    expect(findSavedRun(store, snap().runId)).toBeNull();
  });

  it('a run saved by another tab since this tab\'s last save is lost here, even if that tab let go of it', () => {
    const store = memStore();
    const a = saveRun(store, 'u1', 'tabA', snap(), opts({ hold: false })) as SavedRun;
    const claim = claimSavedRun(store, 'u1', 'tabB', snap().runId, NOW)!;
    // B is backgrounded at once (lets go); same millisecond as A's save, so only the rev tells.
    const b = saveRun(store, 'u1', 'tabB', snap(), opts({ hold: false, lastRev: claim.rev })) as SavedRun;
    expect(saveRun(store, 'u1', 'tabA', snap(), opts({ hold: false, lastRev: a.rev }))).toBe('lost');
    expect(saveRun(store, 'u1', 'tabB', snap(), opts({ lastRev: b.rev }))).toMatchObject({ tab: 'tabB', rev: b.rev + 1 });
  });

  it('expired, out-of-time and older runs are handed back for closing; the newest is offered', () => {
    const store = memStore();
    const old = snap('aaaaaaaa-2222-4333-8444-555555555555');
    const mid = snap('bbbbbbbb-2222-4333-8444-555555555555');
    const fresh = snap('cccccccc-2222-4333-8444-555555555555');
    const out = snap('dddddddd-2222-4333-8444-555555555555', 181_000);
    saveRun(store, 'u1', 'x', old, opts({ hold: false, now: NOW - EXPIRY_MS - 1 }));
    saveRun(store, 'u1', 'x', mid, opts({ hold: false, now: NOW - 60_000 }));
    saveRun(store, 'u1', 'x', fresh, opts({ hold: false, now: NOW - 1_000 }));
    saveRun(store, 'u1', 'x', out, opts({ hold: false, now: NOW - 2_000 }));
    const t = triage(store, 'u1', 'tabB');
    expect(t.resumable?.run.runId).toBe(fresh.runId);
    expect(t.close.map((e) => e.run.runId).sort()).toEqual([old.runId, mid.runId, out.runId].sort());
  });

  it('corrupt, old-version or half-written data reads as nothing saved', () => {
    const store = memStore();
    for (const raw of ['{', '"x"', '{"a":1}', JSON.stringify([{ v: 0, owner: 'u1' }]), JSON.stringify([null, 3])]) {
      store.setItem(SAVED_RUNS_KEY, raw);
      expect(triage(store, 'u1', 't')).toEqual({ resumable: null, close: [] });
    }
    const bad = { v: 1, owner: 'u1', tab: null, heldAt: NOW, savedAt: NOW, rev: 1, run: { ...snap(), pack: [] } };
    store.setItem(SAVED_RUNS_KEY, JSON.stringify([bad]));
    expect(triage(store, 'u1', 't').resumable).toBeNull();
  });

  it('a quota failure reports failed and leaves nothing behind', () => {
    const store = memStore(true);
    expect(saveRun(store, 'u1', 't', snap(), opts())).toBe('failed');
    expect(findSavedRun(store, snap().runId)).toBeNull();
    expect(claimSavedRun(store, 'u1', 't', snap().runId, NOW)).toBeNull();
  });
});
