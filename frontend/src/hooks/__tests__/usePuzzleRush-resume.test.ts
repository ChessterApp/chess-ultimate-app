/**
 * @vitest-environment jsdom
 *
 * Paused runs in the hook: leaving /games/puzzlerush mid-run (unmount, pagehide,
 * reload) saves the run; coming back offers it; Resume needs no ticket and
 * keeps score / hearts / puzzle / time left; End run records it once.
 */
import React, { StrictMode } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { matePack, MULTI, NEXT, SOLVE, MISS } from '@/lib/puzzle-rush/__tests__/fixtures';
import { OUTBOX_KEY } from '@/lib/puzzle-rush/outbox';
import { EXPIRY_MS, HEARTBEAT_MS, LEASE_MS, SAVED_RUNS_KEY, type SavedRun } from '@/lib/puzzle-rush/savedRun';
import type { RushPuzzle } from '@/lib/puzzle-rush/types';

const play = vi.fn();
vi.mock('@/hooks/useSoundEffects', () => ({ useSoundEffects: () => ({ play }) }));
const clerk = {
  isLoaded: true, isSignedIn: false, userId: null as string | null, getToken: async () => null as string | null,
};
vi.mock('@clerk/nextjs', () => ({ useAuth: () => clerk }));
const trackMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/analytics/events', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/analytics/events')>()),
  track: trackMock,
}));

import { usePuzzleRush, TIMINGS } from '../usePuzzleRush';

const COUNTDOWN = TIMINGS.COUNTDOWN_LEAD_IN + 3 * TIMINGS.COUNTDOWN_STEP;
const T0 = Date.parse('2026-12-26T10:00:00Z');

// URL-routed fetch: packs are mate-in-1s (index = from + i); the first pack can be swapped.
let firstPack: RushPuzzle[] | null = null;
let ticketGate: Promise<void> | null = null;
let packGate: Promise<void> | null = null;
const fetchMock = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
  const u = String(url);
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  if (u.includes('/pack')) {
    if (packGate) await packGate;
    const from = Number(new URL(u, 'http://x').searchParams.get('from'));
    const puzzles = from === 0 && firstPack ? firstPack : matePack(40, from);
    return json({ seed: 'x', from, count: puzzles.length, puzzles });
  }
  if (u.includes('/start-ticket')) {
    if (ticketGate) await ticketGate;
    return json({ allowed: true, plan: 'school', used: 1, limit: 3, remaining: 2 });
  }
  if (u.includes('/runs/finish')) {
    const body = JSON.parse(String(init?.body));
    return json({ run_id: body.run_id, duplicate: false, score: 0, is_new_pb: false, longest_streak: 0,
      highest_solved_rating: null, avg_ms_per_puzzle: null, duration_ms: 0, personal_rank: 1, global_rank: null });
  }
  return json({});
});
const calls = (part: string) => fetchMock.mock.calls.filter(([u]) => String(u).includes(part));
const finishBodies = () => calls('/runs/finish').map(([, init]) => JSON.parse(String(init?.body)));
const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const saved = (): SavedRun[] => JSON.parse(localStorage.getItem(SAVED_RUNS_KEY) || '[]');
const startedEvents = () => trackMock.mock.calls.filter(([e]) => e === 'puzzle_rush_started').length;

type Hook = ReturnType<typeof renderHook<ReturnType<typeof usePuzzleRush>, unknown>>;
const mount = (strict = false): Hook => renderHook(() => usePuzzleRush('3min'), strict
  ? { wrapper: ({ children }: { children: React.ReactNode }) => React.createElement(StrictMode, null, children) }
  : undefined);

async function startRun(hook: Hook) {
  await act(async () => {});
  await act(async () => { await hook.result.current.start('3min'); });
  await tick(COUNTDOWN);
}

function move(hook: Hook, uci: string) {
  act(() => { hook.result.current.onMove(uci.slice(0, 2) as never, uci.slice(2, 4) as never, uci[4]); });
}

async function solveAndAdvance(hook: Hook, uci = SOLVE) {
  move(hook, uci);
  await tick(TIMINGS.BADGE_HOLD_FAIL);
  await tick(TIMINGS.BOARD_CLEAR + TIMINGS.FADE_IN);
}

/** Time left on the run clock, as the timer tile shows it. */
const timeLeft = (hook: Hook) => hook.result.current.state.deadlineMs! - performance.now();

async function resume(hook: Hook) {
  act(() => { hook.result.current.resume(); });
  await tick(COUNTDOWN);
}

const signIn = () => Object.assign(clerk, { isSignedIn: true, userId: 'u1', getToken: async () => 'jwt' });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'] });
  vi.setSystemTime(T0);
  localStorage.clear();
  play.mockReset();
  trackMock.mockReset();
  fetchMock.mockClear();
  firstPack = null;
  ticketGate = null;
  packGate = null;
  Object.assign(clerk, { isLoaded: true, isSignedIn: false, userId: null, getToken: async () => null });
  global.fetch = fetchMock as unknown as typeof fetch;
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
});
afterEach(() => vi.useRealTimers());

describe('usePuzzleRush — leave and resume', () => {
  it('unmount mid-run → card on return → Resume: same score, hearts, puzzle and time left; no ticket, no 2nd start event', async () => {
    signIn();
    const a = mount();
    await startRun(a);
    await solveAndAdvance(a);
    await solveAndAdvance(a, MISS);
    await tick(3_000);
    const left = timeLeft(a);
    const fen = a.result.current.state.fen;
    a.unmount();
    expect(saved()).toHaveLength(1);
    expect(saved()[0]).toMatchObject({ owner: 'u1', tab: null });

    await tick(120_000); // away for two minutes
    const b = mount();
    await act(async () => {});
    expect(b.result.current.state.phase).toBe('idle');
    expect(b.result.current.paused).toMatchObject({ mode: '3min', score: 1, strikes: 1 });
    expect(180_000 - b.result.current.paused!.elapsedMs).toBeCloseTo(left, -2);

    await resume(b);
    const s = b.result.current.state;
    expect(s).toMatchObject({ phase: 'playing', score: 1, strikes: 1, puzzle: { index: 2 }, inputLocked: false, fen });
    expect(timeLeft(b)).toBeCloseTo(left, -2);
    expect(calls('/start-ticket')).toHaveLength(1);
    expect(startedEvents()).toBe(1);
    expect(b.result.current.paused).toBeNull();
  });

  it('integration of the finish: resumed run finishes once with a body the backend accepts', async () => {
    signIn();
    const a = mount();
    await startRun(a);
    await solveAndAdvance(a);
    await tick(2_000);
    a.unmount();
    await tick(3 * 24 * 60 * 60 * 1000 - 60_000); // almost three days away (not expired: 24h is counted from the save)
    vi.setSystemTime(Date.now()); // keep Date in step
    const b = mount();
    await act(async () => {});
    // > 24h: closed silently on open, not offered.
    expect(b.result.current.paused).toBeNull();
    await act(async () => {});
    expect(finishBodies()).toHaveLength(1);
    const body = finishBodies()[0];
    expect(Date.parse(body.ended_at) - Date.parse(body.started_at)).toBeLessThan(10_000);
    expect(Date.parse(body.ended_at)).toBeLessThanOrEqual(Date.now());
    expect(body.end_reason).toBe('quit');
    expect(saved()).toHaveLength(0);
    expect(JSON.parse(localStorage.getItem(OUTBOX_KEY) || '[]')).toHaveLength(0);
    b.unmount();
    mount();
    await act(async () => {});
    expect(finishBodies()).toHaveLength(1); // never twice
  });

  it('End run records through the normal finish path, exactly once, then normal results', async () => {
    signIn();
    const a = mount();
    await startRun(a);
    await solveAndAdvance(a);
    await tick(4_000);
    a.unmount();
    await tick(60_000);
    const b = mount();
    await act(async () => {});
    await act(async () => { b.result.current.endPaused(); });
    await act(async () => {});
    expect(b.result.current.state).toMatchObject({ phase: 'over', endReason: 'quit', score: 1 });
    expect(b.result.current.showResults).toBe(true);
    expect(finishBodies()).toHaveLength(1);
    const body = finishBodies()[0];
    expect(body.attempts.map((x: { result: string }) => x.result)).toEqual(['solved', 'unfinished']);
    // Away time excluded: the run lasted the ~4 s played, not the minute away.
    expect(Date.parse(body.ended_at) - Date.parse(body.started_at)).toBeLessThan(6_000);
    expect(saved()).toHaveLength(0);
    expect(calls('/start-ticket')).toHaveLength(1);
  });

  it('a run that ends normally (strikes) removes its saved copy', async () => {
    const a = mount();
    await startRun(a);
    expect(saved()).toHaveLength(1);
    await solveAndAdvance(a, MISS);
    await solveAndAdvance(a, MISS);
    move(a, MISS);
    await act(async () => {});
    expect(a.result.current.state.phase).toBe('over');
    expect(saved()).toHaveLength(0);
  });

  it('left during the countdown: run and ticket kept, resumed with the full clock', async () => {
    signIn();
    const a = mount();
    await act(async () => {});
    await act(async () => { await a.result.current.start('3min'); });
    await tick(1_000);
    a.unmount();
    const b = mount();
    await act(async () => {});
    expect(b.result.current.paused).toMatchObject({ elapsedMs: 0, score: 0 });
    await resume(b);
    expect(timeLeft(b)).toBe(180_000);
    expect(calls('/start-ticket')).toHaveLength(1);
  });

  it('left during loading after the ticket was requested: the run is saved when the ticket lands', async () => {
    signIn();
    let open!: () => void;
    ticketGate = new Promise((r) => { open = r; });
    const a = mount();
    await act(async () => {});
    let started!: Promise<void>;
    act(() => { started = a.result.current.start('3min'); });
    await act(async () => {});
    expect(calls('/start-ticket')).toHaveLength(1);
    const b = mount(); // back on the page before the ticket answered
    a.unmount();
    await act(async () => {});
    expect(saved()).toHaveLength(0);
    await act(async () => { open(); await started; });
    expect(saved()).toHaveLength(1);
    expect(saved()[0]).toMatchObject({ owner: 'u1', tab: null, run: { elapsedMs: 0 } });
    expect(b.result.current.paused).not.toBeNull(); // the mounted page picks it up
  });

  it('left before the ticket was requested: nothing consumed, nothing saved', async () => {
    signIn();
    let open!: () => void;
    packGate = new Promise((r) => { open = r; });
    const a = mount();
    await act(async () => {});
    let started!: Promise<void>;
    act(() => { started = a.result.current.start('3min'); });
    a.unmount();
    await act(async () => { open(); await started; });
    expect(calls('/start-ticket')).toHaveLength(0);
    expect(saved()).toHaveLength(0);
  });

  it('leaving again during the resume countdown keeps the run intact and charges no time', async () => {
    const a = mount();
    await startRun(a);
    await solveAndAdvance(a);
    await tick(5_000);
    a.unmount();
    const before = saved()[0].run;
    const b = mount();
    await act(async () => {});
    act(() => { b.result.current.resume(); });
    await tick(COUNTDOWN - 200);
    b.unmount();
    await tick(30_000);
    expect(saved()[0].run).toEqual(before);
    const c = mount();
    await act(async () => {});
    expect(c.result.current.paused).toEqual(before);
  });

  it('time already used up when saved: closed as a timeout, never offered at 0:00', async () => {
    const a = mount();
    await startRun(a);
    await solveAndAdvance(a);
    // The clock timer is late (throttled): the page leaves past the deadline.
    const entry = saved()[0];
    localStorage.setItem(SAVED_RUNS_KEY, JSON.stringify([{ ...entry, tab: null, run: { ...entry.run, elapsedMs: 180_400 } }]));
    a.unmount();
    localStorage.setItem(SAVED_RUNS_KEY, JSON.stringify([{ ...entry, tab: null, run: { ...entry.run, elapsedMs: 180_400 } }]));
    const b = mount();
    await act(async () => {});
    expect(b.result.current.paused).toBeNull();
    expect(saved()).toHaveLength(0);
    expect(JSON.parse(localStorage.getItem('puzzleRush.guestBests')!)['3min'].top).toBe(1);
  });

  it('an expired guest run is closed and its score recorded once, without a card', async () => {
    const a = mount();
    await startRun(a);
    await solveAndAdvance(a);
    await solveAndAdvance(a);
    a.unmount();
    vi.setSystemTime(Date.now() + EXPIRY_MS + 1);
    const b = mount();
    await act(async () => {});
    expect(b.result.current.paused).toBeNull();
    expect(saved()).toHaveLength(0);
    expect(JSON.parse(localStorage.getItem('puzzleRush.guestBests')!)['3min'].top).toBe(2);
  });

  it('owner: another user\'s visit neither sees nor destroys the run; Clerk loading is not "guest"', async () => {
    signIn();
    const a = mount();
    await startRun(a);
    a.unmount();
    Object.assign(clerk, { isLoaded: false, isSignedIn: undefined, userId: undefined });
    const b = mount();
    await act(async () => {});
    expect(b.result.current.paused).toBeNull();
    b.unmount();
    Object.assign(clerk, { isLoaded: true, isSignedIn: false, userId: null });
    const g = mount();
    await act(async () => {});
    expect(g.result.current.paused).toBeNull();
    g.unmount();
    Object.assign(clerk, { isLoaded: true, isSignedIn: true, userId: 'u2' });
    const c = mount();
    await act(async () => {});
    expect(c.result.current.paused).toBeNull();
    c.unmount();
    expect(saved()).toHaveLength(1);
    signIn();
    const d = mount();
    await act(async () => {});
    expect(d.result.current.paused).not.toBeNull();
  });

  it('pagehide (reload / bfcache) parks the run on the card; bfcache restore shows it again', async () => {
    const a = mount();
    await startRun(a);
    await solveAndAdvance(a);
    act(() => { window.dispatchEvent(new Event('pagehide')); });
    expect(a.result.current.state.phase).toBe('idle');
    expect(a.result.current.paused).toMatchObject({ score: 1 });
    await tick(20_000); // the clock does not run while parked
    act(() => { window.dispatchEvent(new Event('pageshow')); });
    expect(a.result.current.paused).toMatchObject({ score: 1 });
    expect(saved()).toHaveLength(1);
    await resume(a);
    expect(a.result.current.state).toMatchObject({ phase: 'playing', score: 1 });
  });

  it('two tabs: a run played in one is not offered in the other; when the other takes it, the first stops and never records it', async () => {
    signIn();
    const a = mount();
    await startRun(a);
    await solveAndAdvance(a);
    const b = mount(); // second tab (own tab id, same localStorage)
    await act(async () => {});
    expect(b.result.current.paused).toBeNull();

    // Tab A goes to the background (clock keeps running there); tab B reloads and takes the run.
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(a.result.current.state.phase).toBe('playing');
    act(() => { window.dispatchEvent(new Event('pageshow')); });
    expect(b.result.current.paused).toMatchObject({ score: 1 });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    await resume(b);
    expect(b.result.current.state.phase).toBe('playing');

    // A's next heartbeat sees B holding the run: A stops, and its clock running out records nothing.
    await tick(HEARTBEAT_MS);
    await act(async () => {});
    expect(a.result.current.state.phase).toBe('idle');
    expect(b.result.current.state.phase).toBe('playing');
    expect(finishBodies()).toHaveLength(0);
    move(b, MISS);
    await tick(TIMINGS.BADGE_HOLD_FAIL + TIMINGS.BOARD_CLEAR + TIMINGS.FADE_IN);
    act(() => { b.result.current.quit(); });
    await act(async () => {});
    expect(finishBodies()).toHaveLength(1);
    expect(saved()).toHaveLength(0);
  });

  it('two tabs: the run timing out in the old tab after the other took it is recorded once, by the taker', async () => {
    signIn();
    const a = mount();
    await startRun(a);
    await tick(178_000);
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    const b = mount();
    await act(async () => {});
    expect(b.result.current.paused).not.toBeNull();
    act(() => { b.result.current.resume(); }); // A's deadline passes during B's countdown
    await tick(COUNTDOWN);
    await tick(5_000);
    await act(async () => {});
    expect(a.result.current.state.phase).not.toBe('playing');
    expect(b.result.current.state).toMatchObject({ phase: 'over', endReason: 'timeout' });
    expect(finishBodies()).toHaveLength(1);
  });

  it('a killed page (no unmount, no pagehide) loses at most a heartbeat of clock', async () => {
    const a = mount();
    await startRun(a);
    await tick(23_000);
    // Read what a reload would find if the tab died now.
    expect(23_000 - saved()[0].run.elapsedMs).toBeLessThanOrEqual(5_000);
    expect(Date.now() - saved()[0].heldAt).toBeLessThan(LEASE_MS);
  });

  it('StrictMode double mount: one saved run, resumed intact', async () => {
    firstPack = [MULTI, NEXT, ...matePack(38, 2)];
    const a = mount(true);
    await startRun(a);
    move(a, 'e6e7'); // correct, reply pending
    a.unmount();
    expect(saved()).toHaveLength(1);
    const b = mount(true);
    await act(async () => {});
    expect(b.result.current.paused).toMatchObject({ userMoves: ['e6e7'], lastMove: ['b2', 'b1'] });
    await resume(b);
    expect(b.result.current.state).toMatchObject({ phase: 'playing', ply: 3, inputLocked: false });
    expect(saved()).toHaveLength(1);
  });

  it('corrupt or unwritable storage: ignored, normal mode select, the run still plays', async () => {
    localStorage.setItem(SAVED_RUNS_KEY, '{not json');
    const a = mount();
    await act(async () => {});
    expect(a.result.current.paused).toBeNull();
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    await startRun(a);
    await solveAndAdvance(a);
    expect(a.result.current.state).toMatchObject({ phase: 'playing', score: 1 });
    act(() => { window.dispatchEvent(new Event('pagehide')); });
    expect(a.result.current.state.phase).toBe('playing'); // not parked: there was nothing to park it in
    setItem.mockRestore();
  });
});
