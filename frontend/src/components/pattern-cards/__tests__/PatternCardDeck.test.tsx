// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import React from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import en from '../../../../messages/en.json';
import { DECK_MESSAGES } from '../messages';
import PatternCardDeck from '../PatternCardDeck';
import type { CardLang, Level, PatternCard, Theme } from '../types';
import { card, quoteCard, themedCard } from './fixtures';

const DECK = [
  card('A1·1', 'ivory'),
  card('A1·2', 'ivory'),
  card('B1·1', 'gold'),
  card('C1·1', 'royal'),
  quoteCard('D4·1'),
];

beforeEach(() => window.history.replaceState(null, '', '/cards'));
afterEach(cleanup);

function renderDeck(initialLevel: Level | 'all' = 'all', initialLang: CardLang = 'en') {
  return render(
    <NextIntlClientProvider locale="en" messages={en}>
      <PatternCardDeck messages={DECK_MESSAGES} cards={DECK} initialLevel={initialLevel} initialLang={initialLang} />
    </NextIntlClientProvider>,
  );
}

const THEMED = [
  themedCard('A1·1', 'ivory', 'Tactics', { en: 'The fork', ru: 'Вилка', kk: 'Айыр' }),
  themedCard('A1·2', 'ivory', 'Checkmate', { en: 'Back-rank mate', ru: 'Мат по последней', kk: 'Соңғы қатар маты' }),
  themedCard('B1·1', 'gold', 'Tactics', { en: 'Knight fork', ru: 'Конь и вилка', kk: 'Ат айыры' }),
  themedCard('C1·1', 'royal', 'Queen', { en: 'Queen raid', ru: 'Рейд ферзя', kk: 'Уәзір рейді' }),
];

function renderThemed(
  props: { initialLevel?: Level | 'all'; initialTheme?: Theme | null; initialQuery?: string; initialLang?: CardLang } = {},
  cards: PatternCard[] = THEMED,
) {
  return render(
    <NextIntlClientProvider locale="en" messages={en}>
      <PatternCardDeck messages={DECK_MESSAGES} cards={cards} initialLevel="all" initialLang="en" {...props} />
    </NextIntlClientProvider>,
  );
}

const themeButton = (name: RegExp) => within(screen.getByTestId('cards-themes')).getByRole('button', { name });
const param = (k: string) => new URL(window.location.href).searchParams.get(k);
const levelButton = (name: RegExp) => within(screen.getByTestId('cards-levels')).getByRole('button', { name });
// aria-label: "<title>, <card id>. <side>"
const shownIds = () => screen.getAllByTestId('pattern-card').map((el) => /, (\S+)\. /.exec(el.getAttribute('aria-label')!)![1]);

describe('PatternCardDeck', () => {
  it('shows counts per level', () => {
    renderDeck();
    expect(levelButton(/^All/).textContent).toBe('All5');
    expect(levelButton(/^Ivory/).textContent).toBe('Ivory2');
    expect(levelButton(/^Gold/).textContent).toBe('Gold1');
    expect(levelButton(/^Royal/).textContent).toBe('Royal1');
    expect(levelButton(/^Noir/).textContent).toBe('Noir1');
    expect(screen.getAllByTestId('pattern-card')).toHaveLength(5);
  });

  it('filters to one level and writes ?level= to the URL', () => {
    renderDeck();
    fireEvent.click(levelButton(/^Ivory/));
    expect(levelButton(/^Ivory/).getAttribute('aria-pressed')).toBe('true');
    expect(shownIds()).toEqual(['A1·1', 'A1·2']);
    expect(new URL(window.location.href).searchParams.get('level')).toBe('ivory');
    fireEvent.click(levelButton(/^All/));
    expect(shownIds()).toHaveLength(5);
    expect(new URL(window.location.href).searchParams.get('level')).toBeNull();
  });

  it('starts on the level from the URL', () => {
    renderDeck('gold');
    expect(shownIds()).toEqual(['B1·1']);
  });

  it('switches language without reloading the deck and writes ?lang=', () => {
    renderDeck('all', 'ru');
    expect(screen.getAllByText('A1·1 RU')).toHaveLength(2);
    fireEvent.click(within(screen.getByTestId('cards-lang')).getByRole('radio', { name: 'Қазақша' }));
    expect(screen.queryByText('A1·1 RU')).toBeNull();
    expect(screen.getAllByText('A1·1 KK')).toHaveLength(2);
    expect(new URL(window.location.href).searchParams.get('lang')).toBe('kk');
  });

  it('shows an empty state when nothing is published', () => {
    render(
      <NextIntlClientProvider locale="en" messages={en}>
        <PatternCardDeck messages={DECK_MESSAGES} cards={[]} initialLevel="all" initialLang="en" />
      </NextIntlClientProvider>,
    );
    expect(screen.getByText(en.patternCards.empty)).toBeTruthy();
  });

  it('opens pre-filtered from initialTheme + initialQuery', () => {
    renderThemed({ initialTheme: 'tactics', initialQuery: 'knight' });
    expect(shownIds()).toEqual(['B1·1']);
    expect(themeButton(/^Tactics/).getAttribute('aria-pressed')).toBe('true');
    expect((screen.getByTestId('cards-search') as HTMLInputElement).value).toBe('knight');
  });

  it('combines level and theme, with counts from the other filters', () => {
    renderThemed({ initialLevel: 'ivory' });
    expect(themeButton(/^All/).textContent).toBe('All2');
    expect(themeButton(/^Tactics/).textContent).toBe('Tactics1');
    expect((themeButton(/^Rooks & Queen/) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(themeButton(/^Tactics/));
    expect(shownIds()).toEqual(['A1·1']);
    expect(param('theme')).toBe('tactics');
    expect(levelButton(/^Gold/).textContent).toBe('Gold1');
    expect((levelButton(/^Royal/) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(themeButton(/^All/));
    expect(shownIds()).toEqual(['A1·1', 'A1·2']);
    expect(param('theme')).toBeNull();
  });

  it('searches the selected card language and writes ?q=', () => {
    renderThemed({ initialLang: 'ru' });
    fireEvent.change(screen.getByTestId('cards-search'), { target: { value: 'ВИЛКА' } });
    expect(shownIds()).toEqual(['A1·1', 'B1·1']);
    expect(param('q')).toBe('ВИЛКА');
    fireEvent.click(screen.getByRole('button', { name: DECK_MESSAGES.ru.clearSearch }));
    expect(shownIds()).toHaveLength(4);
    expect(param('q')).toBeNull();
  });

  it('shows a no-match state whose reset clears every filter', () => {
    window.history.replaceState(null, '', '/cards?level=gold&theme=checkmate&q=zzz');
    renderThemed({ initialLevel: 'gold', initialTheme: 'checkmate', initialQuery: 'zzz' });
    expect(screen.queryAllByTestId('pattern-card')).toHaveLength(0);
    expect(screen.getByText(en.patternCards.noMatches)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: en.patternCards.resetFilters }));
    expect(shownIds()).toHaveLength(4);
    expect(window.location.search).toBe('');
  });
});
