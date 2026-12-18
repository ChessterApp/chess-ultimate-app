import { describe, it, expect } from 'vitest';
import { cardLangForLocale, parseLang, parseLevel, toDeck } from '../types';
import { row } from './fixtures';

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
});
