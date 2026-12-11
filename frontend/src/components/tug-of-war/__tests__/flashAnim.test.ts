import { describe, it, expect } from 'vitest';
import { flashAnimFor } from '../matchParts';

describe('flashAnimFor (correct-answer glow)', () => {
  it('keeps the green glow on chesster', () => {
    expect(flashAnimFor('chesster')).toEqual({
      boxShadow: ['0 0 0px 0px rgba(34,197,94,0)', '0 0 32px 6px rgba(34,197,94,0.75)', '0 0 0px 0px rgba(34,197,94,0)'],
    });
  });

  it('glows Chess Empire gold (#c2a580) on the chess-empire host', () => {
    expect(flashAnimFor('chess-empire').boxShadow[1]).toBe('0 0 32px 6px rgba(194,165,128,0.75)');
    expect(JSON.stringify(flashAnimFor('chess-empire'))).not.toContain('34,197,94');
  });
});
