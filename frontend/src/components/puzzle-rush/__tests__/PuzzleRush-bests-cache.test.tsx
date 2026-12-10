/**
 * @vitest-environment jsdom
 *
 * Nav speed P4 — signed-in Puzzle Rush bests come from the client data cache:
 * a revisit shows them at once without a request, and a recorded run marks
 * them stale.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import en from '../../../../messages/en.json';

vi.mock('@clerk/nextjs', () => ({
  useAuth: () => ({ isLoaded: true, isSignedIn: true, getToken: async () => 'tok', userId: 'user_1' }),
}));
vi.mock('next/dynamic', () => ({ default: () => () => <div data-testid="cg-board" /> }));
vi.mock('canvas-confetti', () => ({ default: vi.fn() }));
vi.mock('../fonts', () => ({ rushDisplay: { variable: 'font-rush-display' } }));
vi.mock('../ModeSelect', () => ({
  default: ({ bests }: { bests: unknown }) => <pre data-testid="bests">{JSON.stringify(bests)}</pre>,
}));

import PuzzleRush from '../PuzzleRush';
import { fullKey, isFresh, setCacheUser } from '@/lib/cache/queryCache';
import { invalidateAfter } from '@/lib/cache/invalidation';

const BESTS = { survival: { best: 21 } };
const bestsCalls = () =>
  vi.mocked(fetch).mock.calls.filter(([u]) => String(u).startsWith('/api/puzzlerush/bests')).length;

beforeEach(() => {
  setCacheUser('user_1');
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => ({
      ok: true,
      json: async () => (String(url).startsWith('/api/puzzlerush/bests') ? BESTS : {}),
    })),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const mount = () =>
  render(
    <NextIntlClientProvider locale="en" messages={en as Record<string, unknown>}>
      <PuzzleRush />
    </NextIntlClientProvider>,
  );

describe('Puzzle Rush bests cache', () => {
  it('a revisit shows the cached bests without a request; a recorded run makes them stale', async () => {
    const first = mount();
    await waitFor(() => expect(screen.getByTestId('bests').textContent).toContain('21'));
    expect(bestsCalls()).toBe(1);
    first.unmount();

    mount();
    expect(screen.getByTestId('bests').textContent).toContain('21');
    expect(bestsCalls()).toBe(1);

    await invalidateAfter('puzzleRushRunRecorded');
    expect(isFresh(fullKey('user_1', 'puzzlerush/bests'), 60_000)).toBe(true);
    expect(bestsCalls()).toBe(2);
  });
});
