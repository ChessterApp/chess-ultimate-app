import { describe, it, expect } from 'vitest';
import { Chess } from 'chess.js';
import { oneMoveMode, PROVE_SPECS, toOneMove } from '../prove';
import { POOL_BANDS } from '../prove-pools';
import { PROVE_POOLS } from '../prove-pools-data';

const play = (fen: string, uci: string) => {
  const c = new Chess(fen);
  c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  return c;
};

describe('oneMoveMode', () => {
  it('keeps the key first move on tactic cards', () => {
    for (const id of ['E1·1', 'E2·3', 'D2·6', 'E3·2', 'E1·2', 'E2·6']) expect(oneMoveMode(id)).toBe('first');
  });
  it('jumps to the mating move on mate cards', () => {
    for (const id of ['J5·3', 'J2·3', 'J4·1', 'J4·7']) expect(oneMoveMode(id)).toBe('last');
  });
  it('leaves endgame-technique and sequence cards multi-move', () => {
    for (const id of ['A4·1', 'F1·7', 'G1·5', 'H1·2', 'I1·6', 'E1·10', 'E3·8']) expect(oneMoveMode(id)).toBeNull();
  });
});

describe('toOneMove', () => {
  // Back-rank mate in 2: Ra7, Kh8, Ra8#.
  const mateIn2 = {
    id: 'x',
    fen: '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1',
    moves: ['a1a7', 'g8h8', 'a7a8'],
    rating: 1200,
    themes: [],
  };
  it('first: keeps only the first solver move from the same position', () => {
    const p = toOneMove(mateIn2, 'first');
    expect(p.fen).toBe(mateIn2.fen);
    expect(p.moves).toEqual(['a1a7']);
  });
  it('last: plays the line up to the final move, which mates', () => {
    const p = toOneMove(mateIn2, 'last');
    expect(p.moves).toEqual(['a7a8']);
    expect(play(p.fen, 'a7a8').isCheckmate()).toBe(true);
  });
  it('last: a line that does not end in mate keeps its first move instead', () => {
    const p = toOneMove({ ...mateIn2, moves: ['a1a7', 'g8h8', 'a7f7'] }, 'last');
    expect(p.fen).toBe(mateIn2.fen);
    expect(p.moves).toEqual(['a1a7']);
  });
  it('leaves one-move puzzles alone', () => {
    const one = { ...mateIn2, moves: ['a1a8'] };
    expect(toOneMove(one, 'last')).toBe(one);
  });
  it('falls back to the first move when the line is unplayable', () => {
    expect(toOneMove({ ...mateIn2, moves: ['a1a7', 'e1e2', 'a7a8'] }, 'last').moves).toEqual(['a1a7']);
  });
});

describe('every live pool puzzle trims to a legal one-mover', () => {
  for (const id of Object.keys(POOL_BANDS)) {
    const mode = oneMoveMode(id);
    if (!mode) continue;
    it(id, () => {
      for (const raw of PROVE_POOLS[id]) {
        const p = toOneMove(raw, mode);
        expect(p.moves).toHaveLength(1);
        const after = play(p.fen, p.moves[0]);
        if (mode === 'last' && raw.moves.length > 1) expect(after.isCheckmate()).toBe(true);
      }
    });
  }
});

it('every multi-move card is a deliberate exemption, not a missing spec', () => {
  const exempt = [...Object.keys(PROVE_SPECS), ...Object.keys(POOL_BANDS)].filter((id) => !oneMoveMode(id));
  expect(exempt.every((id) => /^(A4|F1|G1|H1|I1)·/.test(id) || id === 'E1·10' || id === 'E3·8')).toBe(true);
});
