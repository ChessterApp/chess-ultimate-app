// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import en from '../../../../messages/en.json';
import type { TugPuzzle } from '@/lib/tug-of-war/types';
import PatternCardDeck from '../PatternCardDeck';
import { PROGRESS_KEY } from '../progress';
import { card } from './fixtures';

// chessground needs a real layout; the stub exposes the puzzle and the two outcomes.
vi.mock('@/components/tug-of-war/TugBoard', () => ({
  default: ({ puzzle, disabled, onSolved, onWrong }: { puzzle: TugPuzzle; disabled?: boolean; onSolved: () => void; onWrong: () => void }) => (
    <div data-testid="tug-board" data-puzzle={puzzle.id} data-disabled={String(!!disabled)}>
      <button type="button" onClick={onSolved}>solve</button>
      <button type="button" onClick={onWrong}>blunder</button>
    </div>
  ),
}));

const PIN = card('E1·1', 'ivory', { fen: '1k5r/ppp2p2/5npp/8/8/P7/1PP3PP/1K2B1R1' });
// A mapped card with no check question (Endgame, zugzwang).
const ZUGZWANG = card('I1·1', 'noir', { fen: '8/8/8/2p5/5R2/kp6/pn4K1/7Q' });
const DECK = [card('A1·1', 'ivory'), PIN, card('B1·1', 'gold'), ZUGZWANG];
const pack = (ids: string[]) => ({
  puzzles: ids.map((id) => ({ id, fen: '8/8/8/8/8/8/8/K6k w - - 0 1', moves: ['a1a2'], rating: 800, themes: ['pin'] })),
});

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  window.history.replaceState(null, '', '/cards');
  fetchMock = vi.fn(async (url: string) => {
    const n = fetchMock.mock.calls.length;
    const ids = [1, 2, 3, 4, 5, 6].map((i) => `s${n}p${i}`);
    return { ok: true, json: async () => pack(ids), url } as unknown as Response;
  });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const renderDeck = (initialProve: string | null = null) =>
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <PatternCardDeck cards={DECK} initialLevel="all" initialLang="en" initialProve={initialProve} />
    </NextIntlClientProvider>,
  );

const cardEl = (id: string) => screen.getAllByTestId('pattern-card').find((el) => el.dataset.cardId === id)!;
const session = () => screen.getByTestId('prove-session');
const status = () => screen.getByTestId('prove-status').textContent;
const tapSquare = (sq: string) => fireEvent.click(session().querySelector(`[data-square="${sq}"]`)!);
const stored = () => JSON.parse(window.localStorage.getItem(PROGRESS_KEY) ?? '{}');

describe('Prove it on the pattern cards', () => {
  it('every card gets the badge; only mapped cards get the tag and CTA', () => {
    window.localStorage.removeItem(PROGRESS_KEY);
    renderDeck();
    for (const id of ['E1·1', 'I1·1']) {
      expect(within(cardEl(id)).getByText('5 puzzles')).toBeTruthy();
      expect(within(cardEl(id)).getByTestId('prove-cta')).toBeTruthy();
    }
    for (const id of ['A1·1', 'B1·1']) {
      expect(within(cardEl(id)).queryByText('5 puzzles')).toBeNull();
      expect(within(cardEl(id)).queryByTestId('prove-cta')).toBeNull();
      expect(within(cardEl(id)).getByTestId('card-state').textContent).toBe('Not started');
    }
  });

  it('flipping a card without Prove it still marks it seen', () => {
    window.localStorage.removeItem(PROGRESS_KEY);
    renderDeck();
    fireEvent.click(cardEl('B1·1'));
    expect(within(cardEl('B1·1')).getByTestId('card-state').textContent).toBe('Seen');
    expect(stored()['B1·1'].state).toBe('seen');
  });

  it('a mapped card without a check question goes straight to puzzle 1', async () => {
    renderDeck();
    fireEvent.click(cardEl('I1·1'));
    fireEvent.click(within(cardEl('I1·1')).getByTestId('prove-cta'));
    expect(screen.getByRole('dialog', { name: /Prove it: I1·1 EN/ })).toBeTruthy();
    expect(session().querySelector('[data-square]')).toBeNull();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const url = new URL(String(fetchMock.mock.calls[0][0]), 'http://x');
    expect(url.searchParams.get('themes')).toBe('zugzwang');
    expect(url.searchParams.get('rating')).toBe('2150');
    await waitFor(() => expect(screen.getByTestId('tug-board').dataset.puzzle).toBe('s1p1'), { timeout: 2000 });
  });

  it('flip → seen, Prove it opens without flipping, check gate, puzzles, 4/5 earns', async () => {
    window.localStorage.removeItem(PROGRESS_KEY);
    renderDeck();
    const pin = cardEl('E1·1');
    fireEvent.click(pin);
    expect(pin.getAttribute('data-flipped')).toBe('true');
    expect(within(pin).getByTestId('card-state').textContent).toBe('Seen');
    expect(stored()['E1·1'].state).toBe('seen');

    fireEvent.click(within(pin).getByTestId('prove-cta'));
    expect(pin.getAttribute('data-flipped')).toBe('true');
    expect(screen.getByRole('dialog', { name: /Prove it: E1·1 EN/ })).toBeTruthy();
    expect(new URL(window.location.href).searchParams.get('prove')).toBe('E1·1');
    expect(status()).toBe('Tap the pinned piece');
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(String(fetchMock.mock.calls[0][0])).toContain('themes=pin');

    tapSquare('h8');
    expect(status()).toBe('Not that one. Look again.');
    expect(screen.queryByTestId('tug-board')).toBeNull();
    tapSquare('f6');
    const board = screen.getByTestId('tug-board');
    expect(board.dataset.puzzle).toBe('example:E1·1');
    await waitFor(() => expect(screen.getByTestId('tug-board').dataset.puzzle).toBe('s1p1'), { timeout: 2000 });

    // Puzzle 1 wrong: red dot, hint lit, the board stays playable, Show example swaps the board, Next moves on.
    fireEvent.click(screen.getByText('blunder'));
    const dots = () => [...screen.getByTestId('prove-dots').children].map((li) => li.getAttribute('data-result'));
    expect(dots()[0]).toBe('fail');
    expect(screen.getByTestId('tug-board').dataset.disabled).toBe('false');
    expect(status()).toBe('Not the move. Try again, or look at the example.');
    fireEvent.click(screen.getByText('blunder'));
    expect(dots()[0]).toBe('fail');
    expect(dots()[1]).toBe('todo');
    const showExample = screen.getByRole('button', { name: 'Show example' });
    expect(showExample.getAttribute('data-hint')).toBe('true');
    fireEvent.click(showExample);
    expect(screen.getByTestId('prove-example')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Next puzzle' }));
    expect(screen.queryByTestId('prove-example')).toBeNull();

    for (let i = 2; i <= 5; i++) {
      expect(screen.getByTestId('tug-board').dataset.puzzle).toBe(`s1p${i}`);
      fireEvent.click(screen.getByText('solve'));
      await waitFor(() => expect(screen.queryByTestId('tug-board')?.dataset.puzzle ?? 'none').not.toBe(`s1p${i}`), { timeout: 2000 });
    }
    expect(dots()).toEqual(['fail', 'pass', 'pass', 'pass', 'pass']);
    expect(status()).toBe('Passed · 1/4 skills');
    expect(screen.getByTestId('prove-diagram')).toBeTruthy();
    expect(stored()['E1·1']).toMatchObject({ state: 'earned', attempts: 1 });

    fireEvent.click(screen.getByRole('button', { name: 'Back to cards' }));
    await waitFor(() => expect(screen.queryByTestId('prove-session')).toBeNull());
    expect(within(cardEl('E1·1')).getByTestId('card-state').textContent).toBe('Passed');
    expect(new URL(window.location.href).searchParams.get('prove')).toBeNull();
  }, 15000);

  it('deep link opens the session; Esc closes; fetch failure shows retry', async () => {
    fetchMock.mockImplementationOnce(async () => ({ ok: false, json: async () => ({}) }) as unknown as Response);
    renderDeck('E1·1');
    expect(session()).toBeTruthy();
    tapSquare('f6');
    await waitFor(() => expect(screen.getByTestId('prove-error')).toBeTruthy());
    fireEvent.click(within(screen.getByTestId('prove-error')).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.getByTestId('tug-board')).toBeTruthy());
    expect(fetchMock).toHaveBeenCalledTimes(2);

    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('prove-session')).toBeNull());
  });

  it('3/5 → reread flips the card back; the next attempt excludes served puzzles', async () => {
    renderDeck('E1·1');
    tapSquare('f6');
    await waitFor(() => expect(screen.getByTestId('tug-board').dataset.puzzle).toBe('s1p1'), { timeout: 2000 });
    for (const outcome of ['blunder', 'blunder', 'solve', 'solve', 'solve']) {
      const before = screen.getByTestId('tug-board').dataset.puzzle;
      fireEvent.click(screen.getByText(outcome));
      if (outcome === 'blunder') fireEvent.click(screen.getByRole('button', { name: /Next puzzle|See result/ }));
      await waitFor(() => expect(screen.queryByTestId('tug-board')?.dataset.puzzle ?? 'none').not.toBe(before), { timeout: 2000 });
    }
    expect(status()).toBe('3/5. Reread the card and try a new set.');
    fireEvent.click(screen.getByRole('button', { name: 'Reread the card' }));
    await waitFor(() => expect(screen.queryByTestId('prove-session')).toBeNull());
    expect(cardEl('E1·1').getAttribute('data-flipped')).toBe('true');

    await act(async () => fireEvent.click(within(cardEl('E1·1')).getByTestId('prove-cta')));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    const exclude = new URL(String(fetchMock.mock.calls[1][0]), 'http://x').searchParams.get('exclude')!.split(',');
    expect(exclude).toEqual(['s1p1', 's1p2', 's1p3', 's1p4', 's1p5']);
  }, 15000);
});
