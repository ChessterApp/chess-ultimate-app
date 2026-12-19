import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, it, expect } from 'vitest';
import { POOL_BANDS } from '../prove-pools';
import { PROVE_POOLS } from '../prove-pools-data';
import { PROVE_SPECS } from '../prove-specs';

// The deck as checked into backend/data (seed + content batches mirror the 190
// published rows of public.pattern_cards; the generator re-checks against the DB).
const DATA = resolve(__dirname, '../../../../../backend/data');
const seed = JSON.parse(readFileSync(join(DATA, 'pattern_cards_seed.json'), 'utf8')) as {
  card_id: string;
  level: string;
  fen: string | null;
}[];
const content = readdirSync(join(DATA, 'pattern_cards_content'))
  .filter((f) => f.endsWith('.json'))
  .flatMap(
    (f) =>
      JSON.parse(readFileSync(join(DATA, 'pattern_cards_content', f), 'utf8')).cards as {
        card_id: string;
        arrows: [string, string][];
        marks: string[];
        en: { category: string };
      }[],
  );
const DECK = new Map(seed.map((c) => [c.card_id, { ...c, ...content.find((x) => x.card_id === c.card_id)! }]));

// The pack endpoint's allowlist (backend/services/tug_pack.py).
const tugPack = readFileSync(resolve(__dirname, '../../../../../backend/services/tug_pack.py'), 'utf8');
const ALLOWED = new Set(
  [/^THEMES = frozenset\(\{([^}]*)\}\)/m, /^CARD_THEMES = frozenset\(\{([^}]*)\}\)/m].flatMap((re) =>
    [...re.exec(tugPack)![1].matchAll(/'(\w+)'/g)].map((m) => m[1]),
  ),
);

const BANDS: Record<string, [number, number]> = {
  ivory: [600, 1100],
  gold: [1100, 1500],
  royal: [1500, 1900],
  noir: [1900, 2400],
};
const PUZZLE_CATEGORIES = ['Tactics', 'Checkmate', 'Endgame', 'Sacrifices', 'Material', 'Passed pawns', 'Saving the game'];

/** Piece letter on `square` in a placement-only FEN, or null when empty. */
function pieceAt(fen: string, square: string): string | null {
  const rows = fen.split(' ')[0].split('/');
  const rank = rows[8 - Number(square[1])];
  let file = 0;
  for (const ch of rank) {
    if (/\d/.test(ch)) file += Number(ch);
    else if (file++ === square.charCodeAt(0) - 97) return ch;
  }
  return null;
}

const entries = Object.entries(PROVE_SPECS);

describe('PROVE_SPECS map', () => {
  it('covers the deck data the tests read', () => {
    expect(DECK.size).toBe(190);
    expect(entries.length).toBeGreaterThan(50);
  });

  it.each(entries)('%s is a deck card in a puzzle category, with a diagram', (id) => {
    const card = DECK.get(id);
    expect(card).toBeDefined();
    expect(PUZZLE_CATEGORIES).toContain(card!.en.category);
    expect(card!.fen).toBeTruthy();
  });

  it.each(entries)('%s asks only for allowlisted themes', (_, spec) => {
    expect(spec.themes.length).toBeGreaterThan(0);
    for (const theme of spec.themes) expect(ALLOWED).toContain(theme);
  });

  it.each(entries)("%s uses its level's rating band", (id, spec) => {
    expect(spec.rating).toEqual(BANDS[DECK.get(id)!.level]);
  });

  it('positional, Openings and Body & Mind cards get no Prove it', () => {
    for (const [id, card] of DECK) {
      if (!PUZZLE_CATEGORIES.includes(card.en.category)) expect(PROVE_SPECS[id], id).toBeUndefined();
    }
  });

  it('keeps the Pin card exactly as prototyped', () => {
    expect(PROVE_SPECS['E1·1']).toEqual({
      themes: ['pin'],
      rating: [600, 1100],
      check: {
        prompt: { en: 'Tap the pinned piece', ru: 'Нажмите на связанную фигуру', kk: 'Байланған фигураны басыңыз' },
        answer: 'f6',
      },
    });
  });
});

describe('check questions', () => {
  const checked = entries.filter(([, spec]) => spec.check);

  it('exist for some cards and not for others', () => {
    expect(checked.length).toBeGreaterThan(1);
    expect(checked.length).toBeLessThan(entries.length);
  });

  it.each(checked)('%s: the answer holds a piece and is marked or on an arrow', (id, spec) => {
    const card = DECK.get(id)!;
    const { answer, prompt } = spec.check!;
    expect(answer).toMatch(/^[a-h][1-8]$/);
    expect(pieceAt(card.fen!, answer)).not.toBeNull();
    expect([...card.marks, ...card.arrows.flat()]).toContain(answer);
    expect(Object.keys(prompt).sort()).toEqual(['en', 'kk', 'ru']);
    for (const text of Object.values(prompt)) expect(text.trim()).not.toBe('');
  });
});

describe('pieceAt', () => {
  it('reads squares from a placement FEN', () => {
    const pin = '1k5r/ppp2p2/5npp/8/8/P7/1PP3PP/1K2B1R1';
    expect(pieceAt(pin, 'f6')).toBe('n');
    expect(pieceAt(pin, 'h8')).toBe('r');
    expect(pieceAt(pin, 'e1')).toBe('B');
    expect(pieceAt(pin, 'e4')).toBeNull();
  });
});

describe('mined puzzle pools', () => {
  const pools = Object.entries(PROVE_POOLS);

  it('cover exactly the banded cards, none of them theme-mapped', () => {
    expect(Object.keys(POOL_BANDS).sort()).toEqual(pools.map(([id]) => id).sort());
    for (const [id] of pools) expect(PROVE_SPECS[id], id).toBeUndefined();
  });

  it.each(pools)('%s is a puzzle-category card with 20 in-band puzzles', (id, puzzles) => {
    const card = DECK.get(id);
    expect(card).toBeDefined();
    expect(PUZZLE_CATEGORIES).toContain(card!.en.category);
    expect(POOL_BANDS[id]).toEqual(BANDS[card!.level]);
    expect(puzzles.length).toBeGreaterThanOrEqual(20);
    expect(new Set(puzzles.map((p) => p.id)).size).toBe(puzzles.length);
    const [lo, hi] = POOL_BANDS[id];
    for (const p of puzzles) {
      expect(p.rating).toBeGreaterThanOrEqual(lo);
      expect(p.rating).toBeLessThanOrEqual(hi);
      expect(p.moves.length % 2).toBe(1);
    }
  });
});
