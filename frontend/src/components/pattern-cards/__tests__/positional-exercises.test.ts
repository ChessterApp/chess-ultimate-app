import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, it, expect } from 'vitest';
import { Chess } from 'chess.js';
import { POSITIONAL_SPECS } from '../positional-exercises';
import { POOL_BANDS } from '../prove-pools';
import { PROVE_SPECS } from '../prove-specs';

const DATA = resolve(__dirname, '../../../../../backend/data');
const content = readdirSync(join(DATA, 'pattern_cards_content'))
  .filter((f) => f.endsWith('.json'))
  .flatMap((f) => JSON.parse(readFileSync(join(DATA, 'pattern_cards_content', f), 'utf8')).cards as { card_id: string }[]);

/** The approved pilot: its 60 exercises must never change (sha256 of each card's spec). */
const PILOT: Record<string, string> = {
  'B3·2': 'ce67719fbbf01cc3aab4ce210952b8484b22a601f4f55a3d65d84ccf084c6056',
  'B4·3': '212f124a3662d426ac658408aef0923cbc71366beec60e05ea9c565fd7fc8b64',
  'A3·4': '1fe210187389ad8d305d9b74977aa5249cc6bb2e986fa47e44dda0a3f65c0a5f',
};
/** The other positional cards that may get a static set (backend/scripts/positional_detectors.py DETECTORS). */
const POSITIONAL = (
  'A2·1 A2·2 A2·3 A2·4 A2·5 A3·1 A3·2 A3·3 A3·5 A3·6 A3·7 B1·1 B1·2 B1·3 B1·4 B1·5 B2·1 B2·2 B2·3 ' +
  'B3·1 B3·3 B3·4 B3·5 B3·6 B4·1 B4·2 B4·4 C2·1 C2·2 C2·3 C2·4 C2·5 C2·6 C2·7 C2·8 C2·9 ' +
  'C3·1 C3·2 C3·3 C3·4 C3·5 C3·6 C3·7 C3·8 C4·1 C4·2 C4·3 C4·4 D1·1 D1·2 D1·3 D1·4 ' +
  'F1·2 F1·3 F1·4 F1·5 G1·1 G1·2 H1·1 H1·5 I1·3'
).split(' ');
/** Every card wired before the 0.5-gap run (2026-12-19), in file order: their exercises must never change. */
const WIRED_AT_0_7 = (
  'B3·2 B4·3 A3·4 A2·1 A2·2 A2·4 A2·3 A2·5 A3·1 A3·2 A3·3 A3·5 A3·6 A3·7 B1·2 B1·3 B1·4 B1·5 B2·1 B2·2 B2·3 ' +
  'B3·1 B3·3 B3·4 B3·5 B3·6 B4·1 B4·2 B4·4 C2·1 C2·2 C2·3 C2·4 C2·5 C2·6 C2·7 C2·8 C3·1 C3·2 C3·3 C3·4 C3·5 ' +
  'C3·6 C3·7 C3·8 C4·1 C4·2 C4·3 D1·2 D1·3 F1·2 F1·5 G1·1 H1·1 H1·5'
).split(' ');
const WIRED_AT_0_7_SHA = 'c39e63de28c0d90e480b0740bd50d4b1840a45463841c2f317777344859be9ce';
/** Product owner, 2026-12-19: these nine cards use a 0.5-pawn find-the-move gap, every other card 0.7. */
const SHORT_GAP = new Set(['B1·1', 'C2·9', 'C4·4', 'D1·1', 'D1·4', 'F1·3', 'F1·4', 'G1·2', 'I1·3']);
/** Cards wired by the 0.5-gap run, in file order: their exercises must never change either. */
const WIRED_AT_0_5 = 'C2·9 C4·4 D1·1 D1·4 F1·3 G1·2'.split(' ');
const WIRED_AT_0_5_SHA = 'c7ca1b1cd782fc4ac339cd3dde29ba359fe316dece4d57f08f0a1945cf151133';
/**
 * Product owner, 2026-12-19: on these three cards any idea move within 0.3 pawns of Stockfish's best is correct
 * (`answer` + `accept`, `loss` instead of `gap`); no other card uses that rule.
 */
const SOUND = new Set(['B1·1', 'F1·4', 'I1·3']);
const SOUND_LOSS = 0.3;
/** Wired cards whose answers are a file letter (any square on it counts). */
const FILE_ANSWERS = new Set(['B4·3', 'B4·1', 'A3·1', 'A3·2']);
/** Tap cards whose answer square holds a given piece type (the rest are squares: holes, key squares…). */
const PIECE_AT: Record<string, string> = {
  'A2·1': 'p', 'A2·2': 'p', 'A2·4': 'p', 'A3·3': 'p', 'A3·7': 'p', 'C3·4': 'p',
  'C2·1': 'n', 'C2·2': 'n', 'C2·3': 'b', 'C2·5': 'b', 'C2·6': 'b',
  'C3·1': 'r', 'C3·2': 'r', 'C3·7': 'r', 'C3·6': 'q', 'C3·8': 'q', 'C4·1': 'k',
};

const entries = Object.entries(POSITIONAL_SPECS);
const all = entries.flatMap(([id, spec]) => spec.exercises.map((ex) => [id, ex] as const));
const game = ({ source: s }: (typeof all)[number][1]) => `${s.white}|${s.black}|${s.event}|${s.year}`;

describe('POSITIONAL_SPECS', () => {
  it('has the pilot, and only positional cards with no puzzle spec or pool', () => {
    expect(Object.keys(POSITIONAL_SPECS)).toEqual(expect.arrayContaining(Object.keys(PILOT)));
    for (const [id] of entries) {
      expect([...Object.keys(PILOT), ...POSITIONAL]).toContain(id);
      expect(content.some((c) => c.card_id === id)).toBe(true);
      expect(PROVE_SPECS[id]).toBeUndefined();
      expect(POOL_BANDS[id]).toBeUndefined();
    }
  });

  it.each(Object.keys(PILOT))('pilot card %s is unchanged', (id) => {
    const hash = createHash('sha256').update(JSON.stringify(POSITIONAL_SPECS[id])).digest('hex');
    expect(hash).toBe(PILOT[id]);
  });

  it('every card wired at the 0.7 gap is byte-identical', () => {
    const specs = WIRED_AT_0_7.map((id) => [id, POSITIONAL_SPECS[id]]);
    expect(createHash('sha256').update(JSON.stringify(specs)).digest('hex')).toBe(WIRED_AT_0_7_SHA);
    for (const id of Object.keys(POSITIONAL_SPECS)) {
      if (!WIRED_AT_0_7.includes(id)) expect(SHORT_GAP).toContain(id);
    }
  });

  it('every card wired at the 0.5 gap is byte-identical, and only sound-idea cards are new', () => {
    const specs = WIRED_AT_0_5.map((id) => [id, POSITIONAL_SPECS[id]]);
    expect(createHash('sha256').update(JSON.stringify(specs)).digest('hex')).toBe(WIRED_AT_0_5_SHA);
    for (const id of Object.keys(POSITIONAL_SPECS)) {
      if (!WIRED_AT_0_7.includes(id) && !WIRED_AT_0_5.includes(id)) expect(SOUND).toContain(id);
    }
  });

  it('only the sound-idea cards accept alternative moves', () => {
    for (const [id, ex] of all) {
      const sound = SOUND.has(id) && ex.type === 'move';
      expect(ex.accept !== undefined, ex.id).toBe(sound);
      expect(ex.loss !== undefined, ex.id).toBe(sound);
    }
  });

  it.each(Object.keys(PILOT))('pilot card %s has 8 tap + 12 move exercises', (id) => {
    const { exercises } = POSITIONAL_SPECS[id];
    expect(exercises.filter((e) => e.type === 'tap')).toHaveLength(8);
    expect(exercises.filter((e) => e.type === 'move')).toHaveLength(12);
  });

  it.each(entries)('%s has >= 10 exercises from different games, en/ru/kk prompts, and can deal a session', (_, spec) => {
    expect(spec.exercises.length).toBeGreaterThanOrEqual(10);
    expect(spec.exercises.length).toBeLessThanOrEqual(20);
    const games = spec.exercises.map(game);
    expect(new Set(games).size).toBe(games.length);
    const taps = spec.exercises.filter((e) => e.type === 'tap').length;
    const moves = spec.exercises.length - taps;
    if (spec.prompts.tap) {
      expect(taps).toBeGreaterThanOrEqual(2);
      expect(taps).toBeLessThanOrEqual(8);
      expect(moves).toBeGreaterThanOrEqual(3);
    } else {
      expect(taps).toBe(0); // move-only card
    }
    for (const p of spec.prompts.tap ? [spec.prompts.tap, spec.prompts.move] : [spec.prompts.move]) {
      expect(Object.keys(p).sort()).toEqual(['en', 'kk', 'ru']);
      for (const text of Object.values(p)) expect(text.trim()).not.toBe('');
    }
  });

  it('no exercise comes from an online, rapid or blitz event', () => {
    const fast = new RegExp(
      'blitz|bullet|rapid|titled|online|armageddon|chess\\.com|lichess|speed|960|freestyle|total chess|\\bgpd\\b' +
        '|champions chess tour|tata steel india|croatia gct|esports|\\btb\\b|tie-?break|corsica|simul' +
        '|exhibition|global chess league|checkmate: usa|clash of',
      'i',
    );
    for (const [, ex] of all) expect(ex.source.event).not.toMatch(fast);
  });

  it('ids are unique and carry their card id', () => {
    const ids = all.map(([, ex]) => ex.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const [id, ex] of all) expect(ex.id.startsWith(`${id}/`)).toBe(true);
  });

  it.each(all)('%s %o is a legal position with a well-formed answer', (id, ex) => {
    const chess = new Chess(ex.fen);
    expect(chess.inCheck()).toBe(false);
    expect(ex.source.white && ex.source.black && ex.source.event && ex.source.year).toBeTruthy();
    if (ex.type === 'move') {
      if (SOUND.has(id)) {
        expect(ex.gap).toBeNull();
        expect(ex.loss).toBeGreaterThanOrEqual(0);
        expect(ex.loss).toBeLessThanOrEqual(SOUND_LOSS);
        expect(ex.accept).not.toContain(ex.answer);
      } else {
        expect(ex.gap).toBeGreaterThanOrEqual(SHORT_GAP.has(id) ? 0.5 : 0.7);
      }
      for (const uci of [ex.answer, ...(ex.accept ?? [])]) {
        const played = new Chess(ex.fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
        expect(played).toBeTruthy();
        expect(played.san).not.toMatch(/[+#]/);
      }
      return;
    }
    expect(ex.gap).toBeNull();
    if (FILE_ANSWERS.has(id)) expect(ex.answer).toMatch(/^[a-h]$/);
    else expect(ex.answer).toMatch(/^[a-h][1-8]$/);
    if (PIECE_AT[id]) expect(chess.get(ex.answer as never)?.type).toBe(PIECE_AT[id]);
    if (id === 'B4·3') {
      // An open file: no pawn of either colour on it.
      for (let r = 1; r <= 8; r++) expect(chess.get(`${ex.answer}${r}` as never)?.type).not.toBe('p');
    } else if (id === 'A3·4') {
      // A central isolated pawn: rim pawns (a, b, g, h) are not tap answers.
      expect(ex.answer).toMatch(/^[c-f][1-8]$/);
      expect(chess.get(ex.answer as never)?.type).toBe('p');
    } else if (id === 'B3·2') {
      // An outpost: empty or one of its owner's pieces, never a pawn.
      expect(ex.answer).toMatch(/^[b-g][3-6]$/);
      expect(chess.get(ex.answer as never)?.type ?? 'empty').not.toBe('p');
    }
  });
});
