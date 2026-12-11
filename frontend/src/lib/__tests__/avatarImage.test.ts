import { describe, it, expect, vi } from 'vitest'
import { AVATAR_MAX_BYTES, AVATAR_MAX_SIDE, encodeUnder, squareCrop } from '../avatarImage'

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
