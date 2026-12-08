import { describe, it, expect } from 'vitest'
import { choose, selectMove } from '../mistakeLayer'
import { ladderEntry } from '../ladderConfig'

/** rng that replays `values`, then fails loudly if drawn again. */
function seq(...values: number[]) {
  let i = 0
  const rng = () => {
    if (i >= values.length) throw new Error('unexpected rng draw')
    return values[i++]
  }
  return Object.assign(rng, { draws: () => i })
}

/** Deterministic LCG in [0, 1). */
function lcg(seed: number) {
  let s = seed >>> 0
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32)
}

describe('ladderEntry', () => {
  it.each([
    [50, 300],
    [100, 400],
    [200, 600],
    [300, 475],
    [1000, 1320],
  ])('rating %i → maia input %i', (rating, maiaInput) => {
    expect(ladderEntry(rating)?.maiaInput).toBe(maiaInput)
  })

  it('carries mistake params only below 300', () => {
    expect(ladderEntry(50)?.mistakeParams).toEqual({ temp_add: 1.0, p_take_free: 0.3, p_hang: 0.07 })
    expect(ladderEntry(200)?.mistakeParams).toEqual({
      temp_add: 0.3,
      p_take_free: 0.3,
      p_ignore_threat: 0.7,
      p_hang: 0.025,
    })
    expect(ladderEntry(300)?.mistakeParams).toBeNull()
  })

  it.each([1400, 2100, 0, 250])('rating %i misses → legacy path', (rating) => {
    expect(ladderEntry(rating)).toBeNull()
  })
})

describe('choose', () => {
  it('misses a mate in one', () => {
    const fen = '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1'
    const rng = seq(0, 0.5) // fire, then sample
    expect(choose(fen, { a1a8: 0.98, g1f1: 0.02 }, { p_miss_m1: 1 }, rng)).toBe('g1f1')
    expect(rng.draws()).toBe(2)
  })

  it('does not drop mates when every move mates', () => {
    const fen = '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1'
    expect(choose(fen, { a1a8: 1 }, { p_miss_m1: 1 }, seq(0))).toBe('a1a8')
  })

  it('grabs a free capture', () => {
    const fen = '4k3/8/8/3q4/8/8/3R4/4K3 w - - 0 1'
    expect(choose(fen, { d2d5: 0.01, e1f1: 0.99 }, { p_take_free: 1 }, seq(0, 0.99))).toBe('d2d5')
  })

  it('skips the free capture when the roll misses', () => {
    const fen = '4k3/8/8/3q4/8/8/3R4/4K3 w - - 0 1'
    expect(choose(fen, { d2d5: 0.01, e1f1: 0.99 }, { p_take_free: 0.3 }, seq(0.5, 0.5))).toBe('e1f1')
  })

  it('ignores a threat to its own piece', () => {
    const fen = '4k3/8/8/3n4/2P5/8/8/4K3 b - - 0 1'
    expect(choose(fen, { d5b4: 0.9, e8e7: 0.1 }, { p_ignore_threat: 1 }, seq(0, 0.5))).toBe('e8e7')
  })

  it('hangs a piece', () => {
    const fen = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2'
    expect(choose(fen, { b8c6: 0.99, d8g5: 0.01 }, { p_hang: 1 }, seq(0, 0.5))).toBe('d8g5')
  })

  it('plays a uniformly random candidate', () => {
    const fen = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2'
    expect(choose(fen, { g1f3: 0.99, d1g4: 0.01 }, { p_random: 1 }, seq(0, 0.6))).toBe('d1g4')
  })

  it('plain-samples the policy at temperature 1 + temp_add', () => {
    const fen = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2'
    const policy = { g1f3: 0.9, d1g4: 0.1 }
    // temp 1: 0.85 falls in g1f3's 0.9 mass; temp 2 flattens it to 0.75 → d1g4.
    expect(choose(fen, policy, { temp_add: 0 }, seq(0.85))).toBe('g1f3')
    expect(choose(fen, policy, { temp_add: 1 }, seq(0.85))).toBe('d1g4')
  })

  it('drops illegal policy moves', () => {
    const fen = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2'
    expect(choose(fen, { e1e3: 0.99, g1f3: 0.01 }, {}, seq(0))).toBe('g1f3')
  })

  it('with all params 0 equals selectMove(policy, 1.0) and draws once', () => {
    const fen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
    const policy = { e2e4: 0.4, d2d4: 0.3, g1f3: 0.15, c2c4: 0.1, b1c3: 0.05 }
    const zero = { temp_add: 0, p_miss_m1: 0, p_take_free: 0, p_ignore_threat: 0, p_hang: 0, p_random: 0 }
    for (let s = 1; s <= 200; s++) {
      const a = lcg(s)
      const b = lcg(s)
      let draws = 0
      const counted = () => (draws++, a())
      expect(choose(fen, policy, zero, counted)).toBe(selectMove(policy, 1.0, b))
      expect(draws).toBe(1)
    }
  })
})
