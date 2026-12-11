import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { brotliDecompressSync } from 'node:zlib'
import { CE_FONT_FACES, CE_FONT_FILES, KAZAKH_SUPPLEMENT } from '@/theme/chess-empire-fonts'

/**
 * The Chess Empire host is read in Kazakh, so the shipped body and heading fonts must draw every
 * Kazakh letter themselves — a per-glyph fallback to a system font breaks words apart.
 */
const FONT_DIR = resolve(__dirname, '../../public/fonts/chess-empire')
const KAZAKH = [...'ӘәҒғҚқҢңӨөҰұҮүҺһІі']

/** UIntBase128 from the WOFF2 table directory. */
function base128(buf: Buffer, pos: { i: number }): number {
  let value = 0
  for (let n = 0; n < 5; n++) {
    const byte = buf[pos.i++]
    value = value * 128 + (byte & 0x7f)
    if (!(byte & 0x80)) return value
  }
  throw new Error('bad UIntBase128')
}

/** The code points a WOFF2 file maps to a glyph (cmap formats 4 and 12). */
function woff2CodePoints(file: string): Set<number> {
  const buf = readFileSync(join(FONT_DIR, file))
  expect(buf.toString('latin1', 0, 4), file).toBe('wOF2')
  const numTables = buf.readUInt16BE(12)
  const pos = { i: 48 }
  const tables: { tag: number; length: number }[] = []
  for (let t = 0; t < numTables; t++) {
    const flags = buf[pos.i++]
    const tag = flags & 0x3f
    if (tag === 0x3f) pos.i += 4
    const origLength = base128(buf, pos)
    const version = flags >> 6
    // glyf/loca are transformed at version 0; every other table at a non-zero version.
    const transformed = tag === 10 || tag === 11 ? version === 0 : version !== 0
    tables.push({ tag, length: transformed ? base128(buf, pos) : origLength })
  }
  const data = brotliDecompressSync(buf.subarray(pos.i))
  let offset = 0
  for (const table of tables) {
    if (table.tag === 0) return parseCmap(data.subarray(offset, offset + table.length))
    offset += table.length
  }
  throw new Error(`${file}: no cmap`)
}

function parseCmap(cmap: Buffer): Set<number> {
  const points = new Set<number>()
  for (let r = 0; r < cmap.readUInt16BE(2); r++) {
    const sub = cmap.subarray(cmap.readUInt32BE(4 + r * 8 + 4))
    const format = sub.readUInt16BE(0)
    if (format === 12) {
      for (let g = 0; g < sub.readUInt32BE(12); g++) {
        const at = 16 + g * 12
        for (let c = sub.readUInt32BE(at); c <= sub.readUInt32BE(at + 4); c++) points.add(c)
      }
    } else if (format === 4) {
      const segs = sub.readUInt16BE(6) / 2
      const ends = 14
      const starts = ends + segs * 2 + 2
      const deltas = starts + segs * 2
      const ranges = deltas + segs * 2
      for (let s = 0; s < segs; s++) {
        const end = sub.readUInt16BE(ends + s * 2)
        const rangeOffset = sub.readUInt16BE(ranges + s * 2)
        for (let c = sub.readUInt16BE(starts + s * 2); c <= end && c !== 0xffff; c++) {
          const glyph = rangeOffset
            ? sub.readUInt16BE(ranges + s * 2 + rangeOffset + (c - sub.readUInt16BE(starts + s * 2)) * 2)
            : 1
          if (glyph) points.add(c)
        }
      }
    }
  }
  return points
}

const missing = (points: Set<number>, letters = KAZAKH) => letters.filter((ch) => !points.has(ch.codePointAt(0)!))
const union = (files: string[]) => new Set(files.flatMap((f) => [...woff2CodePoints(f)]))

/** Code points listed in a CSS unicode-range value. */
function inRange(range: string): Set<number> {
  const points = new Set<number>()
  for (const part of range.split(',')) {
    const [lo, hi = lo] = part.trim().replace('U+', '').split('-')
    for (let c = parseInt(lo, 16); c <= parseInt(hi, 16); c++) points.add(c)
  }
  return points
}

describe('Chess Empire fonts', () => {
  it('reads cmaps correctly (Unbounded alone lacks the Kazakh letters, Fira Sans has them)', () => {
    expect(missing(woff2CodePoints('unbounded-cyrillic.woff2')).join('')).toBe('ӘәҒғҚқҢңӨөҰұҮүҺһ')
    expect(missing(woff2CodePoints('fira-sans-regular-cyrillic.woff2'))).toEqual([])
    expect(woff2CodePoints('fira-sans-regular-latin.woff2').has('A'.codePointAt(0)!)).toBe(true)
  })

  it('every body weight draws every Kazakh letter', () => {
    for (const file of CE_FONT_FILES.body.filter((f) => f.endsWith('-cyrillic.woff2'))) {
      expect(missing(woff2CodePoints(file)), file).toEqual([])
    }
  })

  it('the heading font files together draw every Kazakh letter', () => {
    expect(missing(union(CE_FONT_FILES.heading))).toEqual([])
  })

  it("the Kazakh supplement's unicode-range covers exactly what Unbounded lacks", () => {
    const lacking = missing(woff2CodePoints('unbounded-cyrillic.woff2'))
    const range = inRange(KAZAKH_SUPPLEMENT)
    expect(lacking.every((ch) => range.has(ch.codePointAt(0)!))).toBe(true)
    expect(missing(woff2CodePoints('montserrat-kazakh.woff2'), lacking)).toEqual([])
    expect(CE_FONT_FACES).toContain(`url(/fonts/chess-empire/montserrat-kazakh.woff2) format('woff2');font-weight:200 900;font-style:normal;font-display:swap;unicode-range:${KAZAKH_SUPPLEMENT}`)
  })

  it('gives every heading face the same descriptors, so the browser merges them into one family', () => {
    const headingFaces = CE_FONT_FACES.split('\n').filter((f) => f.includes("'Chess Empire Heading'"))
    const descriptors = new Set(headingFaces.map((f) => f.replace(/src:[^;]*;/, '').replace(/unicode-range:[^}]*/, '')))
    expect(headingFaces).toHaveLength(3)
    expect(descriptors.size).toBe(1)
  })

  it('declares a face for every shipped file', () => {
    for (const file of [...CE_FONT_FILES.body, ...CE_FONT_FILES.heading]) {
      expect(CE_FONT_FACES).toContain(`/fonts/chess-empire/${file}`)
      expect(woff2CodePoints(file).size).toBeGreaterThan(0)
    }
  })
})
