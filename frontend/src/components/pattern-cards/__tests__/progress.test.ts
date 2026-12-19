import { describe, it, expect } from 'vitest';
import { earnedCount, loadProgress, markSeen, progressOf, PROGRESS_KEY, recordAttempt, saveProgress, type ProgressMap } from '../progress';

const NOW = new Date('2026-12-19T10:00:00Z');
const LATER = new Date('2026-12-20T10:00:00Z');

describe('card progress', () => {
  it('starts unseen', () => {
    expect(progressOf({}, 'E1·1')).toEqual({ state: 'unseen', attempts: 0, earnedAt: null });
  });

  it('unseen → seen on flip, and seen stays seen', () => {
    const seen = markSeen({}, 'E1·1');
    expect(seen['E1·1']).toEqual({ state: 'seen', attempts: 0, earnedAt: null });
    expect(markSeen(seen, 'E1·1')).toBe(seen);
  });

  it('a failed attempt counts but does not earn', () => {
    const m = recordAttempt(markSeen({}, 'E1·1'), 'E1·1', false, NOW);
    expect(m['E1·1']).toEqual({ state: 'seen', attempts: 1, earnedAt: null });
  });

  it('a pass earns the card; later attempts keep it earned with the first date', () => {
    let m: ProgressMap = recordAttempt({}, 'E1·1', false, NOW);
    m = recordAttempt(m, 'E1·1', true, NOW);
    expect(m['E1·1']).toEqual({ state: 'earned', attempts: 2, earnedAt: NOW.toISOString() });
    m = recordAttempt(m, 'E1·1', false, LATER);
    expect(m['E1·1']).toEqual({ state: 'earned', attempts: 3, earnedAt: NOW.toISOString() });
    expect(markSeen(m, 'E1·1')).toBe(m);
  });

  it('counts earned cards', () => {
    const m = recordAttempt(recordAttempt(markSeen({}, 'A'), 'B', true, NOW), 'C', true, NOW);
    expect(earnedCount(m)).toBe(2);
  });

  it('round-trips through storage and drops junk', () => {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    const m = recordAttempt({}, 'E1·1', true, NOW);
    saveProgress(m, storage);
    expect(loadProgress(storage)).toEqual(m);

    store.set(PROGRESS_KEY, JSON.stringify({ a: { state: 'bogus' }, b: { state: 'seen' } }));
    expect(loadProgress(storage)).toEqual({ b: { state: 'seen', attempts: 0, earnedAt: null } });
    store.set(PROGRESS_KEY, '{not json');
    expect(loadProgress(storage)).toEqual({});
  });
});
