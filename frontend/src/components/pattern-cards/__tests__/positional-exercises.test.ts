import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, it, expect } from 'vitest';
import { Chess } from 'chess.js';
import { POSITIONAL_SPECS } from '../positional-exercises';
import { PROVE_SPECS } from '../prove-specs';

const DATA = resolve(__dirname, '../../../../../backend/data');
const content = readdirSync(join(DATA, 'pattern_cards_content'))
  .filter((f) => f.endsWith('.json'))
  .flatMap((f) => JSON.parse(readFileSync(join(DATA, 'pattern_cards_content', f), 'utf8')).cards as { card_id: string; en: { category: string } }[]);
const category = (id: string) => content.find((c) => c.card_id === id)?.en.category;

const entries = Object.entries(POSITIONAL_SPECS);
const all = entries.flatMap(([id, spec]) => spec.exercises.map((ex) => [id, ex] as const));

describe('POSITIONAL_SPECS', () => {
  it('covers the three pilot cards, none of which has a puzzle spec', () => {
    expect(Object.keys(POSITIONAL_SPECS).sort()).toEqual(['A3·4', 'B3·2', 'B4·3']);
    for (const [id] of entries) {
      expect(['Squares and files', 'Pawn structure']).toContain(category(id));
      expect(PROVE_SPECS[id]).toBeUndefined();
    }
  });

  it.each(entries)('%s can deal a session: >= 2 tap and >= 3 move exercises, prompts in 3 languages', (_, spec) => {
    expect(spec.exercises.filter((e) => e.type === 'tap').length).toBeGreaterThanOrEqual(2);
    expect(spec.exercises.filter((e) => e.type === 'move').length).toBeGreaterThanOrEqual(3);
    for (const p of [spec.prompts.tap, spec.prompts.move]) {
      expect(Object.keys(p).sort()).toEqual(['en', 'kk', 'ru']);
      for (const text of Object.values(p)) expect(text.trim()).not.toBe('');
    }
  });

  it('ids are unique', () => {
    const ids = all.map(([, ex]) => ex.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it.each(all)('%s %o is a legal position with a well-formed answer', (id, ex) => {
    const chess = new Chess(ex.fen);
    expect(chess.inCheck()).toBe(false);
    expect(ex.source.white && ex.source.black && ex.source.year).toBeTruthy();
    if (ex.type === 'move') {
      expect(ex.gap).toBeGreaterThanOrEqual(0.7);
      expect(chess.move({ from: ex.answer.slice(0, 2), to: ex.answer.slice(2, 4), promotion: ex.answer[4] })).toBeTruthy();
      return;
    }
    expect(ex.gap).toBeNull();
    if (id === 'B4·3') {
      // An open file: no pawn of either colour on it.
      expect(ex.answer).toMatch(/^[a-h]$/);
      for (let r = 1; r <= 8; r++) expect(chess.get(`${ex.answer}${r}` as never)?.type).not.toBe('p');
    } else if (id === 'A3·4') {
      expect(chess.get(ex.answer as never)?.type).toBe('p');
    } else {
      // An outpost: empty or one of its owner's pieces, never a pawn.
      expect(ex.answer).toMatch(/^[b-g][3-6]$/);
      expect(chess.get(ex.answer as never)?.type ?? 'empty').not.toBe('p');
    }
  });
});
