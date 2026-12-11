/**
 * Coach card photos must all be exactly 720x1280 (9:16). The grid stretches
 * every card in a row to the tallest one, so a tile even a few pixels shorter
 * leaves a strip of the light card background under the name.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { EMPIRE_COACHES } from '../empireCoaches'

/** Width and height of a WebP file, read from its header. */
const webpSize = (file: string): { width: number; height: number } => {
  const buf = readFileSync(file)
  const chunk = buf.toString('ascii', 12, 16)
  if (chunk === 'VP8 ') {
    return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff }
  }
  if (chunk === 'VP8L') {
    const bits = buf.readUInt32LE(21)
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 }
  }
  if (chunk === 'VP8X') {
    return { width: buf.readUIntLE(24, 3) + 1, height: buf.readUIntLE(27, 3) + 1 }
  }
  throw new Error(`${file}: unknown WebP chunk ${chunk}`)
}

describe('Chess Empire coach card photos', () => {
  const withPhotos = EMPIRE_COACHES.filter((c) => c.cardPhoto)

  it('has at least one coach with a card photo', () => {
    expect(withPhotos.length).toBeGreaterThan(0)
  })

  it.each(withPhotos.map((c) => [c.id, c.cardPhoto!]))('%s tile is 720x1280', (_id, src) => {
    expect(webpSize(join(process.cwd(), 'public', src.split('?')[0]))).toEqual({ width: 720, height: 1280 })
  })
})
