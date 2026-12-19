import { useSyncExternalStore } from 'react';

/**
 * Per-card learning progress. Prototype storage is localStorage; everything
 * else goes through these functions so a `user_card_progress` table can
 * replace it later.
 */

export type CardState = 'unseen' | 'seen' | 'earned';

export interface CardProgress {
  state: CardState;
  /** Finished Prove-it sessions, pass or fail. */
  attempts: number;
  earnedAt: string | null;
}

export type ProgressMap = Record<string, CardProgress>;

export const PROGRESS_KEY = 'chesster.cardProgress.v1';

const EMPTY: CardProgress = { state: 'unseen', attempts: 0, earnedAt: null };

export function progressOf(map: ProgressMap, cardId: string): CardProgress {
  return Object.hasOwn(map, cardId) ? map[cardId] : EMPTY;
}

/** Flipping a card marks it seen; an earned card stays earned. */
export function markSeen(map: ProgressMap, cardId: string): ProgressMap {
  const p = progressOf(map, cardId);
  return p.state === 'unseen' ? { ...map, [cardId]: { ...p, state: 'seen' } } : map;
}

/** Count a finished session; a pass earns the card (first earn date is kept). */
export function recordAttempt(map: ProgressMap, cardId: string, passed: boolean, now = new Date()): ProgressMap {
  const p = progressOf(map, cardId);
  const earned = passed || p.state === 'earned';
  return {
    ...map,
    [cardId]: {
      state: earned ? 'earned' : 'seen',
      attempts: p.attempts + 1,
      earnedAt: earned ? (p.earnedAt ?? now.toISOString()) : null,
    },
  };
}

export function earnedCount(map: ProgressMap): number {
  return Object.values(map).filter((p) => p.state === 'earned').length;
}

const STATES: readonly string[] = ['unseen', 'seen', 'earned'];

export function loadProgress(storage: Pick<Storage, 'getItem'> = window.localStorage): ProgressMap {
  try {
    const raw = JSON.parse(storage.getItem(PROGRESS_KEY) ?? '{}') as Record<string, Partial<CardProgress>>;
    const out: ProgressMap = {};
    for (const [id, p] of Object.entries(raw ?? {})) {
      if (!p || !STATES.includes(p.state as string)) continue;
      out[id] = {
        state: p.state as CardState,
        attempts: typeof p.attempts === 'number' ? p.attempts : 0,
        earnedAt: typeof p.earnedAt === 'string' ? p.earnedAt : null,
      };
    }
    return out;
  } catch {
    return {};
  }
}

export function saveProgress(map: ProgressMap, storage: Pick<Storage, 'setItem'> = window.localStorage) {
  try {
    storage.setItem(PROGRESS_KEY, JSON.stringify(map));
  } catch {
    // Private mode / quota: progress just doesn't persist.
  }
}

// One shared snapshot per tab, so every card and the session agree.
const NONE: ProgressMap = {};
let snapshot: ProgressMap | null = null;
const listeners = new Set<() => void>();

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
const getSnapshot = () => (snapshot ??= loadProgress());

/** Apply an update, persist it, and notify subscribers. */
export function updateProgress(fn: (map: ProgressMap) => ProgressMap) {
  const next = fn(getSnapshot());
  if (next === snapshot) return;
  snapshot = next;
  saveProgress(next);
  listeners.forEach((l) => l());
}

/** Progress map; empty during SSR / hydration. */
export function useCardProgress(): ProgressMap {
  return useSyncExternalStore(subscribe, getSnapshot, () => NONE);
}
