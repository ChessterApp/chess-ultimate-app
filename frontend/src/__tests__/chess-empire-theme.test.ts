import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { CE_BRAND, CE_DARK_SURFACE_BORDER, CE_GOLD, CE_GOLD_TEXT, CE_SURFACE, CE_TEXT } from '@/theme/brand'

/**
 * The Chess Empire theme (globals.css `html[data-theme="chess-empire"]`) must match its
 * src/theme/brand.ts mirror, and every text/background pair it defines must meet WCAG:
 * 4.5:1 for body text, 3:1 for large text and UI components (borders, icons, focus rings).
 */
const ROOT = resolve(__dirname, '../..')

type Kind = 'text' | 'large' | 'ui'
interface Pair {
  label: string
  fg: string
  bg: string
  kind: Kind
}

const MIN: Record<Kind, number> = { text: 4.5, large: 3, ui: 3 }

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
const toHex = (c: number[]) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`

function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((v) => {
    const c = v / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/** `color-mix(in srgb, fg pct%, transparent)` painted over bg. */
const over = (fg: string, pct: number, bg: string) =>
  toHex(rgb(fg).map((v, i) => (v * pct) / 100 + rgb(bg)[i] * (1 - pct / 100)))

function failures(pairs: Pair[]): string[] {
  return pairs
    .map((p) => ({ ...p, ratio: contrast(p.fg, p.bg) }))
    .filter((p) => p.ratio < MIN[p.kind])
    .map((p) => `${p.label}: ${p.fg} on ${p.bg} = ${p.ratio.toFixed(2)} (${p.kind}, needs ${MIN[p.kind]})`)
}

const WHITE = '#ffffff'
const DARK_PAGE = '#0f0f0f'
const DARK_CARD = '#1a1a1a'
const DARK_TEXT = '#f0f0f0'

const LIGHT: Pair[] = [
  { label: 'body text on page', fg: CE_TEXT, bg: WHITE, kind: 'text' },
  { label: 'body text on secondary surface', fg: CE_TEXT, bg: CE_SURFACE, kind: 'text' },
  { label: 'body text on selected row (brand-50)', fg: CE_TEXT, bg: CE_BRAND[50], kind: 'text' },
  { label: 'primary button label (white on brand-600)', fg: WHITE, bg: CE_BRAND[600], kind: 'text' },
  { label: 'hover/pressed button label (white on brand-700)', fg: WHITE, bg: CE_BRAND[700], kind: 'text' },
  { label: 'white on brand-500', fg: WHITE, bg: CE_BRAND[500], kind: 'text' },
  { label: 'white on brand-800', fg: WHITE, bg: CE_BRAND[800], kind: 'text' },
  { label: 'link / active tab (brand-600 on white)', fg: CE_BRAND[600], bg: WHITE, kind: 'text' },
  { label: 'text-brand-700 on white', fg: CE_BRAND[700], bg: WHITE, kind: 'text' },
  { label: 'text-brand-500 on white', fg: CE_BRAND[500], bg: WHITE, kind: 'text' },
  { label: 'text-brand-400 on white', fg: CE_BRAND[400], bg: WHITE, kind: 'text' },
  { label: 'chip text (brand-700 on brand-50)', fg: CE_BRAND[700], bg: CE_BRAND[50], kind: 'text' },
  { label: 'chip text (brand-700 on brand-100)', fg: CE_BRAND[700], bg: CE_BRAND[100], kind: 'text' },
  { label: 'brand-600 on secondary surface', fg: CE_BRAND[600], bg: CE_SURFACE, kind: 'text' },
  { label: 'text-brand-200 on brand-600', fg: CE_BRAND[200], bg: CE_BRAND[600], kind: 'text' },
  { label: 'text-brand-100 on brand-700', fg: CE_BRAND[100], bg: CE_BRAND[700], kind: 'text' },
  { label: 'gold text on white (CE_GOLD_TEXT)', fg: CE_GOLD_TEXT, bg: WHITE, kind: 'text' },
  { label: 'gold text on secondary surface (large only)', fg: CE_GOLD_TEXT, bg: CE_SURFACE, kind: 'large' },
  { label: 'gold icon / divider on brand-600', fg: CE_GOLD, bg: CE_BRAND[600], kind: 'ui' },
  { label: 'gold text on brand-600 (XP on burgundy)', fg: CE_GOLD, bg: CE_BRAND[600], kind: 'text' },
  { label: 'gold text on brand-700', fg: CE_GOLD, bg: CE_BRAND[700], kind: 'text' },
  { label: 'focus ring (brand-500) on white', fg: CE_BRAND[500], bg: WHITE, kind: 'ui' },
  { label: 'primary button vs page', fg: CE_BRAND[600], bg: WHITE, kind: 'ui' },
]

const DARK: Pair[] = [
  { label: 'dark body text on page', fg: DARK_TEXT, bg: DARK_PAGE, kind: 'text' },
  { label: 'dark body text on card', fg: DARK_TEXT, bg: DARK_CARD, kind: 'text' },
  { label: 'gold accent text on page', fg: CE_GOLD, bg: DARK_PAGE, kind: 'text' },
  { label: 'gold accent text on card', fg: CE_GOLD, bg: DARK_CARD, kind: 'text' },
  { label: 'gold text on dark brand-50 tint', fg: CE_GOLD, bg: over(CE_BRAND[500], 15, DARK_CARD), kind: 'text' },
  { label: 'dark:text-brand-300 on card', fg: CE_BRAND[300], bg: DARK_CARD, kind: 'text' },
  { label: 'dark:text-brand-200 on card', fg: CE_BRAND[200], bg: DARK_CARD, kind: 'text' },
  { label: 'button label (white on brand-600)', fg: WHITE, bg: CE_BRAND[600], kind: 'text' },
  { label: 'burgundy surface edge vs page', fg: CE_DARK_SURFACE_BORDER, bg: DARK_PAGE, kind: 'ui' },
  { label: 'burgundy surface edge vs card', fg: CE_DARK_SURFACE_BORDER, bg: DARK_CARD, kind: 'ui' },
  { label: 'focus ring (gold) on page', fg: CE_GOLD, bg: DARK_PAGE, kind: 'ui' },
  { label: 'focus ring (gold) on brand-600', fg: CE_GOLD, bg: CE_BRAND[600], kind: 'ui' },
]

/** `--name: value;` declarations of the first rule whose selector is exactly `selector`. */
function block(css: string, selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`)
  expect(start, selector).toBeGreaterThan(-1)
  const body = css.slice(start, css.indexOf('}', start))
  return Object.fromEntries([...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]))
}

describe('Chess Empire theme', () => {
  const css = readFileSync(join(ROOT, 'src/app/globals.css'), 'utf8')

  it('globals.css matches the brand.ts mirror', () => {
    const light = block(css, 'html[data-theme="chess-empire"]')
    for (const [step, hex] of Object.entries(CE_BRAND)) {
      for (const set of ['brand', 'brand-hex', 'brand-alt']) expect(light[`--${set}-${step}`], `--${set}-${step}`).toBe(hex)
    }
    expect(light['--gold']).toBe(CE_GOLD)
    expect(light['--gold-text']).toBe(CE_GOLD_TEXT)
    expect(light['--foreground']).toBe(CE_TEXT)
    expect(light['--text-primary']).toBe(CE_TEXT)
    expect(light['--border-default']).toBe(CE_SURFACE)
    expect(block(css, 'html.dark[data-theme="chess-empire"]')['--ce-dark-surface-border']).toBe(CE_DARK_SURFACE_BORDER)
  })

  it('never overrides the identity purples (league tiers, rarity)', () => {
    const themed = css.slice(css.indexOf('CHESS EMPIRE THEME'))
    expect(themed).not.toMatch(/--identity-/)
  })

  it('flags a pair below the WCAG minimum (gold text on white)', () => {
    const bad: Pair = { label: 'gold text on white', fg: CE_GOLD, bg: WHITE, kind: 'text' }
    expect(contrast(CE_GOLD, WHITE)).toBeCloseTo(2.34, 2)
    expect(failures([bad])).toEqual(['gold text on white: #c2a580 on #ffffff = 2.34 (text, needs 4.5)'])
  })

  it('meets WCAG contrast for every light-mode pair', () => {
    expect(failures(LIGHT)).toEqual([])
  })

  it('meets WCAG contrast for every dark-mode pair', () => {
    expect(failures(DARK)).toEqual([])
  })
})
