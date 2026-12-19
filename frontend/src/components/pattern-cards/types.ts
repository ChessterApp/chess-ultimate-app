import type { HeroPiece } from './glyphs';

/** Deck levels, basic → master. Colour = level. */
export const LEVELS = ['ivory', 'gold', 'royal', 'noir'] as const;
export type Level = (typeof LEVELS)[number];

export const CARD_LANGS = ['en', 'ru', 'kk'] as const;
export type CardLang = (typeof CARD_LANGS)[number];

/** One language's back-of-card text (backend/data/pattern_cards_content/batch*.json). */
export interface CardText {
  category: string;
  idea: string;
  body: string;
  /** Two labelled columns of bullet tips: [label, items]. */
  tips?: [string, string[]][];
  /** Opening cards carry a move list instead of tips. */
  list_label?: string;
  list?: [string, string][];
  /** Board-less (Body & Mind) cards show this where the board goes. */
  quote?: string;
}

export interface CardBoard {
  hero: HeroPiece;
  arrows: [string, string][];
  marks: string[];
}

export interface PatternCard {
  card_id: string;
  group_code: string;
  seq: number;
  level: Level;
  /** Piece placement; null = no board. */
  fen: string | null;
  title: Record<CardLang, string>;
  text: Record<CardLang, CardText>;
  board: CardBoard;
}

/** A `public.pattern_cards` row as selected by the loader. */
export interface PatternCardRow {
  card_id: string;
  group_code: string;
  seq: number;
  level: string | null;
  fen: string | null;
  status: string;
  title: Partial<Record<CardLang, string>> | null;
  body: (Partial<Record<CardLang, CardText>> & { board?: Partial<CardBoard> }) | null;
}

const isLevel = (v: unknown): v is Level => (LEVELS as readonly string[]).includes(v as string);

/**
 * Published rows with text in every language, ordered level (ivory → noir),
 * then group code, then seq. Drafts and incomplete rows are dropped.
 */
export function toDeck(rows: PatternCardRow[]): PatternCard[] {
  const cards: PatternCard[] = [];
  for (const r of rows) {
    if (r.status !== 'published' || !isLevel(r.level)) continue;
    const title = r.title ?? {};
    const body = r.body ?? {};
    if (!CARD_LANGS.every((l) => title[l] && body[l])) continue;
    cards.push({
      card_id: r.card_id,
      group_code: r.group_code,
      seq: r.seq,
      level: r.level,
      fen: r.fen,
      title: title as Record<CardLang, string>,
      text: { en: body.en!, ru: body.ru!, kk: body.kk! },
      board: {
        hero: body.board?.hero ?? 'king',
        arrows: body.board?.arrows ?? [],
        marks: body.board?.marks ?? [],
      },
    });
  }
  return cards.sort(
    (a, b) =>
      LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level) ||
      a.group_code.localeCompare(b.group_code, 'en') ||
      a.seq - b.seq,
  );
}

/** App locale → card language (the app's Kazakh locale is `kz`). */
export function cardLangForLocale(locale: string): CardLang {
  if (locale === 'kz' || locale === 'kk') return 'kk';
  return locale === 'ru' ? 'ru' : 'en';
}

/** Card language → app locale, for the deck's own message provider. */
export function localeForCardLang(lang: CardLang): string {
  return lang === 'kk' ? 'kz' : lang;
}

export function parseLevel(v: string | undefined | null): Level | 'all' {
  return isLevel(v) ? v : 'all';
}

export function parseLang(v: string | undefined | null): CardLang | null {
  return (CARD_LANGS as readonly string[]).includes(v as string) ? (v as CardLang) : null;
}

/** Deck themes, keyed off the card's English `category`. Small categories are merged. */
export const THEMES = [
  'checkmate',
  'tactics',
  'endgame',
  'pawn-structure',
  'minor-pieces',
  'squares-files',
  'passed-pawns',
  'rooks-queen',
  'sacrifices',
  'material',
  'center',
  'openings',
  'king-safety',
  'body-mind',
  'attack',
  'saving-game',
] as const;
export type Theme = (typeof THEMES)[number];

const THEME_BY_CATEGORY: Record<string, Theme> = {
  Checkmate: 'checkmate',
  Tactics: 'tactics',
  Endgame: 'endgame',
  'Pawn structure': 'pawn-structure',
  'Minor pieces': 'minor-pieces',
  'Squares and files': 'squares-files',
  'Passed pawns': 'passed-pawns',
  Rooks: 'rooks-queen',
  Queen: 'rooks-queen',
  Sacrifices: 'sacrifices',
  Material: 'material',
  Center: 'center',
  Space: 'center',
  Openings: 'openings',
  Development: 'openings',
  'King safety': 'king-safety',
  King: 'king-safety',
  'Body & Mind': 'body-mind',
  Attack: 'attack',
  'Saving the game': 'saving-game',
};

/** Theme of a card, or null for a category the deck doesn't know (still listed under "All"). */
export function themeOf(card: Pick<PatternCard, 'text'>): Theme | null {
  return Object.hasOwn(THEME_BY_CATEGORY, card.text.en.category) ? THEME_BY_CATEGORY[card.text.en.category] : null;
}

export function parseTheme(v: string | undefined | null): Theme | null {
  return (THEMES as readonly string[]).includes(v as string) ? (v as Theme) : null;
}

export function parseQuery(v: string | undefined | null): string {
  return typeof v === 'string' ? v.trim().slice(0, 100) : '';
}

export interface DeckFilter {
  level: Level | 'all';
  theme: Theme | null;
  query: string;
  /** Language the query is matched in (the one the cards are shown in). */
  lang: CardLang;
}

// Lower-case and fold ё → е so "ход конем" finds "ход конём".
const fold = (s: string) => s.toLocaleLowerCase().replace(/ё/g, 'е');

/** Case-insensitive substring match on the card's title + idea in `lang`. */
export function matchesQuery(card: PatternCard, query: string, lang: CardLang): boolean {
  const q = fold(query.trim());
  return !q || fold(`${card.title[lang]}\n${card.text[lang].idea}`).includes(q);
}

const passes = (card: PatternCard, f: DeckFilter, skip?: 'level' | 'theme') =>
  (skip === 'level' || f.level === 'all' || card.level === f.level) &&
  (skip === 'theme' || !f.theme || themeOf(card) === f.theme) &&
  matchesQuery(card, f.query, f.lang);

/** Cards matching level AND theme AND query. */
export function filterDeck(cards: PatternCard[], f: DeckFilter): PatternCard[] {
  return cards.filter((c) => passes(c, f));
}

export interface ChipCounts {
  levels: Record<Level | 'all', number>;
  themes: Record<Theme | 'all', number>;
}

/** Each chip counts the cards it would show given the OTHER active filters. */
export function chipCounts(cards: PatternCard[], f: DeckFilter): ChipCounts {
  const levels = { all: 0, ivory: 0, gold: 0, royal: 0, noir: 0 };
  const themes = Object.fromEntries(['all', ...THEMES].map((t) => [t, 0])) as Record<Theme | 'all', number>;
  for (const card of cards) {
    if (passes(card, f, 'level')) {
      levels.all += 1;
      levels[card.level] += 1;
    }
    if (passes(card, f, 'theme')) {
      themes.all += 1;
      const theme = themeOf(card);
      if (theme) themes[theme] += 1;
    }
  }
  return { levels, themes };
}
