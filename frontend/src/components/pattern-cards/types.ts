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

export function parseLevel(v: string | undefined | null): Level | 'all' {
  return isLevel(v) ? v : 'all';
}

export function parseLang(v: string | undefined | null): CardLang | null {
  return (CARD_LANGS as readonly string[]).includes(v as string) ? (v as CardLang) : null;
}
