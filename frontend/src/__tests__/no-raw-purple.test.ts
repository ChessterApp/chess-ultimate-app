import { describe, it, expect } from 'vitest'
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { BRAND_ALT, BRAND_HEX, BRAND_MD, BRAND_META } from '@/theme/brand'

/**
 * Every purple in the app must come from the brand scale in globals.css (`*-brand-*` utilities,
 * `var(--brand-…)`, or the src/theme/brand.ts mirror), so a per-host theme can recolour the whole
 * app by overriding that one block. Purple Tailwind utilities and purple hex / rgb() literals
 * anywhere else fail this test.
 */
const ROOT = resolve(__dirname, '../..')

// Purple that is content or semantics rather than brand chrome, or can't use the scale.
const ALLOWLIST: Record<string, string> = {
  'src/app/globals.css': 'defines the brand scale',
  'src/theme/brand.ts': 'sRGB mirror of the scale for non-CSS contexts',
  'src/app/global-error.tsx': 'renders without globals.css when the root layout crashes, so fallbacks must be literals',
  'src/data/bots.ts': 'per-bot identity palettes (one hue per bot, hex+alpha string building)',
  'src/components/play/WorldScenery.tsx': 'bot-world scenery art, same palettes as bots.ts',
  'src/lib/tug-of-war/bot.ts': 'per-bot identity colour',
  'src/lib/companion/state.ts': 'companion species colour (owl)',
  'src/lib/nags.ts': 'move-quality annotation colours (semantic, like green/red)',
  'src/components/chessdotcom/ChessDotComTypes.ts': 'time-control colour coding (classical)',
  'src/lib/themes/helper.ts': 'positional-theme chart category palette',
  'src/components/tabs/PositionRadarAnalysis.tsx': 'positional-theme chart category palette',
  'src/components/tabs/GameReviewDialog.tsx': 'chart series colour from the positional-theme palette',
  'src/components/analysis/AiChessboard.tsx': 'board-mode colour coding (puzzle/play/review/analysis), hex+alpha string building',
  'src/app/for-schools/start/brand/page.tsx': "palette options a school picks for its own brand",
  'src/lib/wheel/': 'Wheel game segment presets (game content)',
  'src/components/wheel/': 'Wheel game art and confetti (game content)',
}

const UTILITY =
  /(?<![\w-])(?:[\w-]+:)*-?(?:bg|text|border(?:-[trblxyse])?|ring-offset|ring|from|to|via|fill|stroke|outline|shadow|accent|decoration|divide|placeholder|caret)-(?:purple|violet|fuchsia)-\d+/g
// 3-digit hex only with a letter in it: `#418` is a React error number, not a colour.
const HEX = /(?<![\w&])#([0-9a-fA-F]{8}|[0-9a-fA-F]{6}|(?=[0-9]*[a-fA-F])[0-9a-fA-F]{3})(?![0-9a-fA-F\w])/g
const RGB = /rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})/g

/** Hue 255–315° with real saturation = violet / purple / magenta. */
function isPurple(r: number, g: number, b: number): boolean {
  const [R, G, B] = [r / 255, g / 255, b / 255]
  const max = Math.max(R, G, B)
  const min = Math.min(R, G, B)
  const d = max - min
  const l = (max + min) / 2
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1))
  if (s < 0.2 || d < 0.08) return false
  let h = max === R ? ((G - B) / d) % 6 : max === G ? (B - R) / d + 2 : (R - G) / d + 4
  h = (h * 60 + 360) % 360
  return h >= 255 && h < 315
}

const hexRgb = (hex: string): [number, number, number] => {
  const h = hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex.slice(0, 6)
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number]
}

function findRawPurple(text: string): string[] {
  const hits: string[] = []
  text.split('\n').forEach((line, i) => {
    for (const m of line.matchAll(UTILITY)) hits.push(`${i + 1}: ${m[0]}`)
    for (const m of line.matchAll(HEX)) if (isPurple(...hexRgb(m[1]))) hits.push(`${i + 1}: ${m[0]}`)
    for (const m of line.matchAll(RGB)) if (isPurple(+m[1], +m[2], +m[3])) hits.push(`${i + 1}: ${m[0]}`)
  })
  return hits
}

// Committed app source only (untracked WIP isn't the app); test fixtures aren't chrome.
const sourceFiles = () =>
  execSync("git ls-files 'src/*.ts' 'src/*.tsx' 'src/*.js' 'src/*.jsx' 'src/*.mjs' 'src/*.css'", { cwd: ROOT })
    .toString()
    .trim()
    .split('\n')
    .filter((f) => !f.includes('__tests__/') && !/\.(test|spec)\.[jt]sx?$/.test(f))

const allowed = (rel: string) =>
  Object.keys(ALLOWLIST).some((k) => (k.endsWith('/') ? rel.startsWith(k) : rel === k))

describe('no raw purple outside the brand scale', () => {
  it('detects utilities and literals', () => {
    expect(findRawPurple('<div className="hover:bg-purple-600 text-violet-700/50 from-fuchsia-300">')).toHaveLength(3)
    expect(findRawPurple("color: '#9333ea'; x: '#7C3AED'; y: '#8209a3ff'")).toHaveLength(3)
    expect(findRawPurple('box-shadow: 0 0 0 3px rgba(124, 58, 237, 0.16)')).toHaveLength(1)
    expect(findRawPurple("'#22c55e' '#ec4899' '#3b82f6' '#1f2937' React #418 bg-brand-600")).toEqual([])
  })

  it('finds none in app source', () => {
    const hits = sourceFiles()
      .filter((rel) => !allowed(rel))
      .flatMap((rel) => findRawPurple(readFileSync(join(ROOT, rel), 'utf8')).map((h) => `${rel}:${h}`))
    expect(hits).toEqual([])
  })

  it('keeps src/theme/brand.ts in sync with globals.css', () => {
    const css = readFileSync(join(ROOT, 'src/app/globals.css'), 'utf8')
    // The first declaration is the :root default; later ones are site-theme overrides.
    const vars: Record<string, string> = {}
    for (const m of css.matchAll(/(--brand-[\w-]+):\s*([^;]+);/g)) vars[m[1]] ??= m[2].trim()
    const mirror = [
      ...Object.entries(BRAND_HEX).map(([k, v]) => [`--brand-hex-${k}`, v]),
      ...Object.entries(BRAND_ALT).map(([k, v]) => [`--brand-alt-${k}`, v]),
      ...Object.entries(BRAND_MD).map(([k, v]) => [`--brand-md-${k}`, v]),
      ['--brand-meta', BRAND_META],
    ]
    for (const [name, value] of mirror) expect(vars[name], name).toBe(value)
  })
})
