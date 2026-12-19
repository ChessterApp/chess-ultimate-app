// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import en from '../../../../messages/en.json';
import ru from '../../../../messages/ru.json';
import kz from '../../../../messages/kz.json';
import type { TugPuzzle } from '@/lib/tug-of-war/types';
import { DECK_MESSAGES } from '../messages';
import PatternCardDeck from '../PatternCardDeck';
import { POSITIONAL_SPECS } from '../positional-exercises';
import { PROGRESS_KEY } from '../progress';
import { PROVE_SPECS } from '../prove-specs';
import { CARD_LANGS, type CardLang } from '../types';
import { card } from './fixtures';

vi.mock('@/components/tug-of-war/TugBoard', () => ({
  default: ({ puzzle, onSolved, onWrong }: { puzzle: TugPuzzle; onSolved: () => void; onWrong: () => void }) => (
    <div data-testid="tug-board" data-puzzle={puzzle.id}>
      <button type="button" onClick={onSolved}>solve</button>
      <button type="button" onClick={onWrong}>blunder</button>
    </div>
  ),
}));

// E1·1 has a check question (Tap the pinned piece, f6) in PROVE_SPECS.
const PIN = card('E1·1', 'ivory', { fen: '1k5r/ppp2p2/5npp/8/8/P7/1PP3PP/1K2B1R1' });
const DECK = [card('A1·1', 'ivory'), PIN, card('B1·1', 'gold')];
const APP_MESSAGES = { en, ru, kz };

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  window.history.replaceState(null, '', '/cards');
  window.localStorage.removeItem(PROGRESS_KEY);
  fetchMock = vi.fn(async () => {
    const n = fetchMock.mock.calls.length;
    const puzzles = [1, 2, 3, 4, 5, 6].map((i) => ({ id: `s${n}p${i}`, fen: '8/8/8/8/8/8/8/K6k w - - 0 1', moves: ['a1a2'], rating: 800, themes: ['pin'] }));
    return { ok: true, json: async () => ({ puzzles }) } as unknown as Response;
  });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const renderDeck = (appLocale: keyof typeof APP_MESSAGES, lang: CardLang) =>
  render(
    <NextIntlClientProvider locale={appLocale} messages={APP_MESSAGES[appLocale]}>
      <PatternCardDeck cards={DECK} messages={DECK_MESSAGES} initialLevel="all" initialLang={lang} />
    </NextIntlClientProvider>,
  );

const CYRILLIC = /[Ѐ-ӿ]/;
const cardEl = (id: string) => screen.getAllByTestId('pattern-card').find((el) => el.dataset.cardId === id)!;
const status = () => screen.getByTestId('prove-status').textContent;
const tapSquare = (sq: string) => fireEvent.click(screen.getByTestId('prove-session').querySelector(`[data-square="${sq}"]`)!);
const dots = () => [...screen.getByTestId('prove-dots').children].map((li) => li.getAttribute('data-result'));

/** Visible text plus every label attribute; the picker's language endonyms are exempt. */
function rendered(): string {
  const out = [document.body.textContent ?? ''];
  for (const el of document.body.querySelectorAll('*')) {
    if (el.closest('[data-testid="cards-lang"]')) continue;
    for (const a of ['aria-label', 'placeholder', 'title']) out.push(el.getAttribute(a) ?? '');
  }
  return out.join('\n');
}

const leaves = (o: object, prefix = ''): [string, string][] =>
  Object.entries(o).flatMap(([k, v]) => (typeof v === 'string' ? [[`${prefix}${k}`, v] as [string, string]] : leaves(v, `${prefix}${k}.`)));

/** Static fragments (ICU args stripped) of English UI strings that differ in Russian. */
const ENGLISH_UI = (() => {
  const ruMap = new Map(leaves(DECK_MESSAGES.ru));
  return leaves(DECK_MESSAGES.en)
    .filter(([k, v]) => ruMap.get(k) !== v)
    .flatMap(([, v]) => v.split(/\{[^}]*\}/))
    .map((s) => s.replace(/^[\s·:.,/]+|[\s·:.,/]+$/g, ''))
    .filter((s) => s.length >= 4);
})();

async function openPin() {
  fireEvent.click(cardEl('E1·1'));
  fireEvent.click(within(cardEl('E1·1')).getByTestId('prove-cta'));
}

/** Play the five puzzles: 'w' = wrong then Next, 's' = solve. */
async function play(outcomes: string, next: RegExp) {
  for (const o of outcomes) {
    const before = screen.getByTestId('tug-board').dataset.puzzle;
    if (o === 'w') {
      fireEvent.click(screen.getByText('blunder'));
      fireEvent.click(screen.getByRole('button', { name: next }));
    } else fireEvent.click(screen.getByText('solve'));
    await waitFor(() => expect(screen.queryByTestId('tug-board')?.dataset.puzzle ?? 'none').not.toBe(before), { timeout: 2000 });
  }
}

describe('the card picker drives every string on /cards', () => {
  it('app ru + picker en: deck, card front/back and a whole session have no Cyrillic', async () => {
    renderDeck('ru', 'en');
    const snapshots: string[] = [rendered()];
    expect(screen.getByText(en.patternCards.title)).toBeTruthy();
    expect(screen.getByTestId('cards-search').getAttribute('placeholder')).toBe(en.patternCards.searchPlaceholder);

    // No-match state.
    fireEvent.change(screen.getByTestId('cards-search'), { target: { value: 'zzz' } });
    expect(screen.getByText(en.patternCards.noMatches)).toBeTruthy();
    snapshots.push(rendered());
    fireEvent.click(screen.getByText(en.patternCards.resetFilters));

    await openPin();
    snapshots.push(rendered());
    expect(status()).toBe('Tap the pinned piece');
    tapSquare('h8');
    expect(status()).toBe(en.patternCards.prove.checkWrong);
    snapshots.push(rendered());
    tapSquare('f6');
    snapshots.push(rendered());
    await waitFor(() => expect(screen.getByTestId('tug-board').dataset.puzzle).toBe('s1p1'), { timeout: 2000 });
    expect(status()).toBe(en.patternCards.prove.whiteToMove);
    fireEvent.click(screen.getByText('blunder'));
    expect(status()).toBe(en.patternCards.prove.wrong);
    fireEvent.click(screen.getByRole('button', { name: en.patternCards.prove.showExample }));
    expect(screen.getByRole('button', { name: en.patternCards.prove.backToPuzzle })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Read card/ }));
    snapshots.push(rendered());
    fireEvent.click(screen.getByRole('button', { name: en.patternCards.prove.next }));
    await play('ssss', /Next puzzle|See result/);
    expect(status()).toBe('Passed · 1/3 skills');
    snapshots.push(rendered());
    fireEvent.click(screen.getByRole('button', { name: en.patternCards.prove.backToDeck }));
    await waitFor(() => expect(screen.queryByTestId('prove-session')).toBeNull());
    expect(within(cardEl('E1·1')).getByTestId('card-state').textContent).toBe('Passed');

    // A failed run.
    await openPin();
    tapSquare('f6');
    await waitFor(() => expect(screen.getByTestId('tug-board').dataset.puzzle).toBe('s2p1'), { timeout: 2000 });
    await play('wwwss', /Next puzzle|See result/);
    expect(status()).toBe('2/5. Reread the card and try a new set.');
    snapshots.push(rendered());

    for (const text of snapshots) expect(text).not.toMatch(CYRILLIC);
  }, 20000);

  it('app en + picker ru: Russian UI strings, no English ones', async () => {
    const { prove } = DECK_MESSAGES.ru;
    renderDeck('en', 'ru');
    expect(screen.getByText(DECK_MESSAGES.ru.title)).toBeTruthy();
    expect(screen.getByText(DECK_MESSAGES.ru.subtitle)).toBeTruthy();
    expect(within(cardEl('A1·1')).getByTestId('card-state').textContent).toBe(prove.state.unseen);
    expect(within(cardEl('E1·1')).getByText('5 задач')).toBeTruthy();
    const snapshots: string[] = [rendered()];

    await openPin();
    expect(within(cardEl('E1·1')).getByTestId('prove-cta').textContent).toBe(prove.cta);
    expect(status()).toBe('Нажмите на связанную фигуру');
    expect(screen.getByRole('button', { name: prove.close })).toBeTruthy();
    tapSquare('f6');
    await waitFor(() => expect(screen.getByTestId('tug-board').dataset.puzzle).toBe('s1p1'), { timeout: 2000 });
    expect(status()).toBe(prove.whiteToMove);
    fireEvent.click(screen.getByText('blunder'));
    expect(status()).toBe(prove.wrong);
    expect(screen.getByRole('button', { name: prove.showExample })).toBeTruthy();
    snapshots.push(rendered());
    fireEvent.click(screen.getByRole('button', { name: prove.next }));
    await play('ssss', new RegExp(`${prove.next}|${prove.finish}`));
    expect(status()).toBe('Пройдено · 1/3 навыков');
    expect(screen.getByRole('button', { name: prove.backToDeck })).toBeTruthy();
    snapshots.push(rendered());

    for (const text of snapshots) for (const s of ENGLISH_UI) expect(text, s).not.toContain(s);
  }, 20000);

  it('switching the picker en → ru relabels an open session in place', async () => {
    renderDeck('en', 'en');
    await openPin();
    tapSquare('f6');
    await waitFor(() => expect(screen.getByTestId('tug-board').dataset.puzzle).toBe('s1p1'), { timeout: 2000 });
    fireEvent.click(screen.getByText('blunder'));
    const dialog = screen.getByRole('dialog');
    expect(screen.getByRole('button', { name: 'Show example' })).toBeTruthy();

    fireEvent.click(within(screen.getByTestId('cards-lang')).getByRole('radio', { name: 'Русский' }));
    const { prove } = DECK_MESSAGES.ru;
    expect(screen.getByRole('dialog')).toBe(dialog);
    expect(dots()[0]).toBe('fail');
    expect(screen.getByTestId('tug-board').dataset.puzzle).toBe('s1p1');
    expect(status()).toBe(prove.wrong);
    expect(screen.getByRole('button', { name: prove.showExample })).toBeTruthy();
    expect(screen.getByRole('button', { name: prove.close })).toBeTruthy();
    expect(screen.getByRole('dialog', { name: 'Докажи: E1·1 RU' })).toBe(dialog);
    expect(screen.getByText(DECK_MESSAGES.ru.title)).toBeTruthy();
    expect(new URL(window.location.href).searchParams.get('lang')).toBe('ru');
  });
});

describe('deck messages', () => {
  const keys = (o: object) => leaves(o).map(([k]) => k).sort();
  const args = (s: string) => [...s.matchAll(/\{(\w+)/g)].map((m) => m[1]).sort();

  it('en/ru/kz patternCards share one key set and the same ICU args', () => {
    const enLeaves = new Map(leaves(DECK_MESSAGES.en));
    for (const lang of CARD_LANGS) {
      expect(keys(DECK_MESSAGES[lang])).toEqual(keys(DECK_MESSAGES.en));
      for (const [k, v] of leaves(DECK_MESSAGES[lang])) expect(args(v), `${lang} ${k}`).toEqual(args(enLeaves.get(k)!));
    }
  });

  it('every check question and exercise prompt exists in all three languages', () => {
    const prompts = [
      ...Object.values(PROVE_SPECS).flatMap((s) => (s.check ? [s.check.prompt] : [])),
      ...Object.values(POSITIONAL_SPECS).flatMap((s) => (s.prompts.tap ? [s.prompts.tap, s.prompts.move] : [s.prompts.move])),
    ];
    expect(prompts.length).toBeGreaterThan(10);
    for (const p of prompts) {
      for (const lang of CARD_LANGS) expect(p[lang]?.trim(), JSON.stringify(p)).toBeTruthy();
      expect(p.en).not.toMatch(CYRILLIC);
      expect(p.ru).toMatch(CYRILLIC);
      expect(p.kk).toMatch(CYRILLIC);
    }
  });
});
