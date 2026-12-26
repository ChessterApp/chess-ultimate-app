/**
 * Paused runs in the pure engine: snapshotRun → (JSON, as stored) → RUN_RESTORED
 * → GO resumes the same puzzle/position with the clock where it was left;
 * RUN_CLOSED ends it there. Time away is never charged.
 */
import { describe, it, expect } from 'vitest';
import {
  finishRequest, initialRunState, runReducer, snapshotRun, snapshotTimedOut,
  type RunAction, type RunSnapshot, type RunUiState,
} from '../runReducer';
import { applyUci } from '../validate';
import type { RushMode, RushPuzzle } from '../types';
import { MISS, MULTI, NEXT, SOLVE, matePack } from './fixtures';

const RUN_ID = '11111111-2222-4333-8444-555555555555';
const T = 10_000;
const WALL = Date.parse('2026-10-12T10:00:00Z');
const DAY = 24 * 60 * 60 * 1000;

const run = (actions: RunAction[], from: RunUiState) => actions.reduce(runReducer, from);

function playing(puzzles: RushPuzzle[] = [MULTI, NEXT], mode: RushMode = '3min'): RunUiState {
  return run([
    { type: 'START_REQUESTED', mode },
    { type: 'RUN_STARTED', runId: RUN_ID, seed: 'abcdef0123456789', puzzles },
    { type: 'PUZZLE_REVEALED' },
    { type: 'GO', now: T, wallNow: WALL },
  ], initialRunState(mode));
}

/** Snapshot as it comes back out of localStorage. */
function stored(s: RunUiState, now: number): RunSnapshot {
  const snap = snapshotRun(s, now);
  expect(snap).not.toBeNull();
  return JSON.parse(JSON.stringify(snap));
}

/** Restore on a fresh page (new monotonic clock) and play through the countdown. */
function resumed(snapshot: RunSnapshot, goAt = 50, wallAt = WALL + 3 * DAY): RunUiState {
  return run([
    { type: 'RUN_RESTORED', snapshot },
    { type: 'PUZZLE_REVEALED' },
    { type: 'GO', now: goAt, wallNow: wallAt },
  ], initialRunState('5min'));
}

/** Solve the current mate-in-1 and move on. */
function solveMate(s: RunUiState, now: number): RunUiState {
  s = runReducer(s, { type: 'USER_MOVED', uci: SOLVE, now });
  return run([{ type: 'ADVANCE' }, { type: 'PUZZLE_REVEALED' }, { type: 'SETUP_PLAYED' }], s);
}

describe('snapshotRun', () => {
  it('only runs that started are stored', () => {
    expect(snapshotRun(initialRunState('3min'), 0)).toBeNull();
    expect(snapshotRun(runReducer(initialRunState('3min'), { type: 'START_REQUESTED', mode: '3min' }), 0)).toBeNull();
    const over = runReducer(playing(), { type: 'QUIT', now: T + 1 });
    expect(snapshotRun(over, T + 2)).toBeNull();
  });

  it('stores elapsed durations, never clock readings', () => {
    let s = solveMate(playing(matePack(5)), T + 4_000);
    const snap = stored(s, T + 40_000);
    expect(snap.elapsedMs).toBe(40_000);
    expect(snap.sinceServedMs).toBe(36_000);
    expect(JSON.stringify(snap)).not.toContain(String(T + 40_000));
    s = resumed(snap);
    expect(s).toMatchObject({ phase: 'playing', score: 1, puzzle: { index: 1 } });
  });

  it('a countdown run is stored with no time used', () => {
    const cd = run([
      { type: 'START_REQUESTED', mode: '3min' },
      { type: 'RUN_STARTED', runId: RUN_ID, seed: 'abcdef0123456789', puzzles: [MULTI, NEXT] },
    ], initialRunState('3min'));
    const snap = stored(cd, 99_999);
    expect(snap).toMatchObject({ elapsedMs: 0, sinceServedMs: 0, puzzleIndex: 0 });
    const s = resumed(snap, 500);
    expect(s.startedAtMs).toBe(500);
    expect(s.deadlineMs).toBe(500 + 180_000);
    expect(s.fen).toBe(applyUci(MULTI.fen, 'f2g3')!.fen); // setup played as on a fresh GO
  });
});

describe('RUN_RESTORED + GO', () => {
  it('restores into the countdown, covered and locked, with the score / hearts / grid', () => {
    let s = solveMate(playing(matePack(5)), T + 2_000);
    s = runReducer(s, { type: 'USER_MOVED', uci: MISS, now: T + 5_000 });
    s = run([{ type: 'ADVANCE' }, { type: 'PUZZLE_REVEALED' }, { type: 'SETUP_PLAYED' }], s);
    const r = runReducer(initialRunState('5min'), { type: 'RUN_RESTORED', snapshot: stored(s, T + 9_000) });
    expect(r).toMatchObject({
      phase: 'countdown', mode: '3min', covered: true, inputLocked: true, score: 1, strikes: 1,
      runId: RUN_ID, startedAtMs: null, puzzle: { index: 2 },
    });
    expect(r.attempts.map((a) => a.result)).toEqual(['solved', 'failed']);
  });

  it('time away is not charged: deadline and per-puzzle ms count only time played', () => {
    const s = solveMate(playing(matePack(5)), T + 4_000); // 4 s on puzzle 0
    const back = resumed(stored(s, T + 10_000), 1_000); // 6 s on puzzle 1 before leaving
    expect(back.deadlineMs).toBe(1_000 + 180_000 - 10_000);
    const done = runReducer(back, { type: 'USER_MOVED', uci: SOLVE, now: 1_000 + 2_000 });
    expect(done.attempts.map((a) => a.ms)).toEqual([4_000, 8_000]);
  });

  it('mid-puzzle: same position and next expected move, setup not replayed', () => {
    let s = playing();
    s = runReducer(s, { type: 'USER_MOVED', uci: 'e6e7', now: T + 1_000 });
    s = runReducer(s, { type: 'REPLY_PLAYED' });
    const fen = s.fen;
    const back = resumed(stored(s, T + 3_000));
    expect(back).toMatchObject({ fen, ply: 3, userMoves: ['e6e7'], inputLocked: false, covered: false, lastMove: ['b2', 'b1'] });
    expect(runReducer(back, { type: 'USER_MOVED', uci: 'b3c1', now: 100 }).outcome?.result).toBe('correct');
  });

  it('left while the opponent reply was pending: the reply is on the board on resume', () => {
    const s = runReducer(playing(), { type: 'USER_MOVED', uci: 'e6e7', now: T + 1_000 });
    expect(s.pendingReply).toBe('b2b1');
    const back = resumed(stored(s, T + 1_100));
    expect(back.pendingReply).toBeNull();
    expect(back.fen).toBe(applyUci(s.fen, 'b2b1')!.fen);
    expect(back.inputLocked).toBe(false);
  });

  it('left after an answer (before ADVANCE): resumes on the next puzzle, nothing counted twice', () => {
    const s = runReducer(playing(matePack(3)), { type: 'USER_MOVED', uci: SOLVE, now: T + 3_000 });
    expect(s.answered).toBe(true);
    const back = resumed(stored(s, T + 3_100));
    expect(back).toMatchObject({ score: 1, puzzle: { index: 1 }, answered: false, inputLocked: false });
    expect(back.attempts).toHaveLength(1);
    expect(back.fen).toBe(applyUci(matePack(3)[1].fen, 'a7a6')!.fen);
  });

  it('left after the last packed puzzle was answered: stalled, and the top-up still mounts the next one', () => {
    const s = runReducer(playing(matePack(1)), { type: 'USER_MOVED', uci: SOLVE, now: T + 3_000 });
    const back = resumed(stored(s, T + 3_100));
    expect(back).toMatchObject({ phase: 'playing', stalled: true, inputLocked: true, score: 1 });
    const ext = runReducer(back, { type: 'PACK_EXTENDED', puzzles: matePack(5, 1) });
    expect(ext).toMatchObject({ stalled: false, covered: true, puzzle: { index: 1 } });
    const ready = run([{ type: 'PUZZLE_REVEALED' }, { type: 'SETUP_PLAYED' }], ext);
    expect(ready.inputLocked).toBe(false);
  });

  it('left again during the resume countdown: the stored clock is unchanged', () => {
    const snap = stored(solveMate(playing(matePack(3)), T + 2_000), T + 7_000);
    const cd = runReducer(initialRunState('3min'), { type: 'RUN_RESTORED', snapshot: snap });
    expect(stored(cd, 1e9)).toEqual(snap);
  });

  it('GO on a run whose time is used up ends it as a timeout', () => {
    const snap = stored(playing(), T + 180_500);
    expect(snapshotTimedOut(snap)).toBe(true);
    const back = resumed(snap, 0);
    expect(back).toMatchObject({ phase: 'over', endReason: 'timeout' });
    expect(snapshotTimedOut(stored(playing(), T + 179_000))).toBe(false);
    expect(snapshotTimedOut(stored(playing(undefined, 'survival'), T + 10 * DAY))).toBe(false);
  });
});

describe('RUN_CLOSED (End run, expiry)', () => {
  it('ends where it was left, with a /finish body the backend accepts after a long pause', () => {
    let s = solveMate(playing(matePack(5)), T + 4_000);
    s = solveMate(s, T + 9_000);
    const snap = stored(s, T + 12_000);
    const endWall = WALL + 3 * DAY;
    const ended = runReducer(initialRunState('5min'), { type: 'RUN_CLOSED', snapshot: snap, now: 777, wallNow: endWall });
    expect(ended).toMatchObject({ phase: 'over', endReason: 'quit', score: 2 });
    expect(ended.results?.duration_ms).toBe(12_000);
    const body = finishRequest(ended)!;
    // backend finish_run: ended >= started, ended <= now + 5 min, ms ints 0..86.4M,
    // attempt index == position, unfinished only last.
    expect(Date.parse(body.ended_at)).toBe(endWall);
    expect(Date.parse(body.ended_at) - Date.parse(body.started_at)).toBe(12_000);
    expect(body.attempts.map((a) => [a.index, a.result, a.ms])).toEqual([
      [0, 'solved', 4_000], [1, 'solved', 5_000], [2, 'unfinished', null],
    ]);
    const served = body.attempts.reduce((t, a) => t + (a.ms ?? 0), 0);
    expect(served).toBeLessThanOrEqual(12_000);
  });

  it('closing an expired run at its save time puts ended_at at the save, in the past', () => {
    const snap = stored(solveMate(playing(matePack(3)), T + 4_000), T + 6_000);
    const savedAt = WALL + 6_000;
    const body = finishRequest(runReducer(initialRunState('3min'), { type: 'RUN_CLOSED', snapshot: snap, now: 0, wallNow: savedAt }))!;
    expect(Date.parse(body.ended_at)).toBe(savedAt);
    expect(Date.parse(body.started_at)).toBe(WALL);
  });

  it('a run out of time closes as a timeout at the deadline', () => {
    const ended = runReducer(initialRunState('3min'), {
      type: 'RUN_CLOSED', snapshot: stored(playing(), T + 181_000), now: 0, wallNow: WALL + DAY,
    });
    expect(ended).toMatchObject({ endReason: 'timeout' });
    expect(ended.results?.duration_ms).toBe(180_000);
  });
});
