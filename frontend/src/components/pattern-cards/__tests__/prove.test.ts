import { describe, it, expect, vi } from 'vitest';
import { buildProveUrl, fetchProvePuzzles, pickFromPool, PROVE_COUNT, PROVE_SPECS, proveSpec } from '../prove';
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
