// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import en from '../../../../messages/en.json';
import type { TugPuzzle } from '@/lib/tug-of-war/types';
import { DECK_MESSAGES } from '../messages';
import PatternCardDeck from '../PatternCardDeck';
import { PROGRESS_KEY } from '../progress';
import { card } from './fixtures';

// chessground needs a real layout; the stub exposes the puzzle and the two outcomes.
vi.mock('@/components/tug-of-war/TugBoard', () => ({
  default: ({ puzzle, disabled, layoutKey, onSolved, onWrong }: { puzzle: TugPuzzle; disabled?: boolean; layoutKey?: number; onSolved: () => void; onWrong: () => void }) => (
    <div data-testid="tug-board" data-puzzle={puzzle.id} data-disabled={String(!!disabled)} data-layout-key={layoutKey}>
      <button type="button" onClick={onSolved}>solve</button>
      <button type="button" onClick={onWrong}>blunder</button>
    </div>
  ),
}));

// One static positional set: taps on d5 (square) and the d-file, moves played on the stub board.
vi.mock('../positional-exercises', () => {
  const source = { white: 'Karpov,Anatoly', black: 'Kasparov,Garry', event: 'WCh', year: 1985 };
  const ex = (id: string, type: 'tap' | 'move', answer: string) => ({
    id, fen: '6k1/8/8/3p4/8/8/8/6K1 w - - 0 1', type, answer, source, gap: type === 'move' ? 1 : null,
  });
  return {
    POSITIONAL_SPECS: {
      'A3·4': {
        prompts: { tap: { en: 'Tap the isolated pawn', ru: 'r', kk: 'k' }, move: { en: 'Win the pawn', ru: 'r', kk: 'k' } },
        exercises: [ex('t1', 'tap', 'd5'), ex('t2', 'tap', 'd'), ex('m1', 'move', 'g1g2'), ex('m2', 'move', 'g1g2'), ex('m3', 'move', 'g1g2')],
      },
      // A move-only card: no tap prompt.
      'B2·1': {
        prompts: { move: { en: 'Use your kingside space', ru: 'r', kk: 'k' } },
        exercises: ['s1', 's2', 's3', 's4', 's5'].map((id) => ex(id, 'move', 'g1g2')),
      },
    },
  };
});

const PIN = card('E1·1', 'ivory', { fen: '1k5r/ppp2p2/5npp/8/8/P7/1PP3PP/1K2B1R1' });
// A mapped card with no check question (Endgame, zugzwang).
const ZUGZWANG = card('I1·1', 'noir', { fen: '8/8/8/2p5/5R2/kp6/pn4K1/7Q' });
const ISOLATED = card('A3·4', 'gold', { fen: '3r2k1/8/p5pb/1p1p1p2/8/P1P3P1/1PK4P/3R1B2' });
const SPACE = card('B2·1', 'royal', { fen: 'r3nrk1/3qbpp1/2p3b1/p2pP2p/P2P3P/1PB3Q1/1N2B2K/2R2R2' });
const DECK = [card('A1·1', 'ivory'), PIN, card('B1·1', 'gold'), ZUGZWANG, ISOLATED];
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

const renderDeck = (initialProve: string | null = null, cards = DECK) =>
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <PatternCardDeck messages={DECK_MESSAGES} cards={cards} initialLevel="all" initialLang="en" initialProve={initialProve} />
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

  it('tells the board to re-measure once the panel has grown into place', async () => {
    renderDeck();
    fireEvent.click(cardEl('I1·1'));
    fireEvent.click(within(cardEl('I1·1')).getByTestId('prove-cta'));
    await waitFor(() => expect(screen.getByTestId('tug-board').dataset.layoutKey).toBe('1'));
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
    expect(status()).toBe('Passed · 1/5 skills');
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

  it('a positional card deals static exercises: tap the square, then find the move, no fetch', async () => {
    window.localStorage.removeItem(PROGRESS_KEY);
    renderDeck();
    expect(within(cardEl('A3·4')).getByText('5 puzzles')).toBeTruthy();
    fireEvent.click(within(cardEl('A3·4')).getByTestId('prove-cta'));
    // No check question: straight to the first tap exercise.
    await waitFor(() => expect(status()).toBe('Tap the isolated pawn'), { timeout: 2000 });
    expect(screen.getByTestId('prove-source').textContent).toBe('Karpov – Kasparov, 1985');

    const dots = () => [...screen.getByTestId('prove-dots').children].map((li) => li.getAttribute('data-result'));
    // Item 1 is a tap: a wrong square scores it as failed but the student keeps tapping until right.
    tapSquare('a1');
    expect(dots()[0]).toBe('fail');
    expect(status()).toBe('Not that square. Try again, or look at the example.');
    expect(session().querySelectorAll('[data-testid="card-mark"]').length).toBe(0);
    tapSquare('b2');
    tapSquare('d5');
    expect(status()).toBe('Solved!');
    expect(dots()[0]).toBe('fail');
    expect(session().querySelectorAll('[data-testid="card-mark"]').length).toBeGreaterThan(0);

    // Item 2 is a move on the puzzle board, with the move prompt.
    await waitFor(() => expect(status()).toBe('White to move · Win the pawn'), { timeout: 2000 });
    fireEvent.click(screen.getByText('solve'));
    await waitFor(() => expect(status()).toBe('Tap the isolated pawn'), { timeout: 2000 });

    // Item 3 is the other tap (d5 or the d-file): d5 answers both.
    tapSquare('d5');
    expect(dots()[2]).toBe('pass');
    await waitFor(() => expect(screen.queryByTestId('tug-board')).toBeTruthy(), { timeout: 2000 });
    for (let i = 4; i <= 5; i++) {
      fireEvent.click(screen.getByText('solve'));
      await waitFor(() => expect(dots()[i - 1]).toBe('pass'), { timeout: 2000 });
      await waitFor(() => expect(dots()[i] ?? 'done').not.toBe('todo'), { timeout: 2000 });
    }
    await waitFor(() => expect(status()).toBe('Passed · 1/5 skills'), { timeout: 2000 });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(stored()['A3·4']).toMatchObject({ state: 'earned', attempts: 1 });
  }, 15000);

  it('a move-only positional card deals five find-the-move exercises', async () => {
    window.localStorage.removeItem(PROGRESS_KEY);
    renderDeck(null, [SPACE]);
    expect(within(cardEl('B2·1')).getByText('5 puzzles')).toBeTruthy();
    fireEvent.click(within(cardEl('B2·1')).getByTestId('prove-cta'));
    await waitFor(() => expect(status()).toBe('White to move · Use your kingside space'), { timeout: 2000 });
    expect(session().querySelector('[data-square]')).toBeNull();
    const dots = () => [...screen.getByTestId('prove-dots').children].map((li) => li.getAttribute('data-result'));
    for (let i = 1; i <= 5; i++) {
      await waitFor(() => expect(screen.getByTestId('tug-board').dataset.disabled).toBe('false'), { timeout: 2000 });
      fireEvent.click(screen.getByText('solve'));
      await waitFor(() => expect(dots()[i - 1]).toBe('pass'), { timeout: 2000 });
    }
    await waitFor(() => expect(status()).toMatch(/^Passed/), { timeout: 2000 });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(stored()['B2·1']).toMatchObject({ state: 'earned', attempts: 1 });
  }, 15000);
});
