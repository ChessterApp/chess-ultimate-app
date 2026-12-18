import type { CardText, Level, PatternCard, PatternCardRow } from '../types';

const text = (lang: string, extra: Partial<CardText> = {}): CardText => ({
  category: `Cat-${lang}`,
  idea: `Idea-${lang}`,
  body: `Body-${lang}`,
  tips: [[`If-them-${lang}`, [`tip-a-${lang}`]], [`If-you-${lang}`, [`tip-b-${lang}`]]],
  ...extra,
});

export function row(id: string, level: Level | null, extra: Partial<PatternCardRow> = {}): PatternCardRow {
  const [group_code, seq] = id.split('·');
  return {
    card_id: id,
    group_code,
    seq: Number(seq),
    level,
    fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR',
    status: 'published',
    title: { en: `${id} EN`, ru: `${id} RU`, kk: `${id} KK` },
    body: {
      en: text('en'),
      ru: text('ru'),
      kk: text('kk'),
      board: { hero: 'pawn', arrows: [['e2', 'e4']], marks: ['d5'] },
    },
    ...extra,
  };
}

export function card(id: string, level: Level, extra: Partial<PatternCard> = {}): PatternCard {
  const r = row(id, level);
  return {
    card_id: r.card_id,
    group_code: r.group_code,
    seq: r.seq,
    level,
    fen: r.fen,
    title: r.title as PatternCard['title'],
    text: { en: text('en'), ru: text('ru'), kk: text('kk') },
    board: { hero: 'pawn', arrows: [['e2', 'e4']], marks: ['d5'] },
    ...extra,
  };
}

/** A Body & Mind card: no board, a quote in its place. */
export function quoteCard(id: string): PatternCard {
  return card(id, 'noir', {
    fen: null,
    board: { hero: 'king', arrows: [], marks: [] },
    text: {
      en: text('en', { quote: 'Quote-en' }),
      ru: text('ru', { quote: 'Quote-ru' }),
      kk: text('kk', { quote: 'Quote-kk' }),
    },
  });
}

/** A card in an English `category` (theme), with distinct per-language titles and ideas. */
export function themedCard(id: string, level: Level, category: string, title: Record<'en' | 'ru' | 'kk', string>): PatternCard {
  return card(id, level, {
    title,
    text: {
      en: text('en', { category, idea: `${title.en} idea` }),
      ru: text('ru', { idea: `${title.ru} идея` }),
      kk: text('kk', { idea: `${title.kk} идеясы` }),
    },
  });
}
