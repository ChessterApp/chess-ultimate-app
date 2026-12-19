import { describe, it, expect, vi } from 'vitest';
import { buildProveUrl, fetchProvePuzzles, PROVE_COUNT, PROVE_SPECS, proveSpec } from '../prove';

const pin = PROVE_SPECS['E1·1'];
const raw = (id: string) => ({ id, fen: '8/8/8/8/8/8/8/K6k w - - 0 1', moves: ['a1a2'], rating: 800, themes: ['pin'] });
const respond = (puzzles: unknown[], ok = true) =>
  vi.fn(async () => ({ ok, json: async () => ({ puzzles }) }) as unknown as Response);

describe('prove spec map', () => {
  it('only enables the Pin card', () => {
    expect(Object.keys(PROVE_SPECS)).toEqual(['E1·1']);
    expect(proveSpec('E1·1')).toBe(pin);
    expect(proveSpec('E1·2')).toBeNull();
    expect(proveSpec('A1·1')).toBeNull();
    expect(proveSpec('toString')).toBeNull();
  });

  it('asks for pins in the ivory band with a tap-f6 check', () => {
    expect(pin.themes).toEqual(['pin']);
    expect(pin.rating).toEqual([600, 1100]);
    expect(pin.check.answer).toBe('f6');
    expect(Object.keys(pin.check.prompt)).toEqual(['en', 'ru', 'kk']);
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
