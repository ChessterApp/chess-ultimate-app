// @vitest-environment jsdom
// Puzzle completion / reset must invalidate the cached learn + gamification keys.
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import React from 'react';

vi.mock('@/components/chess', () => ({
  AnimatedChessBoard: (props: any) => <button onClick={() => props.onCorrectMove()}>solve</button>,
}));
vi.mock('next-intl', () => ({ useTranslations: () => (k: string) => k }));
vi.mock('@/components/ToastProvider', () => ({ useToast: () => ({ showToast: vi.fn() }) }));

const PUZZLES = [
  { id: 'p1', order_index: 1, fen: '4k3/8/8/8/8/8/8/R3K3 w - - 0 1', solution_move: 'a1a8', completed: false, attempts: 0 },
  { id: 'p2', order_index: 2, fen: '4k3/8/8/8/8/8/8/1R2K3 w - - 0 1', solution_move: 'b1b8', completed: false, attempts: 0 },
];
const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock('@/lib/api', () => ({ apiFetch, ApiError: class ApiError extends Error {} }));

import PuzzleSequence from '../PuzzleSequence';
import { fetchQuery, fullKey, isFresh, setCacheUser } from '@/lib/cache/queryCache';

const KEYS = ['learn/progress', 'learn/course/c/en', 'learn/lesson/c/l/en', 'gamification/profile'];
async function seed() {
  for (const k of KEYS) await fetchQuery(fullKey('u1', k), async () => ({}));
}
const stale = (k: string) => !isFresh(fullKey('u1', k), 60_000);

beforeEach(async () => {
  setCacheUser('u1');
  await seed();
  apiFetch.mockImplementation(async (url: string) => {
    if (url.endsWith('/complete')) return { lesson_complete: false };
    if (url.endsWith('/reset')) return {};
    return { puzzles: PUZZLES, total_count: 2, completed_count: 0, current_index: 1 };
  });
});
afterEach(() => {
  cleanup();
  apiFetch.mockReset();
});

describe('PuzzleSequence × client data cache', () => {
  it('puzzle completion invalidates progress, course, lesson and gamification keys', async () => {
    render(<PuzzleSequence courseSlug="c" lessonSlug="l" getToken={async () => 'tok'} />);
    fireEvent.click(await screen.findByText('solve'));
    await waitFor(() => expect(stale('gamification/profile')).toBe(true));
    KEYS.forEach((k) => expect(stale(k)).toBe(true));
  });

  it('a failed completion invalidates nothing', async () => {
    apiFetch.mockImplementation(async (url: string) => {
      if (url.endsWith('/complete')) throw new Error('500');
      return { puzzles: PUZZLES, total_count: 2, completed_count: 0, current_index: 1 };
    });
    render(<PuzzleSequence courseSlug="c" lessonSlug="l" getToken={async () => 'tok'} />);
    fireEvent.click(await screen.findByText('solve'));
    await waitFor(() => expect(apiFetch.mock.calls.some(([u]) => String(u).endsWith('/complete'))).toBe(true));
    await new Promise((r) => setTimeout(r, 10));
    KEYS.forEach((k) => expect(stale(k)).toBe(false));
  });

  it('reset invalidates progress, course and lesson keys', async () => {
    vi.stubGlobal('confirm', () => true);
    render(<PuzzleSequence courseSlug="c" lessonSlug="l" getToken={async () => 'tok'} />);
    fireEvent.click(await screen.findByText('solve'));
    await waitFor(() => expect(stale('learn/progress')).toBe(true));
    await seed();
    fireEvent.click(screen.getByTitle('resetProgressButton'));
    await waitFor(() => expect(stale('learn/progress')).toBe(true));
    expect(stale('learn/course/c/en')).toBe(true);
    expect(stale('learn/lesson/c/l/en')).toBe(true);
    expect(stale('gamification/profile')).toBe(false);
    vi.unstubAllGlobals();
  });
});
