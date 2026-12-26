/**
 * @vitest-environment jsdom
 *
 * Integration: the real PuzzleRush page + hook. Leave mid-run (unmount, as when
 * another section is opened), come back, see "Run paused", resume, finish —
 * same score / hearts / time left, one ticket and one /runs/finish.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';

import en from '../../../../messages/en.json';
import { MISS, SOLVE, matePack } from '@/lib/puzzle-rush/__tests__/fixtures';
import { TIMINGS } from '@/hooks/usePuzzleRush';

type BoardProps = { movable?: boolean; onMove?: (from: string, to: string) => void };
const board = vi.hoisted(() => ({ props: {} as BoardProps }));

vi.mock('@clerk/nextjs', () => ({
  useAuth: () => ({ isLoaded: true, isSignedIn: true, getToken: async () => 'jwt', userId: 'user_1' }),
}));
vi.mock('next/dynamic', () => ({
  default: () => (props: BoardProps) => {
    board.props = props;
    return <div data-testid="cg-board" />;
  },
}));
vi.mock('@/hooks/useSoundEffects', () => ({ useSoundEffects: () => ({ play: vi.fn() }) }));
vi.mock('canvas-confetti', () => ({ default: vi.fn() }));
vi.mock('../fonts', () => ({ rushDisplay: { variable: 'font-rush-display' } }));

import PuzzleRush from '../PuzzleRush';
import { setCacheUser } from '@/lib/cache/queryCache';

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
const fetchMock = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
  const u = String(url);
  if (u.includes('/pack')) {
    const from = Number(new URL(u, 'http://x').searchParams.get('from'));
    return json({ seed: 'x', from, count: 40, puzzles: matePack(40, from) });
  }
  if (u.includes('/start-ticket')) return json({ allowed: true, plan: 'school', used: 1, limit: 3, remaining: 2 });
  if (u.includes('/runs/finish')) {
    const body = JSON.parse(String(init?.body));
    return json({ run_id: body.run_id, duplicate: false, score: 2, is_new_pb: false, longest_streak: 2,
      highest_solved_rating: 445, avg_ms_per_puzzle: 1000, duration_ms: 1, personal_rank: 4, global_rank: null });
  }
  return json({});
});
const calls = (part: string) => fetchMock.mock.calls.filter(([u]) => String(u).includes(part));
const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const COUNTDOWN = TIMINGS.COUNTDOWN_LEAD_IN + 3 * TIMINGS.COUNTDOWN_STEP;

const page = () => render(<NextIntlClientProvider locale="en" messages={en}><PuzzleRush /></NextIntlClientProvider>);

async function answer(uci: string) {
  act(() => { board.props.onMove!(uci.slice(0, 2), uci.slice(2, 4)); });
  await tick(TIMINGS.BADGE_HOLD_FAIL);
  await tick(TIMINGS.BOARD_CLEAR + TIMINGS.FADE_IN);
}

const timer = () => screen.getByTestId('rush-timer').textContent;
const heartsLeft = () => screen.getAllByTestId('heart').length;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'] });
  vi.setSystemTime(Date.parse('2026-12-26T10:00:00Z'));
  setCacheUser('user_1');
  localStorage.clear();
  localStorage.setItem('puzzleRush.rulesSeen', '1');
  fetchMock.mockClear();
  global.fetch = fetchMock as unknown as typeof fetch;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('PuzzleRush page — leave mid-run and resume', () => {
  it('unmount → remount → Run paused → Resume → finish: same score / hearts / time, one ticket, one finish', async () => {
    const first = page();
    await act(async () => {});
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Start Rush/ })); });
    await tick(COUNTDOWN);
    await answer(SOLVE);
    await answer(SOLVE);
    await answer(MISS);
    await tick(4_000);
    const before = { score: screen.getByTestId('rush-score').textContent, hearts: heartsLeft(), time: timer() };
    expect(before).toMatchObject({ score: '2', hearts: 2 });

    first.unmount(); // another section of the app
    await tick(45_000);

    page();
    await act(async () => {});
    const card = screen.getByTestId('rush-paused');
    expect(within(card).getByRole('heading', { name: 'Run paused' })).toBeTruthy();
    expect(within(card).getByText('5 Minutes')).toBeTruthy();
    expect(screen.getByTestId('rush-paused-solved').textContent).toBe('2');
    expect(screen.getByTestId('rush-paused-hearts').textContent).toBe('2 / 3');
    expect(screen.getByTestId('rush-paused-time').textContent).toBe(before.time);
    expect(screen.queryByRole('button', { name: /Start Rush/ })).toBeNull();

    await act(async () => { fireEvent.click(within(card).getByRole('button', { name: 'Resume' })); });
    expect(timer()).toBe(before.time); // frozen during 3-2-1
    await tick(COUNTDOWN);
    expect(board.props.movable).toBe(true);
    expect(screen.getByTestId('rush-score').textContent).toBe(before.score);
    expect(heartsLeft()).toBe(before.hearts);
    expect(timer()).toBe(before.time);

    await answer(SOLVE);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Quit/ })); });
    await act(async () => {});
    expect(screen.getByTestId('rush-results')).toBeTruthy();

    expect(calls('/start-ticket')).toHaveLength(1);
    expect(calls('/runs/finish')).toHaveLength(1);
    const body = JSON.parse(String(calls('/runs/finish')[0][1]?.body));
    expect(body.attempts.map((a: { result: string }) => a.result)).toEqual(['solved', 'solved', 'failed', 'solved', 'unfinished']);
    // ~4.5 s played before leaving + a little after; the 45 s away are not in the run.
    expect(Date.parse(body.ended_at) - Date.parse(body.started_at)).toBeLessThan(10_000);
    expect(localStorage.getItem('puzzleRush.savedRuns')).toBeNull();
  });

  it('End run on the card shows the normal results and records once', async () => {
    const first = page();
    await act(async () => {});
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Start Rush/ })); });
    await tick(COUNTDOWN);
    await answer(SOLVE);
    first.unmount();
    page();
    await act(async () => {});
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'End run' })); });
    await act(async () => {});
    expect(screen.getByTestId('rush-results')).toBeTruthy();
    expect(screen.getByText('You ended the run · 5 Minutes')).toBeTruthy();
    expect(calls('/runs/finish')).toHaveLength(1);
  });
});
