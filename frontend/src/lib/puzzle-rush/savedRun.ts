/**
 * Paused Puzzle Rush runs on this device: a run left mid-way (another section,
 * refresh, closed app) is stored here and offered back as "Run paused".
 *
 * - Each entry belongs to one owner (a Clerk userId, or "guest"); nobody else
 *   reads, resumes or removes it.
 * - A tab playing a run holds it (`tab` + `heldAt`, refreshed by its saves);
 *   another tab never resumes a run held less than `LEASE_MS` ago, so one run
 *   can't be played (and recorded) in two tabs.
 * - Entries left for more than `EXPIRY_MS` are closed by the page, not resumed.
 *
 * Framework-free: any sync key-value store (localStorage on web). Corrupt or
 * old-version data reads as "nothing saved".
 */

import type { KeyValueStore } from './outbox';
import { RUSH_MODES } from './types';
import type { RunSnapshot } from './runReducer';

export const SAVED_RUNS_KEY = 'puzzleRush.savedRuns';
export const SAVED_RUN_VERSION = 1;
/** A held run is free for other tabs once its holder has been silent this long. */
export const LEASE_MS = 15_000;
/** Saves while a run is on screen, so a killed page loses at most this much clock. */
export const HEARTBEAT_MS = 5_000;
export const EXPIRY_MS = 24 * 60 * 60 * 1000;
const MAX_ENTRIES = 10;

export interface SavedRun {
  v: number;
  owner: string;
  /** Tab id playing the run, null when nobody is. */
  tab: string | null;
  heldAt: number;
  /** Wall-clock ms of the last save (the run's clock stopped here). */
  savedAt: number;
  /** Bumped by every save and claim, so a tab can tell whether anyone else wrote it since. */
  rev: number;
  run: RunSnapshot;
}

const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const isStrArr = (x: unknown) => Array.isArray(x) && x.every((m) => typeof m === 'string');

function valid(e: unknown): e is SavedRun {
  const x = e as SavedRun;
  const r = x?.run;
  return Boolean(
    x && x.v === SAVED_RUN_VERSION && typeof x.owner === 'string' && (x.tab === null || typeof x.tab === 'string')
    && isNum(x.heldAt) && isNum(x.savedAt) && isNum(x.rev) && r
    && RUSH_MODES.includes(r.mode) && typeof r.runId === 'string' && typeof r.seed === 'string'
    && Array.isArray(r.pack) && Number.isInteger(r.puzzleIndex) && r.pack[r.puzzleIndex]?.index === r.puzzleIndex
    && r.pack.every((p, i) => p?.index === i && typeof p.fen === 'string' && isStrArr(p.moves))
    && isNum(r.elapsedMs) && r.elapsedMs >= 0 && isNum(r.sinceServedMs) && r.sinceServedMs >= 0
    && Number.isInteger(r.ply) && isStrArr(r.userMoves) && typeof r.fen === 'string'
    && typeof r.answered === 'boolean' && typeof r.stalled === 'boolean'
    && isNum(r.score) && isNum(r.strikes) && isNum(r.streak) && isNum(r.longestStreak)
    && Array.isArray(r.attempts) && r.attempts.every((a) => a && isStrArr(a.user_moves)),
  );
}

function load(store: KeyValueStore): SavedRun[] {
  try {
    const v = JSON.parse(store.getItem(SAVED_RUNS_KEY) || '[]');
    return Array.isArray(v) ? v.filter(valid) : [];
  } catch {
    return [];
  }
}

function save(store: KeyValueStore, entries: SavedRun[]): boolean {
  try {
    if (entries.length) store.setItem(SAVED_RUNS_KEY, JSON.stringify(entries.slice(-MAX_ENTRIES)));
    else store.removeItem(SAVED_RUNS_KEY);
    return true;
  } catch {
    return false;
  }
}

/** Another tab is playing this run right now. */
export function heldElsewhere(e: SavedRun, tab: string, now: number): boolean {
  return e.tab !== null && e.tab !== tab && now - e.heldAt < LEASE_MS;
}

/**
 * This tab's copy of the run is no longer the live one: another tab holds it,
 * wrote it after this tab's last write (`lastRev`), or finished it (gone).
 */
export function runTakenOver(e: SavedRun | null, tab: string, now: number, lastRev: number | null): boolean {
  if (!e) return lastRev !== null;
  return heldElsewhere(e, tab, now) || (lastRev !== null && e.rev !== lastRev);
}

export function findSavedRun(store: KeyValueStore, runId: string): SavedRun | null {
  return load(store).find((e) => e.run.runId === runId) ?? null;
}

/**
 * Store `run` for `owner`. `hold`: this tab keeps playing it (else it is left
 * for any tab to resume). `lastRev`: the rev of this tab's previous save (or
 * claim) of it, null if none. 'lost': the run was taken over (see `runTakenOver`) — stop
 * playing; nothing was written. Otherwise the stored entry, or 'failed'.
 */
export function saveRun(
  store: KeyValueStore,
  owner: string,
  tab: string,
  run: RunSnapshot,
  { hold, lastRev, now }: { hold: boolean; lastRev: number | null; now: number },
): SavedRun | 'lost' | 'failed' {
  const entries = load(store);
  const prev = entries.find((e) => e.run.runId === run.runId);
  if (runTakenOver(prev ?? null, tab, now, lastRev)) return 'lost';
  const entry: SavedRun = {
    v: SAVED_RUN_VERSION, owner, tab: hold ? tab : null, heldAt: now, savedAt: now, rev: (prev?.rev ?? 0) + 1, run,
  };
  return save(store, [...entries.filter((e) => e !== prev), entry]) ? entry : 'failed';
}

export function removeSavedRun(store: KeyValueStore, runId: string) {
  const entries = load(store);
  const kept = entries.filter((e) => e.run.runId !== runId);
  if (kept.length !== entries.length) save(store, kept);
}

/** Take `runId` for this tab (Resume / End run); null if it's gone or another tab has it. */
export function claimSavedRun(store: KeyValueStore, owner: string, tab: string, runId: string, now: number): SavedRun | null {
  const entries = load(store);
  const e = entries.find((x) => x.run.runId === runId && x.owner === owner);
  if (!e || heldElsewhere(e, tab, now)) return null;
  const claimed = { ...e, tab, heldAt: now, rev: e.rev + 1 };
  return save(store, entries.map((x) => (x === e ? claimed : x))) ? claimed : null;
}

export interface SavedTriage {
  /** The run to offer on the "Run paused" card. */
  resumable: SavedRun | null;
  /** Runs to close and record now: expired, out of time, or older than the resumable one. */
  close: SavedRun[];
}

/**
 * Sort `owner`'s saved runs (other tabs' live runs are left alone). `isTimedOut`
 * comes from the engine so this module stays clock-agnostic.
 */
export function triageSavedRuns(
  store: KeyValueStore,
  owner: string,
  tab: string,
  now: number,
  isTimedOut: (run: RunSnapshot) => boolean,
): SavedTriage {
  const mine = load(store).filter((e) => e.owner === owner && !heldElsewhere(e, tab, now));
  const close = mine.filter((e) => now - e.savedAt > EXPIRY_MS || isTimedOut(e.run));
  const open = mine.filter((e) => !close.includes(e)).sort((a, b) => b.savedAt - a.savedAt);
  return { resumable: open[0] ?? null, close: [...close, ...open.slice(1)] };
}
