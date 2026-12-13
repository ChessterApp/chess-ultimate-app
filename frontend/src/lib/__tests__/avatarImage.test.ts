import { describe, it, expect, vi } from 'vitest'
import { AVATAR_MAX_BYTES, AVATAR_MAX_SIDE, BORDER_MAX_TRIM, borderBox, encodeUnder, squareCrop } from '../avatarImage'

describe('squareCrop', () => {
  it('center-crops a portrait phone photo and caps the side', () => {
    expect(squareCrop(3024, 4032)).toEqual({ sx: 0, sy: 504, side: 3024, out: AVATAR_MAX_SIDE })
  })

  it('center-crops landscape', () => {
    expect(squareCrop(4000, 3000)).toEqual({ sx: 500, sy: 0, side: 3000, out: AVATAR_MAX_SIDE })
  })

  it('never upscales a small photo', () => {
    expect(squareCrop(300, 200)).toEqual({ sx: 50, sy: 0, side: 200, out: 200 })
  })
})

const blobOf = (size: number) => new Blob([new Uint8Array(size)], { type: 'image/jpeg' })

describe('encodeUnder', () => {
  it('returns the first quality that fits under the cap', async () => {
    const sizes: Record<number, number> = { 0.9: 3e6, 0.8: 1.5e6, 0.7: 900e3, 0.6: 600e3, 0.5: 400e3 }
    const encode = vi.fn(async (q: number) => blobOf(sizes[q]))
    const out = await encodeUnder(encode)
    expect(out!.size).toBe(900e3)
    expect(out!.size).toBeLessThanOrEqual(AVATAR_MAX_BYTES)
    expect(encode).toHaveBeenCalledTimes(3)
  })

  it('falls back to the smallest encoding when none fit', async () => {
    const out = await encodeUnder(async (q) => blobOf(Math.round(5e6 * q)))
    expect(out!.size).toBe(2.5e6)
  })

  it('skips failed encodings', async () => {
    const out = await encodeUnder(async (q) => (q > 0.6 ? null : blobOf(1000)))
    expect(out!.size).toBe(1000)
  })
})

/** RGBA w×h image painted by `px(x, y)`. */
function image(w: number, h: number, px: (x: number, y: number) => [number, number, number]) {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      data.set([...px(x, y), 255], (y * w + x) * 4)
    }
  return data
}
/** Busy picture content: no row or column is one colour. */
const noise = (x: number, y: number): [number, number, number] => [(x * 37 + y * 91) % 256, (x * 53) % 256, (y * 71) % 256]

describe('borderBox', () => {
  it('trims white strips and a frame line off the sides (card-style photo)', () => {
    const data = image(100, 100, (x, y) => (x < 5 || x >= 95 ? [247, 248, 250] : x < 7 || x >= 93 ? [145, 55, 230] : noise(x, y)))
    expect(borderBox(data, 100, 100)).toEqual({ x: 7, y: 0, w: 86, h: 100 })
  })

  it('leaves a photo without borders whole', () => {
    expect(borderBox(image(60, 40, noise), 60, 40)).toEqual({ x: 0, y: 0, w: 60, h: 40 })
  })

  it('trims top/bottom letterbox bars too', () => {
    const data = image(80, 80, (x, y) => (y < 4 || y >= 76 ? [0, 0, 0] : noise(x, y)))
    expect(borderBox(data, 80, 80)).toEqual({ x: 0, y: 4, w: 80, h: 72 })
  })

  it('never trims more than BORDER_MAX_TRIM per side (plain image stays mostly whole)', () => {
    const box = borderBox(image(100, 100, () => [200, 200, 200]), 100, 100)
    const cut = Math.floor(100 * BORDER_MAX_TRIM)
    expect(box).toEqual({ x: cut, y: cut, w: 100 - 2 * cut, h: 100 - 2 * cut })
  })
})
