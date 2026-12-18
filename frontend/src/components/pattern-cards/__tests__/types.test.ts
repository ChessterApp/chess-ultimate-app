import { describe, it, expect } from 'vitest';
import {
  THEMES,
  cardLangForLocale,
  chipCounts,
  filterDeck,
  matchesQuery,
  parseLang,
  parseLevel,
  parseQuery,
  parseTheme,
  themeOf,
  toDeck,
  type DeckFilter,
} from '../types';
import { row, themedCard } from './fixtures';

describe('toDeck', () => {
  it('orders by level ivory → noir, then group code, then seq', () => {
    const deck = toDeck([
      row('A1·2', 'noir'),
      row('B2·10', 'gold'),
      row('B2·2', 'gold'),
      row('A3·1', 'gold'),
      row('C1·1', 'ivory'),
      row('A1·1', 'royal'),
    ]);
    expect(deck.map((c) => c.card_id)).toEqual(['C1·1', 'A3·1', 'B2·2', 'B2·10', 'A1·1', 'A1·2']);
  });

  it('drops non-published, level-less and incomplete rows', () => {
    const deck = toDeck([
      row('A1·1', 'ivory'),
      row('A1·2', 'ivory', { status: 'draft' }),
      row('A1·3', 'ivory', { status: 'review' }),
      row('A1·4', null),
      row('A1·5', 'ivory', { title: { en: 'only en' } }),
    ]);
    expect(deck.map((c) => c.card_id)).toEqual(['A1·1']);
  });

  it('splits text per language and the board out of body', () => {
    const [c] = toDeck([row('A1·1', 'ivory')]);
    expect(c.text.ru.idea).toBe('Idea-ru');
    expect(c.board).toEqual({ hero: 'pawn', arrows: [['e2', 'e4']], marks: ['d5'] });
  });
});

describe('params', () => {
  it('maps the app locale to a card language', () => {
    expect(cardLangForLocale('kz')).toBe('kk');
    expect(cardLangForLocale('ru')).toBe('ru');
    expect(cardLangForLocale('en')).toBe('en');
    expect(cardLangForLocale('de')).toBe('en');
  });

  it('parses level and lang from the URL', () => {
    expect(parseLevel('gold')).toBe('gold');
    expect(parseLevel('purple')).toBe('all');
    expect(parseLevel(undefined)).toBe('all');
    expect(parseLang('kk')).toBe('kk');
    expect(parseLang('kz')).toBeNull();
  });

  it('parses theme and query from the URL', () => {
    expect(parseTheme('tactics')).toBe('tactics');
    expect(parseTheme('rooks-queen')).toBe('rooks-queen');
    expect(parseTheme('Tactics')).toBeNull();
    expect(parseTheme('rooks')).toBeNull();
    expect(parseTheme(undefined)).toBeNull();
    expect(parseQuery('  fork ')).toBe('fork');
    expect(parseQuery(undefined)).toBe('');
    expect(parseQuery('x'.repeat(300))).toHaveLength(100);
  });
});

// Every English category in backend/data/pattern_cards_content/batch*.json.
const CATEGORY_THEMES: [string, string][] = [
  ['Checkmate', 'checkmate'],
  ['Tactics', 'tactics'],
  ['Endgame', 'endgame'],
  ['Pawn structure', 'pawn-structure'],
  ['Minor pieces', 'minor-pieces'],
  ['Squares and files', 'squares-files'],
  ['Passed pawns', 'passed-pawns'],
  ['Rooks', 'rooks-queen'],
  ['Queen', 'rooks-queen'],
  ['Sacrifices', 'sacrifices'],
  ['Material', 'material'],
  ['Center', 'center'],
  ['Space', 'center'],
  ['Openings', 'openings'],
  ['Development', 'openings'],
  ['King safety', 'king-safety'],
  ['King', 'king-safety'],
  ['Body & Mind', 'body-mind'],
  ['Attack', 'attack'],
  ['Saving the game', 'saving-game'],
];
const t3 = (s: string) => ({ en: s, ru: `${s} ru`, kk: `${s} kk` });

describe('themeOf', () => {
  it('maps all 20 English categories onto exactly the 16 themes', () => {
    expect(CATEGORY_THEMES).toHaveLength(20);
    for (const [category, theme] of CATEGORY_THEMES) {
      expect(themeOf(themedCard('A1·1', 'ivory', category, t3('x'))), category).toBe(theme);
    }
    expect(new Set(CATEGORY_THEMES.map(([, th]) => th))).toEqual(new Set(THEMES));
    expect(THEMES).toHaveLength(16);
  });

  it('returns null for an unknown category', () => {
    expect(themeOf(themedCard('A1·1', 'ivory', 'Juggling', t3('x')))).toBeNull();
    expect(themeOf(themedCard('A1·1', 'ivory', 'tactics', t3('x')))).toBeNull();
    expect(themeOf(themedCard('A1·1', 'ivory', 'toString', t3('x')))).toBeNull();
  });
});

const DECK = [
  themedCard('A1·1', 'ivory', 'Tactics', { en: 'The fork', ru: 'Вилка', kk: 'Айыр' }),
  themedCard('A1·2', 'ivory', 'Checkmate', { en: 'Back-rank mate', ru: 'Мат по последней горизонтали', kk: 'Соңғы көлденең мат' }),
  themedCard('B1·1', 'gold', 'Tactics', { en: 'Knight fork', ru: 'Ход конём', kk: 'Ат айыры' }),
  themedCard('C1·1', 'royal', 'Rooks', { en: 'Rook on the seventh', ru: 'Ладья на седьмой', kk: 'Жетінші қатардағы тура' }),
  themedCard('C1·2', 'royal', 'Queen', { en: 'Queen and fork', ru: 'Ферзь', kk: 'Уәзір' }),
  themedCard('D1·1', 'noir', 'Juggling', { en: 'Mystery', ru: 'Загадка', kk: 'Жұмбақ' }),
];
const f = (over: Partial<DeckFilter> = {}): DeckFilter => ({ level: 'all', theme: null, query: '', lang: 'en', ...over });
const ids = (cards: { card_id: string }[]) => cards.map((c) => c.card_id);

describe('matchesQuery', () => {
  it('is case-insensitive over title + idea in the chosen language', () => {
    const [fork] = DECK;
    expect(matchesQuery(fork, 'FORK', 'en')).toBe(true);
    expect(matchesQuery(fork, 'fork idea', 'en')).toBe(true);
    expect(matchesQuery(fork, 'вилка', 'ru')).toBe(true);
    expect(matchesQuery(fork, 'вилка', 'en')).toBe(false);
    expect(matchesQuery(fork, 'айыр', 'kk')).toBe(true);
    expect(matchesQuery(fork, 'Body-en', 'en')).toBe(false);
    expect(matchesQuery(fork, '   ', 'en')).toBe(true);
  });

  it('treats ё and е as the same letter', () => {
    expect(matchesQuery(DECK[2], 'ход конем', 'ru')).toBe(true);
  });
});

describe('filterDeck', () => {
  it('shows everything with no filters, unknown themes included', () => {
    expect(ids(filterDeck(DECK, f()))).toEqual(ids(DECK));
  });

  it('intersects level, theme and query', () => {
    expect(ids(filterDeck(DECK, f({ theme: 'tactics' })))).toEqual(['A1·1', 'B1·1']);
    expect(ids(filterDeck(DECK, f({ theme: 'tactics', level: 'gold' })))).toEqual(['B1·1']);
    expect(ids(filterDeck(DECK, f({ theme: 'rooks-queen' })))).toEqual(['C1·1', 'C1·2']);
    expect(ids(filterDeck(DECK, f({ query: 'fork' })))).toEqual(['A1·1', 'B1·1', 'C1·2']);
    expect(ids(filterDeck(DECK, f({ query: 'fork', theme: 'tactics', level: 'ivory' })))).toEqual(['A1·1']);
    expect(ids(filterDeck(DECK, f({ query: 'fork', theme: 'checkmate' })))).toEqual([]);
    expect(ids(filterDeck(DECK, f({ query: 'айыр', lang: 'kk' })))).toEqual(['A1·1', 'B1·1']);
  });
});

describe('chipCounts', () => {
  it('counts every card with no filters', () => {
    const { levels, themes } = chipCounts(DECK, f());
    expect(levels).toEqual({ all: 6, ivory: 2, gold: 1, royal: 2, noir: 1 });
    expect(themes.all).toBe(6);
    expect(themes.tactics).toBe(2);
    expect(themes['rooks-queen']).toBe(2);
    expect(themes.endgame).toBe(0);
  });

  it('counts each row against the other active filters only', () => {
    const { levels, themes } = chipCounts(DECK, f({ level: 'ivory', theme: 'tactics' }));
    // Level chips ignore the level, keep the theme.
    expect(levels).toEqual({ all: 2, ivory: 1, gold: 1, royal: 0, noir: 0 });
    // Theme chips ignore the theme, keep the level.
    expect(themes.all).toBe(2);
    expect(themes.tactics).toBe(1);
    expect(themes.checkmate).toBe(1);
    expect(themes['rooks-queen']).toBe(0);
  });

  it('applies the query to both rows', () => {
    const { levels, themes } = chipCounts(DECK, f({ query: 'fork' }));
    expect(levels).toEqual({ all: 3, ivory: 1, gold: 1, royal: 1, noir: 0 });
    expect(themes).toMatchObject({ all: 3, tactics: 2, 'rooks-queen': 1, checkmate: 0 });
  });
});
