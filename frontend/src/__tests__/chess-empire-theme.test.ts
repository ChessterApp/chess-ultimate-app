import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import {
  CE_BRAND,
  CE_DARK_SURFACE_BORDER,
  CE_GOLD,
  CE_GOLD_SCALE as G,
  CE_GOLD_SCALE_DARK as GD,
  CE_GOLD_TEXT,
  CE_HERO_TO,
  CE_NEUTRAL as N,
  CE_S2 as S2,
  CE_SUCCESS_INK,
  CE_SURFACE,
  CE_TEXT,
} from '@/theme/brand'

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

/** Green → gold (Tailwind green/emerald/teal/lime utilities, success tokens, empire views). */
const LIGHT_GREEN: Pair[] = [
  { label: 'text-green-500 on white', fg: G[500], bg: WHITE, kind: 'text' },
  { label: 'text-green-600 on white', fg: G[600], bg: WHITE, kind: 'text' },
  { label: 'text-green-700 on white', fg: G[700], bg: WHITE, kind: 'text' },
  { label: 'text-green-600 on green-50', fg: G[600], bg: G[50], kind: 'text' },
  { label: 'text-green-700 on green-50', fg: G[700], bg: G[50], kind: 'text' },
  { label: 'text-green-700 on green-100', fg: G[700], bg: G[100], kind: 'text' },
  { label: 'text-green-800 on green-100', fg: G[800], bg: G[100], kind: 'text' },
  { label: 'text-green-800 on green-200', fg: G[800], bg: G[200], kind: 'text' },
  { label: 'white on bg-green-500 (toast, buttons)', fg: WHITE, bg: G[500], kind: 'text' },
  { label: 'white on bg-green-600', fg: WHITE, bg: G[600], kind: 'text' },
  { label: 'white on bg-green-700', fg: WHITE, bg: G[700], kind: 'text' },
  { label: 'MUI success label (white on CE_GOLD_TEXT)', fg: WHITE, bg: CE_GOLD_TEXT, kind: 'text' },
  { label: 'success dot / lesson connector (green-500) on white', fg: G[500], bg: WHITE, kind: 'ui' },
  { label: 'placement badge (ink on gold tint)', fg: CE_SUCCESS_INK, bg: over(CE_GOLD, 20, WHITE), kind: 'text' },
  { label: 'registered label / done text (ink on white)', fg: CE_SUCCESS_INK, bg: WHITE, kind: 'text' },
  { label: 'family chip (ink on gold-50)', fg: CE_SUCCESS_INK, bg: G[50], kind: 'text' },
  { label: 'family chip cancel (ink on gold-100)', fg: CE_SUCCESS_INK, bg: G[100], kind: 'text' },
  { label: 'capacity bar fill (gold-text) vs track', fg: CE_GOLD_TEXT, bg: '#e2e8f0', kind: 'ui' },
  { label: 'puzzle rush ok tag (green = gold-600 on gold-100)', fg: G[600], bg: G[100], kind: 'text' },
  { label: 'puzzle rush ok badge (gold-600) on card', fg: G[600], bg: WHITE, kind: 'ui' },
  { label: 'empire icon (brand-600) on white card', fg: CE_BRAND[600], bg: WHITE, kind: 'ui' },
  { label: 'empire icon (brand-700) on burgundy tile (brand-50)', fg: CE_BRAND[700], bg: CE_BRAND[50], kind: 'ui' },
  { label: 'avatar initial (white on brand-500)', fg: WHITE, bg: CE_BRAND[500], kind: 'large' },
  { label: 'hero razryad chip (gold-200 on tinted slate-700)', fg: G[200], bg: over(CE_GOLD, 20, '#334155'), kind: 'text' },
  { label: 'avatar ring (gold 55%) on slate-900 hero', fg: over(CE_GOLD, 55, '#0f172a'), bg: '#0f172a', kind: 'ui' },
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

const DARK_GREEN: Pair[] = [
  { label: 'dark:text-green-400 on card', fg: G[400], bg: DARK_CARD, kind: 'text' },
  { label: 'dark:text-green-300 on card', fg: G[300], bg: DARK_CARD, kind: 'text' },
  { label: 'text-green-500 (dark step) on card', fg: GD[500], bg: DARK_CARD, kind: 'text' },
  { label: 'text-green-600 (dark step) on card', fg: GD[600], bg: DARK_CARD, kind: 'text' },
  { label: 'text-green-600 (dark step) on page', fg: GD[600], bg: DARK_PAGE, kind: 'text' },
  { label: 'dark:text-green-400 on dark:bg-green-900/30', fg: G[400], bg: over(G[900], 30, DARK_CARD), kind: 'text' },
  { label: 'success text (gold) on success tint', fg: CE_GOLD, bg: over(CE_GOLD, 20, DARK_CARD), kind: 'text' },
  { label: 'empire icon (gold) on card', fg: CE_GOLD, bg: DARK_CARD, kind: 'ui' },
  { label: 'avatar tile start (brand-400) vs card', fg: CE_BRAND[400], bg: DARK_CARD, kind: 'ui' },
  { label: 'coach success (gold) on coach surface', fg: CE_GOLD, bg: '#17141f', kind: 'text' },
  { label: 'puzzle rush ok (gold-400) on card', fg: G[400], bg: DARK_CARD, kind: 'text' },
]

/** Empire hero (burgundy gradient brand-600 → CE_HERO_TO), header avatar, primary buttons. */
const HERO: Pair[] = [
  ...[CE_BRAND[600], CE_HERO_TO].flatMap((bg) => [
    { label: `hero heading (white) on ${bg}`, fg: WHITE, bg, kind: 'text' as Kind },
    { label: `hero eyebrow / labels (gold) on ${bg}`, fg: CE_GOLD, bg, kind: 'text' as Kind },
    { label: `hero secondary text (white 75%) on ${bg}`, fg: over(WHITE, 75, bg), bg, kind: 'text' as Kind },
  ]),
  { label: 'hero photo ring (gold) on hero', fg: CE_GOLD, bg: CE_BRAND[600], kind: 'ui' },
  { label: 'hero initial (white) on avatar fill (brand-500 → 700)', fg: WHITE, bg: CE_BRAND[500], kind: 'large' },
  { label: 'header initial (white on brand-600)', fg: WHITE, bg: CE_BRAND[600], kind: 'text' },
  { label: 'header initial circle vs white bar', fg: CE_BRAND[600], bg: WHITE, kind: 'ui' },
  { label: 'header person icon (brand-600 on brand-100)', fg: CE_BRAND[600], bg: CE_BRAND[100], kind: 'ui' },
  { label: 'empire primary button label (white on brand-600)', fg: WHITE, bg: CE_BRAND[600], kind: 'text' },
  { label: 'empire primary button hover (white on brand-700)', fg: WHITE, bg: CE_BRAND[700], kind: 'text' },
  { label: 'mini-games banner button (brand-600 on gold)', fg: CE_BRAND[600], bg: CE_GOLD, kind: 'text' },
  { label: 'tournaments count badge (white on brand-500 → 600)', fg: WHITE, bg: CE_BRAND[500], kind: 'text' },
  { label: 'tournaments type chip (brand-600 on brand-50)', fg: CE_BRAND[600], bg: CE_BRAND[50], kind: 'text' },
  { label: 'tournaments link (brand-600 on white)', fg: CE_BRAND[600], bg: WHITE, kind: 'text' },
  { label: '/play heading (ink on brand-50 bot area)', fg: CE_TEXT, bg: CE_BRAND[50], kind: 'text' },
  { label: '/play friend button (white on brand-600)', fg: WHITE, bg: CE_BRAND[600], kind: 'text' },
  { label: 'text-gray-500 → neutral-500 on white', fg: N[500], bg: WHITE, kind: 'text' },
  { label: 'text-gray-600 → neutral-600 on gray-50', fg: N[600], bg: N[50], kind: 'text' },
  { label: 'text-gray-700 → neutral-700 on gray-100', fg: N[700], bg: N[100], kind: 'text' },
  { label: 'white on bg-gray-900 → neutral-900', fg: WHITE, bg: N[900], kind: 'text' },
  { label: 'puzzles card (white on sky-700 → brand-700)', fg: WHITE, bg: CE_BRAND[700], kind: 'text' },
]

/** The /coach stage on Chess Empire: burgundy-tinted darks instead of violet-grey. */
const COACH_STAGE = { bg: '#140a0d', surface: '#1f1216', border: '#3a2329', text: '#f3eff0', muted: '#ad949b', grabber: '#4a2d35' }
const COACH: Pair[] = [
  { label: 'coach text on stage', fg: COACH_STAGE.text, bg: COACH_STAGE.bg, kind: 'text' },
  { label: 'coach text on surface', fg: COACH_STAGE.text, bg: COACH_STAGE.surface, kind: 'text' },
  { label: 'coach muted on stage', fg: COACH_STAGE.muted, bg: COACH_STAGE.bg, kind: 'text' },
  { label: 'coach muted on surface', fg: COACH_STAGE.muted, bg: COACH_STAGE.surface, kind: 'text' },
  { label: 'coach gold accent text on surface', fg: CE_GOLD, bg: COACH_STAGE.surface, kind: 'text' },
  { label: 'coach success (gold) on surface', fg: CE_GOLD, bg: COACH_STAGE.surface, kind: 'text' },
  { label: 'coach danger (#ef4444) on stage', fg: '#ef4444', bg: COACH_STAGE.bg, kind: 'text' },
]

/** S2 "Parchment & gold line" (2026-12-13): parchment heroes, gold-line cards, tiles, streak card. */
const LEAGUE_TINTS = { C: '#cbd5e1', B: '#93c5fd', A: '#c4b5fd', Master: '#fde047' } as const
const S2_LIGHT: Pair[] = [
  { label: 'hero heading (brand-600 on parchment)', fg: CE_BRAND[600], bg: S2.parchment, kind: 'text' },
  { label: 'hero body text (muted on parchment)', fg: S2.muted, bg: S2.parchment, kind: 'text' },
  { label: 'hero streak / XP (brand-600 on parchment)', fg: CE_BRAND[600], bg: S2.parchment, kind: 'text' },
  { label: 'hero eyebrow label (brand-500 on parchment)', fg: CE_BRAND[500], bg: S2.parchment, kind: 'text' },
  { label: 'hero body text on the checker square', fg: S2.muted, bg: over(CE_GOLD, 13, S2.parchment), kind: 'text' },
  { label: 'hero heading on the checker square', fg: CE_BRAND[600], bg: over(CE_GOLD, 13, S2.parchment), kind: 'text' },
  { label: 'razryad chip (success ink on gold 20% over parchment)', fg: CE_SUCCESS_INK, bg: over(CE_GOLD, 20, S2.parchment), kind: 'text' },
  { label: 'hero photo-less initial (white on brand-500)', fg: WHITE, bg: CE_BRAND[500], kind: 'text' },
  ...Object.entries(LEAGUE_TINTS).map(([tier, hex]): Pair => ({ label: `league ${tier} tint on the burgundy badge`, fg: hex, bg: CE_BRAND[600], kind: 'large' })),
  { label: 'icon disc glyph (brand-600 on parchment)', fg: CE_BRAND[600], bg: S2.parchment, kind: 'ui' },
  { label: 'card text (ink on white)', fg: CE_TEXT, bg: WHITE, kind: 'text' },
  { label: 'tile label (ink on the parchment end of the tile)', fg: CE_TEXT, bg: S2.parchment, kind: 'text' },
  { label: 'streak heading (brand-600 on blush)', fg: CE_BRAND[600], bg: S2.blush, kind: 'text' },
  { label: 'streak body text (muted on blush)', fg: S2.muted, bg: S2.blush, kind: 'text' },
  { label: 'streak flame (gold on brand-600)', fg: CE_GOLD, bg: CE_BRAND[600], kind: 'ui' },
  { label: 'day dot done (white on brand-600)', fg: WHITE, bg: CE_BRAND[600], kind: 'text' },
  { label: 'day dot today (brand-600 on white)', fg: CE_BRAND[600], bg: WHITE, kind: 'text' },
  { label: 'day dot future (ink on white)', fg: CE_TEXT, bg: WHITE, kind: 'text' },
  { label: 'day dot missed (neutral-500 on white)', fg: N[500], bg: WHITE, kind: 'text' },
  { label: 'tournaments subtitle (muted on parchment)', fg: S2.muted, bg: S2.parchment, kind: 'text' },
]
const S2_DARK: Pair[] = [
  { label: 'dark hero heading (white on deep burgundy)', fg: WHITE, bg: S2.darkParchment, kind: 'text' },
  { label: 'dark hero body text', fg: S2.darkMuted, bg: S2.darkParchment, kind: 'text' },
  { label: 'dark hero streak / XP / eyebrow (gold)', fg: CE_GOLD, bg: S2.darkParchment, kind: 'text' },
  { label: 'dark hero body text on the checker square', fg: S2.darkMuted, bg: over(CE_GOLD, 6, S2.darkParchment), kind: 'text' },
  { label: 'dark razryad chip (gold on gold 20%)', fg: CE_GOLD, bg: over(CE_GOLD, 20, S2.darkParchment), kind: 'text' },
  ...Object.entries(LEAGUE_TINTS).map(([tier, hex]): Pair => ({ label: `dark league ${tier} tint on the burgundy badge`, fg: hex, bg: CE_BRAND[600], kind: 'large' })),
  { label: 'dark card text', fg: DARK_TEXT, bg: S2.darkParchment, kind: 'text' },
  { label: 'dark card muted text (#999)', fg: '#999999', bg: S2.darkParchment, kind: 'text' },
  { label: 'dark icon disc glyph (gold)', fg: CE_GOLD, bg: S2.darkParchment, kind: 'ui' },
  { label: 'dark tile label (white on the blush end)', fg: WHITE, bg: S2.darkBlush, kind: 'text' },
  { label: 'dark streak body text on blush', fg: S2.darkMuted, bg: S2.darkBlush, kind: 'text' },
  { label: 'dark day dot (muted on blush)', fg: S2.darkMuted, bg: S2.darkBlush, kind: 'text' },
  { label: 'dark day dot today (gold on deep burgundy)', fg: CE_GOLD, bg: S2.darkParchment, kind: 'text' },
  { label: 'dark day dot done (white on brand-600)', fg: WHITE, bg: CE_BRAND[600], kind: 'text' },
  { label: 'dark gold piece / line on deep burgundy', fg: CE_GOLD, bg: S2.darkParchment, kind: 'ui' },
]

/**
 * Dark 500–700 steps are used both as text on near-black and as fills under white text, so no
 * step can pass both; each keeps (within 10%) the contrast of the Tailwind v4 green it replaces.
 */
const TAILWIND_GREEN = { 500: '#00c950', 600: '#00a63e', 700: '#008236' } as const

/** `--name: value;` declarations of the first rule whose selector is exactly `selector`. */
function block(css: string, selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`)
  expect(start, selector).toBeGreaterThan(-1)
  const body = css.slice(start, css.indexOf('}', start))
  return Object.fromEntries([...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]))
}

/** Declarations of every rule whose selector is exactly `selector`, later rules winning. */
function allBlocks(css: string, selector: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (let i = css.indexOf(`${selector} {`); i > -1; i = css.indexOf(`${selector} {`, i + 1)) {
    const body = css.slice(i, css.indexOf('}', i))
    for (const m of body.matchAll(/(--[\w-]+):\s*([^;]+);/g)) out[m[1]] = m[2].trim()
  }
  return out
}

function hsl(hex: string): [number, number] {
  const [r, g, b] = rgb(hex).map((v) => v / 255)
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  if (max === min) return [0, 0]
  const d = max - min
  const l = (max + min) / 2
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [h * 60, s * 100]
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

  it('maps every Tailwind green / emerald / teal / lime step to the gold scale', () => {
    const tw = allBlocks(css, 'html[data-theme="chess-empire"]')
    for (const family of ['green', 'emerald', 'teal', 'lime']) {
      for (const step of Object.keys(G)) expect(tw[`--color-${family}-${step}`], `${family}-${step}`).toBe(`var(--ce-gold-${step})`)
    }
    const light = block(css, 'html[data-theme="chess-empire"]')
    for (const [step, hex] of Object.entries(G)) expect(light[`--ce-gold-${step}`], `--ce-gold-${step}`).toBe(hex)
    expect(light['--ce-success-ink']).toBe(CE_SUCCESS_INK)
    const dark = block(css, 'html.dark[data-theme="chess-empire"]')
    for (const [step, hex] of Object.entries(GD)) expect(dark[`--ce-gold-${step}`], `dark --ce-gold-${step}`).toBe(hex)
  })

  it('rings the mascot circle in burgundy (gold on the dark page)', () => {
    expect(css).toMatch(/html\[data-theme="chess-empire"\] \[data-mascot-ring\] \{\s*border-color: var\(--brand-600\);/)
    expect(css).toMatch(/html\.dark\[data-theme="chess-empire"\] \[data-mascot-ring\] \{\s*border-color: var\(--gold\);/)
  })

  it('paints the empire hero burgundy with gold labels and a gold photo ring', () => {
    const light = block(css, 'html[data-theme="chess-empire"]')
    expect(light['--ce-hero-from']).toBe('var(--brand-600)')
    expect(light['--ce-hero-to']).toBe(CE_HERO_TO)
    expect(light['--ce-ring']).toBe('var(--gold)')
    expect(light['--ce-hero-muted']).toBe('rgb(255 255 255 / 0.75)')
    expect(light['--ce-primary']).toBe('var(--brand-600)')
    expect(css).toMatch(/\[data-ce-hero\] \{\s*--tw-gradient-from: var\(--ce-hero-from\);\s*--tw-gradient-to: var\(--ce-hero-to\);/)
    expect(css).toMatch(/\[data-ce-hero\] \.text-slate-400 \{\s*color: var\(--gold\);/)
    expect(css).toMatch(/\[data-ce-primary\] \{\s*background-color: var\(--ce-primary\);/)
  })

  it('meets WCAG contrast for every hero / header avatar / primary button pair', () => {
    expect(failures(HERO)).toEqual([])
  })

  it('mirrors the S2 parchment surfaces in brand.ts', () => {
    const light = allBlocks(css, 'html[data-theme="chess-empire"]')
    const dark = allBlocks(css, 'html.dark[data-theme="chess-empire"]')
    expect(light['--ce-parchment']).toBe(S2.parchment)
    expect(light['--ce-blush']).toBe(S2.blush)
    expect(light['--ce-s2-muted']).toBe(S2.muted)
    expect(dark['--ce-parchment']).toBe(S2.darkParchment)
    expect(dark['--ce-blush']).toBe(S2.darkBlush)
    expect(dark['--ce-s2-muted']).toBe(S2.darkMuted)
    expect(light['--ce-checker-ink']).toBe('rgb(194 165 128 / 0.13)')
    expect(dark['--ce-checker-ink']).toBe('rgb(194 165 128 / 0.06)')
  })

  it('never puts gold text on the light S2 surfaces', () => {
    for (const bg of [WHITE, S2.parchment, S2.blush]) expect(contrast(CE_GOLD, bg)).toBeLessThan(MIN.text)
    const textPairs = S2_LIGHT.filter((p) => p.kind !== 'ui' && [WHITE, S2.parchment, S2.blush].includes(p.bg))
    expect(textPairs.filter((p) => p.fg === CE_GOLD)).toEqual([])
    expect(failures([{ label: 'gold text on parchment', fg: CE_GOLD, bg: S2.parchment, kind: 'text' }])).toHaveLength(1)
  })

  it('meets WCAG contrast for every S2 pair (light)', () => {
    expect(failures(S2_LIGHT)).toEqual([])
  })

  it('meets WCAG contrast for every S2 pair (dark)', () => {
    expect(failures(S2_DARK)).toEqual([])
  })

  it('maps Tailwind gray / slate to true neutrals and sky to burgundy', () => {
    const tw = allBlocks(css, 'html[data-theme="chess-empire"]')
    for (const [step, hex] of Object.entries(N)) {
      expect(tw[`--ce-neutral-${step}`], `--ce-neutral-${step}`).toBe(hex)
      expect(hsl(hex)[1], `neutral-${step} saturation`).toBe(0)
      for (const family of ['gray', 'slate']) expect(tw[`--color-${family}-${step}`], `${family}-${step}`).toBe(`var(--ce-neutral-${step})`)
      expect(tw[`--color-sky-${step}`], `sky-${step}`).toBe(`var(--brand-${step})`)
    }
  })

  it('tints the /coach stage burgundy and keeps it readable', () => {
    const coach = block(css, 'html[data-theme="chess-empire"] .coach-theme')
    for (const [key, hex] of Object.entries(COACH_STAGE)) expect(coach[`--coach-${key}`], `--coach-${key}`).toBe(hex)
    for (const hex of Object.values(COACH_STAGE)) {
      const [h, sat] = hsl(hex)
      expect(sat <= 20 || h >= 330 || h <= 20, `${hex} is burgundy-hued or neutral`).toBe(true)
    }
    expect(failures(COACH)).toEqual([])
  })

  it('declares only burgundy, gold or neutral colours in the Chess Empire theme', () => {
    const themed = css.slice(css.indexOf('CHESS EMPIRE THEME'))
    const off = [...themed.matchAll(/#[0-9a-f]{6}\b/gi)].map((m) => m[0]).filter((hex) => {
      const [h, s] = hsl(hex)
      return s > 20 && !(h >= 330 || h <= 20 || (h >= 30 && h <= 50))
    })
    expect(off).toEqual([])
  })

  it('never declares a green in the Chess Empire theme', () => {
    const themed = css.slice(css.indexOf('CHESS EMPIRE THEME'))
    const greens = [...themed.matchAll(/#[0-9a-f]{6}\b/gi)].map((m) => m[0]).filter((hex) => {
      const [h, s] = hsl(hex)
      return h >= 75 && h <= 185 && s > 20
    })
    expect(greens).toEqual([])
  })

  it('meets WCAG contrast for every green → gold pair (light)', () => {
    expect(failures(LIGHT_GREEN)).toEqual([])
  })

  it('meets WCAG contrast for every green → gold pair (dark)', () => {
    expect(failures(DARK_GREEN)).toEqual([])
  })

  it('keeps the dark-mode contrast of the greens it replaces', () => {
    for (const step of [500, 600, 700] as const) {
      const [gold, green] = [GD[step], TAILWIND_GREEN[step]]
      expect(contrast(gold, DARK_CARD), `text-green-${step} on card`).toBeGreaterThanOrEqual(0.9 * contrast(green, DARK_CARD))
      expect(contrast(WHITE, gold), `white on bg-green-${step}`).toBeGreaterThanOrEqual(0.9 * contrast(WHITE, green))
    }
  })
})

describe('quick-action tile gold light cascade', () => {
  const css = readFileSync(join(ROOT, 'src/app/globals.css'), 'utf8')
  const rules = [...css.matchAll(/([^{}]*\[data-ce-tile-sweep\][^{}]*)\{([^}]*)\}/g)]

  it('is scoped to the Chess Empire theme only', () => {
    expect(rules.length).toBeGreaterThan(0)
    for (const [, selector] of rules) expect(selector).toMatch(/html(\.dark)?\[data-theme="chess-empire"\]/)
  })

  it('runs one tile at a time on a slow cycle, slower than the 3s tournament shimmer', () => {
    const base = rules.find(([, sel]) => !sel.includes('.dark'))![2]
    expect(base).toMatch(/animation:\s*ce-tile-sweep 14s/)
    expect(base).toMatch(/animation-delay:\s*calc\(1s \+ var\(--ce-sweep-i, 0\) \* 1\.5s\)/)
  })

  it('switches off under prefers-reduced-motion', () => {
    expect(css).toMatch(/prefers-reduced-motion: reduce\)\s*\{\s*html\[data-theme="chess-empire"\] \[data-ce-tile-sweep\] \{ animation: none; \}/)
  })
})

describe('Learning Journey card matches the quick-action tiles', () => {
  const css = readFileSync(join(ROOT, 'src/app/globals.css'), 'utf8')
  const dash = readFileSync(join(ROOT, 'src/app/dashboard/ChessterDashboard.tsx'), 'utf8')
  const body = (sel: string) => css.match(new RegExp(`html\\[data-theme="chess-empire"\\] ${sel.replace(/[[\]"]/g, '\\$&')} \\{([^}]*)\\}`))?.[1] ?? ''

  it('tile gradient ends in parchment, and the tile-card is filled with that parchment', () => {
    expect(body('[data-ce-tile]')).toMatch(/background-image:\s*var\(--ce-tile-bg\)/)
    expect(css).toMatch(/--ce-tile-bg:\s*linear-gradient\([^;]*var\(--ce-parchment\)\)/)
    const card = body('[data-ce-card="tile"]')
    expect(card).toMatch(/background-color:\s*var\(--ce-parchment\) !important/)
    expect(card).toMatch(/background-image:\s*none/)
  })

  it('the Learning Journey card opts in', () => {
    expect(dash).toMatch(/data-ce-card="tile" data-testid="learning-journey-card"/)
  })

  it('/learn wraps its path in the same card, styled only on CE', () => {
    const learn = readFileSync(join(ROOT, 'src/app/learn/LearnClient.tsx'), 'utf8')
    const wrapper = learn.match(/<div data-ce-card="tile" data-ce-journey[^>]*>/)?.[0] ?? ''
    expect(wrapper).toContain('data-testid="learning-journey-card"')
    expect(wrapper).not.toMatch(/className=/)
    expect(body('[data-ce-journey]')).toMatch(/padding:\s*1\.5rem/)
  })
})

describe('every page top wears the Mini-games gold-line card', () => {
  const css = readFileSync(join(ROOT, 'src/app/globals.css'), 'utf8')
  const bare = 'html[data-theme="chess-empire"] [data-ce-s2-hero]:not([data-ce-s2-hero="panel"], [data-ce-s2-hero="card"])'
  const rule = (sel: string) => css.slice(css.indexOf(`${sel} {`), css.indexOf('}', css.indexOf(`${sel} {`)))

  it('the full-width band goes clear and its inner container gets the gold line', () => {
    expect(rule(bare)).toMatch(/background:\s*none/)
    const card = rule(`${bare} > div`)
    expect(card).toMatch(/border:\s*1\.5px solid var\(--ce-gold-line\)/)
    expect(card).toMatch(/border-radius:\s*24px/)
    expect(card).toMatch(/background-color:\s*var\(--ce-parchment\)/)
  })

  it.each([
    'src/app/dashboard/ChessterDashboard.tsx',
    'src/app/learn/LearnClient.tsx',
    'src/app/profile/page.tsx',
    'src/app/settings/page.tsx',
  ])('%s top has a single inner container', (file) => {
    const src = readFileSync(join(ROOT, file), 'utf8')
    expect(src).toMatch(/<div data-ce-s2-hero>\s*<div className="max-w-/)
  })
})
