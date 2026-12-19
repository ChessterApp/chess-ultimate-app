import { describe, it, expect, vi } from 'vitest';
import {
  buildProveUrl,
  dealExercises,
  fetchProveItems,
  fetchProvePuzzles,
  isExerciseSpec,
  pickFromPool,
  PROVE_COUNT,
  PROVE_SPECS,
  proveSpec,
  sourceLine,
  tapMatches,
  type ExerciseSpec,
  type PositionalExercise,
} from '../prove';
import { POOL_BANDS } from '../prove-pools';
import { PROVE_POOLS } from '../prove-pools-data';

const pin = PROVE_SPECS['E1·1'];
const raw = (id: string) => ({ id, fen: '8/8/8/8/8/8/8/K6k w - - 0 1', moves: ['a1a2'], rating: 800, themes: ['pin'] });
const respond = (puzzles: unknown[], ok = true) =>
  vi.fn(async () => ({ ok, json: async () => ({ puzzles }) }) as unknown as Response);

describe('prove spec map', () => {
  it('looks up mapped cards only', () => {
    expect(proveSpec('E1·1')).toBe(pin);
    expect(proveSpec('I1·1')).toBe(PROVE_SPECS['I1·1']);
    expect(proveSpec('A1·1')).toBeNull(); // Openings: no puzzle theme
    expect(proveSpec('toString')).toBeNull();
  });

  it('asks for pins in the ivory band with a tap-f6 check', () => {
    expect(pin.themes).toEqual(['pin']);
    expect(pin.rating).toEqual([600, 1100]);
    expect(pin.check?.answer).toBe('f6');
    expect(Object.keys(pin.check!.prompt)).toEqual(['en', 'ru', 'kk']);
  });

  it('builds the pack url from the band centre and half-width', () => {
    const url = new URL(buildProveUrl(pin, 8, ['a', 'b']), 'http://x');
    expect(url.pathname).toBe('/api/puzzles/tug/pack');
    expect(Object.fromEntries(url.searchParams)).toEqual({ rating: '850', spread: '250', themes: 'pin', count: '8', exclude: 'a,b' });
  });
});

describe('fetchProvePuzzles', () => {
  it('returns exactly five puzzles and never a served one', async () => {
    const f = respond(['x', 'p1', 'p2', 'p3', 'p4', 'p5', 'p6'].map(raw));
    const got = await fetchProvePuzzles(pin, ['x'], f);
    expect(got?.map((p) => p.id)).toEqual(['p1', 'p2', 'p3', 'p4', 'p5']);
    expect(String((f.mock.calls[0] as unknown[])[0])).toContain('exclude=x');
  });

  it('is null when the set cannot be filled or the backend fails', async () => {
    expect(await fetchProvePuzzles(pin, [], respond(['p1', 'p2'].map(raw)))).toBeNull();
    expect(await fetchProvePuzzles(pin, [], respond([], false))).toBeNull();
    expect(await fetchProvePuzzles(pin, [], vi.fn(async () => Promise.reject(new Error('offline'))))).toBeNull();
    expect(PROVE_COUNT).toBe(5);
  });
});

describe('mined puzzle pools', () => {
  const pool = Array.from({ length: 20 }, (_, i) => raw(`m${i}`));

  it('gives the 17 pooled cards a Prove it spec of their own', () => {
    const spec = proveSpec('J4·7');
    expect(spec).toEqual({ themes: [], rating: [600, 1100], pool: 'J4·7' });
    expect(proveSpec('J4·7')).toBe(spec);
    expect(Object.keys(POOL_BANDS)).toHaveLength(17);
    expect(proveSpec('C1·1')).toBeNull(); // mined, but needs the "choose" exercise type
    expect(proveSpec('J1·1')).toBeNull(); // nothing mined
  });

  it('picks five unserved puzzles, then recycles the pool once it runs dry', () => {
    const got = pickFromPool(pool, ['m0', 'm1'], () => 0.5)!;
    expect(got).toHaveLength(PROVE_COUNT);
    expect(new Set(got.map((p) => p.id)).size).toBe(PROVE_COUNT);
    expect(got.map((p) => p.id)).not.toContain('m0');
    const nearlyAll = pool.slice(0, 17).map((p) => p.id);
    expect(pickFromPool(pool, nearlyAll)).toHaveLength(PROVE_COUNT);
    expect(pickFromPool(pool.slice(0, 3), [])).toBeNull();
  });

  it('fetches a pooled card from its own pool, with no network', async () => {
    const f = vi.fn();
    const got = await fetchProvePuzzles(proveSpec('E1·2')!, [], f);
    expect(got).toHaveLength(PROVE_COUNT);
    expect(f).not.toHaveBeenCalled();
    for (const p of got!) expect(PROVE_POOLS['E1·2'].map((x) => x.id)).toContain(p.id);
  });
});

describe('positional exercise specs', () => {
  const tap = (id: string, answer = 'd5'): PositionalExercise => ({
    id, fen: '6k1/8/8/3p4/8/8/8/6K1 w - - 0 1', type: 'tap', answer, source: { white: 'Karpov,Anatoly', black: 'Kasparov,Garry', event: 'WCh', year: 1985 }, gap: null,
  });
  const move = (id: string): PositionalExercise => ({ ...tap(id), type: 'move', answer: 'g1g2', gap: 1.2 });
  const spec: ExerciseSpec = {
    prompts: { tap: { en: 't', ru: 't', kk: 't' }, move: { en: 'm', ru: 'm', kk: 'm' } },
    exercises: [tap('t1'), tap('t2'), tap('t3'), move('m1'), move('m2'), move('m3'), move('m4')],
  };
  const first = () => 0;

  it('the three pilot cards use the static set, not Lichess themes', () => {
    for (const id of ['B3·2', 'B4·3', 'A3·4']) {
      const s = proveSpec(id)!;
      expect(isExerciseSpec(s)).toBe(true);
    }
    expect(isExerciseSpec(proveSpec('E1·1')!)).toBe(false);
  });

  it('deals tap, move, tap, move, move with the source line and no fetch', async () => {
    const f = vi.fn();
    const items = (await fetchProveItems(spec, [], f))!;
    expect(f).not.toHaveBeenCalled();
    expect(items.map((i) => (i.tap ? 'tap' : 'move'))).toEqual(['tap', 'move', 'tap', 'move', 'move']);
    expect(items[0]).toMatchObject({ moves: [], tap: 'd5', source: 'Karpov – Kasparov, 1985' });
    expect(items[1]).toMatchObject({ moves: ['g1g2'], fen: tap('x').fen });
    expect(items[1].tap).toBeUndefined();
  });

  it('a move-only card (no tap prompt) deals five moves', () => {
    const moveOnly: ExerciseSpec = {
      prompts: { move: { en: 'm', ru: 'm', kk: 'm' } },
      exercises: ['m1', 'm2', 'm3', 'm4', 'm5', 'm6'].map(move),
    };
    const items = dealExercises(moveOnly, [], first)!;
    expect(items).toHaveLength(5);
    expect(items.every((i) => i.moves.length === 1 && !i.tap)).toBe(true);
    expect(dealExercises({ ...moveOnly, exercises: moveOnly.exercises.slice(0, 4) }, [])).toBeNull();
  });

  it('a sound-idea exercise carries its accepted alternatives, the others carry none', () => {
    const sound: ExerciseSpec = {
      prompts: { move: { en: 'm', ru: 'm', kk: 'm' } },
      exercises: ['m1', 'm2', 'm3', 'm4', 'm5'].map((id) => ({ ...move(id), gap: null, accept: ['f2f3'], loss: 0.1 })),
    };
    expect(dealExercises(sound, [], first)!.every((i) => i.alternatives?.[0] === 'f2f3')).toBe(true);
    expect(dealExercises(spec, [], first)!.every((i) => !('alternatives' in i))).toBe(true);
  });

  it('never-served first, then the longest-ago served ones come back', () => {
    const ids = (served: string[]) => dealExercises(spec, served, first)!.map((i) => i.id).sort();
    expect(ids(['t1', 't2', 'm1', 'm2', 'm3'])).toEqual(['m1', 'm2', 'm4', 't1', 't3']);
    expect(dealExercises({ ...spec, exercises: [tap('t1'), move('m1')] }, [])).toBeNull();
  });

  it('a tap answers a square, or any square of a file', () => {
    expect(tapMatches('d5', 'd5')).toBe(true);
    expect(tapMatches('d5', 'd4')).toBe(false);
    expect(tapMatches('d', 'd1')).toBe(true);
    expect(tapMatches('d', 'e4')).toBe(false);
    expect(sourceLine({ white: 'Carlsen, Magnus', black: 'So', event: '', year: 2020 })).toBe('Carlsen – So, 2020');
  });
});
