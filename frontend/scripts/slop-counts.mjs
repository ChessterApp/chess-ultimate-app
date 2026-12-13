#!/usr/bin/env node
// Design-slop counters for the apex app's chrome (appllama audit items 13/14/15/16).
//   node scripts/slop-counts.mjs          → report
//   node scripts/slop-counts.mjs --check  → also exit 1 when a target is missed
//
// Targets: accent hue families = purple + semantic green/red only; bg-gradient-* outside the
// allowlist = 0; arbitrary rounded-[…] values = 0 (no allowlist for radii); files importing
// @mui/icons-material = 0 (lucide-react is the one icon family); icon-like emoji outside the
// emoji allowlist = 0.
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;

// Files whose colours / gradients are content, not chrome. Paths are relative to frontend/.
// A trailing "/" allowlists a whole directory.
// The Chess Empire S2 "Parchment & gold line" patterns (parchment checkerboard heroes, white →
// parchment quick-action tiles, parchment → blush streak card; approved by Alex 2026-12-13) are
// CSS in globals.css's chess-empire block, scoped to html[data-theme="chess-empire"]. This scan
// reads TS/TSX class names only, so they need no entry here; keep new S2 gradients in that block.
export const CONTENT_ALLOWLIST = {
  'src/components/tug-of-war/': 'Tug of War game: team colours + arena art',
  'src/app/games/(gated)/tug-of-war/': 'Tug of War game screen',
  'src/app/games/(gated)/page.tsx': 'game hero art overlays on the games hub',
  'src/components/wheel/': 'Wheel game art (wheel segments, winner card)',
  'src/components/play/': 'bot worlds + bot cards (game hero art)',
  'src/data/bots.ts': 'bot world palettes (game hero art)',
  'src/data/empireCoaches.ts': 'Chess Empire coach roster art (tenant)',
  'src/lib/livePlayTheme.ts': 'live-play board theme',
  'src/components/empire/': 'Chess Empire tenant surfaces (tenant branding, out of scope)',
  'src/app/tournaments/CETournamentsView.tsx': 'Chess Empire tenant tournaments view',
  'src/components/school-onboarding/BrandPreviewPanel.tsx': "preview of a school's own brand colours",
  'src/app/super-admin/usage/page.tsx': 'chart series colours (data viz)',
  'src/components/opponent/ReplayEvalBar.tsx': 'eval bar',
  'src/components/companion/WatchtowerBoard.tsx': 'board squares',
  'src/app/coins/page.tsx': 'Kaspi payment-provider brand red (payments)',
};

// Files where emoji are content (chat/coach prose, bot personas, user input, tenant surfaces),
// not icons. Same path rules as CONTENT_ALLOWLIST.
export const EMOJI_ALLOWLIST = {
  'src/data/bots.ts': 'bot persona content (names, greetings, taunts)',
  'src/lib/wheel/': 'Wheel game segment presets (game content)',
  'src/components/wheel/ConfigEditor.tsx': 'placeholder for the user-entered segment emoji (user input)',
  'src/server/mastra/': 'coach LLM prompts (message prose)',
  'src/lib/coach/play.ts': 'move-verdict notation glyph (★ best move) in coach content',
  'src/components/mascot/': 'mascot mood faces + speech-bubble prose (character art)',
  'src/components/empire/': 'Chess Empire tenant surfaces (tenant branding, out of scope)',
  'src/data/empireCoaches.ts': 'Chess Empire coach roster (tenant)',
  'src/app/api/gamification/coins/instructions/route.ts': 'Kaspi payment-instruction message text (payments)',
};

// Extended_Pictographic minus ©®™; chess pieces count only in emoji presentation (U+FE0F) —
// as text glyphs they are notation, not icons.
const EMOJI_RE = /(?:(?![©®™\u2654-\u265F])\p{Extended_Pictographic}|[\u2654-\u265F]\uFE0F)/gu;
const COMMENT_LINE_RE = /^\s*(?:\/\/|\/\*|\*|\{\/\*)/;

const HUES = [
  'red', 'orange', 'amber', 'yellow', 'lime', 'green', 'emerald', 'teal', 'cyan', 'sky',
  'blue', 'indigo', 'violet', 'purple', 'fuchsia', 'pink', 'rose', 'brand',
];
const TARGET_FAMILIES = new Set(['purple', 'green', 'red']);
const UTIL = '(?:bg|text|border(?:-[trblxyse])?|ring|ring-offset|from|via|to|fill|stroke|shadow|outline|divide|placeholder|accent|caret|decoration)';
const PALETTE_RE = new RegExp(`(?<![\\w-])(?:[\\w-]+:)*${UTIL}-(${HUES.join('|')})-\\d{2,3}\\b`, 'g');
const HEX_RE = new RegExp(`(?<![\\w-])(?:[\\w-]+:)*${UTIL}-\\[#([0-9a-fA-F]{3,8})\\]`, 'g');
const GRADIENT_RE = /(?<![\w-])(?:[\w-]+:)*bg-(?:gradient|linear|radial|conic)-[\w[\]-]+/g;
const RADIUS_RE = /(?<![\w-])(?:[\w-]+:)*rounded(?:-[trblse]{1,2})?-\[[^\]\s]+\]/g;

// Arbitrary hex → hue family, so `bg-[#3b82f6]` can't hide a blue. Low-saturation = neutral.
function hexFamily(hex) {
  const h = hex.length <= 4 ? [...hex.slice(0, 3)].map((c) => c + c).join('') : hex.slice(0, 6);
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (s < 0.2 || d < 0.08) return null;
  let hue = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  hue = (hue * 60 + 360) % 360;
  if (hue < 15 || hue >= 345) return 'red';
  if (hue < 40) return 'orange';
  if (hue < 65) return 'yellow';
  if (hue < 165) return 'green';
  if (hue < 200) return 'teal';
  if (hue < 250) return 'blue';
  return 'purple';
}

// Committed source only (untracked WIP isn't the app); tests aren't chrome.
const sourceFiles = () =>
  execSync("git ls-files 'src/*.ts' 'src/*.tsx' 'src/*.js' 'src/*.jsx'", { cwd: ROOT })
    .toString()
    .trim()
    .split('\n')
    .filter((f) => !f.includes('__tests__/') && !/\.(test|spec)\.[jt]sx?$/.test(f));

const inList = (list, rel) =>
  Object.keys(list).some((k) => (k.endsWith('/') ? rel.startsWith(k) : rel === k));
const allowed = (rel) => inList(CONTENT_ALLOWLIST, rel);

const families = new Map(); // family → { count, files: Map<rel, n> }
const gradients = [];
const radii = [];
const muiIconFiles = [];
const emoji = [];
const bump = (fam, rel) => {
  const f = families.get(fam) ?? { count: 0, files: new Map() };
  f.count++;
  f.files.set(rel, (f.files.get(rel) ?? 0) + 1);
  families.set(fam, f);
};

for (const rel of sourceFiles()) {
  const text = readFileSync(join(ROOT, rel), 'utf8');
  for (const m of text.matchAll(RADIUS_RE)) radii.push(`${rel}: ${m[0]}`);
  if (text.includes('@mui/icons-material')) muiIconFiles.push(rel);
  if (!inList(EMOJI_ALLOWLIST, rel)) {
    text.split('\n').forEach((line, i) => {
      if (COMMENT_LINE_RE.test(line)) return;
      for (const m of line.matchAll(EMOJI_RE)) emoji.push(`${rel}:${i + 1}: ${m[0]}`);
    });
  }
  if (allowed(rel)) continue;
  // `brand` is the purple accent routed through the globals.css brand scale.
  for (const m of text.matchAll(PALETTE_RE)) bump(m[1] === 'brand' ? 'purple' : m[1], rel);
  for (const m of text.matchAll(HEX_RE)) {
    const fam = hexFamily(m[1]);
    if (fam) bump(fam, rel);
  }
  for (const m of text.matchAll(GRADIENT_RE)) gradients.push(`${rel}: ${m[0]}`);
}

const famNames = [...families.keys()].sort((a, b) => families.get(b).count - families.get(a).count);
const offTarget = famNames.filter((f) => !TARGET_FAMILIES.has(f));

console.log(`Allowlisted content paths (${Object.keys(CONTENT_ALLOWLIST).length}):`);
for (const [k, why] of Object.entries(CONTENT_ALLOWLIST)) console.log(`  ${k} — ${why}`);
console.log('');
console.log(`Accent hue families in chrome: ${famNames.length} (${famNames.map((f) => `${f} ${families.get(f).count}`).join(', ')})`);
for (const f of offTarget) {
  const top = [...families.get(f).files].sort((a, b) => b[1] - a[1]).slice(0, 8);
  console.log(`  off-target ${f}: ${top.map(([p, n]) => `${p} (${n})`).join(', ')}`);
}
console.log(`bg-gradient-* outside allowlist: ${gradients.length}`);
for (const g of gradients.slice(0, 20)) console.log(`  ${g}`);
console.log(`Arbitrary rounded-[…] values: ${radii.length}`);
for (const r of radii.slice(0, 20)) console.log(`  ${r}`);
console.log('');
console.log(`Emoji allowlist (${Object.keys(EMOJI_ALLOWLIST).length}):`);
for (const [k, why] of Object.entries(EMOJI_ALLOWLIST)) console.log(`  ${k} — ${why}`);
console.log(`Files importing @mui/icons-material: ${muiIconFiles.length}`);
for (const f of muiIconFiles.slice(0, 20)) console.log(`  ${f}`);
console.log(`Icon-like emoji outside allowlist: ${emoji.length}`);
for (const e of emoji.slice(0, 20)) console.log(`  ${e}`);

const ok =
  offTarget.length === 0 &&
  gradients.length === 0 &&
  radii.length === 0 &&
  muiIconFiles.length === 0 &&
  emoji.length === 0;
console.log('');
console.log(`Targets (purple+green+red / 0 / 0 / 0 / 0): ${ok ? 'MET' : 'NOT MET'}`);
if (process.argv.includes('--check') && !ok) process.exit(1);
