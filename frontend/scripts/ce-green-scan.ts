/**
 * Chess Empire colour scan: loads chess-empire host pages in Chromium (390 + 1280, light + dark),
 * reads the computed colours of every visible element and reports
 *  - `green`: any green colour (HSL hue 75°–185°, saturation > 20%), text included;
 *  - `nonbrand`: any other saturated (> 20%) hue outside burgundy (330°–20°) and gold (30°–50°)
 *    on backgrounds, gradients, borders, outlines, rings/shadows, fills and strokes. Text colour
 *    isn't checked for this one: neutral greys are fine for text and borders.
 * Screenshots and a JSON report go to CE_SCAN_OUT.
 *
 *   npx playwright test -c scripts/ce-green-scan.config.ts
 *
 * Env:
 *   CE_SCAN_PORT    local port serving the build; chess-empire.chesster.io:80 is mapped to it so
 *                   middleware sees the real Host (default 3101)
 *   CE_SCAN_OUT     output dir (default /tmp/ce-green-scan)
 *   CE_SCAN_ROUTES  comma list to limit the pages (names or paths)
 *   CLERK_SECRET_KEY  signs e2e-bot in for the signed-in pages (default: frontend/.env.local);
 *                   set it empty to scan signed-out pages only
 *
 * The coach home (`/` for a CE coach) and the verified-student home are server-rendered from the
 * CE backend for real CE accounts, which the e2e-bot isn't. They are scanned as harness pages:
 * the components are rendered with fixture props and swapped into a real CE page, so they get
 * the build's real CSS and theme.
 */
import fs from 'fs';
import path from 'path';
import { createJiti } from 'jiti';
import { test, chromium, type Browser, type Page } from '@playwright/test';
import { installClerkShim } from '../e2e/smoke/helpers';
import { clerkSecretKey } from '../e2e/smoke/auth/bot';
import { signInAsBot } from '../e2e/smoke/auth/sign-in';

const BASE = 'http://chess-empire.chesster.io';
const PORT = process.env.CE_SCAN_PORT || '3101';
const OUT = process.env.CE_SCAN_OUT || '/tmp/ce-green-scan';
const VIEWPORTS = { mobile: { width: 390, height: 844 }, desktop: { width: 1280, height: 900 } };
const THEMES = ['light', 'dark'] as const;
const STILL = '*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}';

interface Route {
  name: string;
  path: string;
  signedIn?: boolean;
  /** Harness page (scripts/ce-green-harness.tsx) swapped into the page's <main>. */
  harness?: 'coachHome' | 'studentHome';
}

/**
 * Out of scope: the chessboard, third-party embeds, and the bot tier worlds / per-bot palettes on
 * /play (world art and bot identity, like the bot portraits — needs Alex's decision). Matches are
 * reported with their reason but not counted. (Images have no CSS colour to read.)
 */
const TIER_SECTIONS = ':is([data-testid=roster-section-beginner],[data-testid=roster-section-intermediate],[data-testid=roster-section-advanced],[data-testid=roster-section-master])';
const EXCLUDE: Record<string, string> = {
  'cg-wrap, cg-container, cg-board, .cg-wrap, .cg-wrap *, [data-testid=mini-board] *': 'chessboard',
  // /settings board-theme swatches (4×4) and board preview (8×8): board square colours.
  '.aspect-square.grid-cols-4, .aspect-square.grid-cols-4 *, .aspect-square.grid-cols-8, .aspect-square.grid-cols-8 *': 'chessboard',
  iframe: 'third-party embed',
  [`${TIER_SECTIONS}, ${TIER_SECTIONS} *, [data-testid=world-scenery], [data-testid=world-scenery] *`]: 'bot tier world / bot palette',
};

const ROUTES: Route[] = [
  // Signed out (the step 2 set).
  ...['/', '/sign-in', '/play', '/learn', '/puzzles', '/leaderboard', '/upgrade', '/dashboard', '/profile'].map((p) => ({
    name: `out-${p === '/' ? 'home' : p.slice(1)}`,
    path: p,
  })),
  // Signed in as e2e-bot.
  ...['/', '/dashboard', '/profile', '/settings', '/play', '/tournaments', '/games', '/puzzle', '/puzzles', '/coach', '/learn'].map((p) => ({
    name: `in-${p === '/' ? 'home' : p.slice(1)}`,
    path: p,
    signedIn: true,
  })),
  // Coach / verified-student homes, swapped into a real CE page.
  { name: 'harness-coach-home', path: '/leaderboard', harness: 'coachHome' },
  { name: 'harness-student-home', path: '/leaderboard', harness: 'studentHome' },
];

/**
 * Playwright's loader compiles .tsx with its own component-testing JSX runtime, so the harness
 * components are loaded through jiti (real React JSX) instead.
 */
async function harnessMarkup(): Promise<Record<'coachHome' | 'studentHome', string>> {
  const jiti = createJiti(__filename, { jsx: { runtime: 'automatic' }, alias: { '@': path.resolve(__dirname, '../src') } });
  const mod = await jiti.import<{ renderHarness: () => Record<'coachHome' | 'studentHome', string> }>(
    path.resolve(__dirname, 'ce-green-harness.tsx'),
  );
  return mod.renderHarness();
}

interface Finding {
  page: string;
  viewport: string;
  theme: string;
  element: string;
  prop: string;
  value: string;
  hex: string;
  hue: number;
  sat: number;
  kind: 'green' | 'nonbrand';
  text: string;
  excluded?: string;
}

/** Runs in the page: every green / non-brand computed colour on visible elements. */
function scanPage(exclude: Record<string, string>) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 1;
  const cx = cv.getContext('2d', { willReadFrequently: true })!;
  const cache = new Map<string, { hex: string; a: number } | null>();

  /** Any CSS colour → opaque sRGB hex + its alpha (null when unparseable / transparent). */
  function parse(s: string) {
    if (cache.has(s)) return cache.get(s)!;
    const read = (c: string) => {
      cx.clearRect(0, 0, 1, 1);
      cx.fillStyle = '#010203';
      cx.fillStyle = c;
      if (cx.fillStyle === '#010203' && !/^#010203$/i.test(c)) return null;
      cx.fillRect(0, 0, 1, 1);
      return cx.getImageData(0, 0, 1, 1).data;
    };
    const raw = read(s);
    let out: { hex: string; a: number } | null = null;
    if (raw && raw[3] > 0) {
      // Hue from the colour itself, not from its premultiplied low-alpha rounding.
      const opaque = read(`rgb(from ${s} r g b / 1)`) ?? raw;
      out = { hex: '#' + [0, 1, 2].map((i) => opaque[i].toString(16).padStart(2, '0')).join(''), a: raw[3] / 255 };
    }
    cache.set(s, out);
    return out;
  }

  function hsl(hex: string) {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    const mx = Math.max(r, g, b);
    const mn = Math.min(r, g, b);
    const l = (mx + mn) / 2;
    if (mx === mn) return { h: 0, s: 0 };
    const d = mx - mn;
    const s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    let h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h *= 60;
    return { h: Math.round(h), s: Math.round(s * 100) };
  }

  const COLOR_RE = /(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\((?:[^()]|\([^()]*\))*\)|#[0-9a-f]{3,8}\b/gi;
  const colorsIn = (v: string) => (v && v !== 'none' ? v.match(COLOR_RE) ?? [] : []);

  function describe(el: Element) {
    const parts: string[] = [];
    for (let e: Element | null = el; e && parts.length < 3 && e !== document.body; e = e.parentElement) {
      const tid = e.getAttribute('data-testid');
      const cls = typeof e.className === 'string' ? e.className : e.getAttribute('class') || '';
      parts.unshift(
        e.tagName.toLowerCase() + (tid ? `[data-testid=${tid}]` : '') + (cls ? '.' + cls.trim().split(/\s+/).slice(0, 4).join('.') : ''),
      );
      if (tid) break;
    }
    return parts.join(' > ');
  }

  const TEXT_PROPS = /^(color|text-shadow)(::|$)/;
  const out: Omit<Finding, 'page' | 'viewport' | 'theme'>[] = [];
  const seen = new Set<string>();
  const ownText = (el: Element) =>
    [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && (n.textContent || '').trim()) ||
    ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName);

  function check(el: Element, prop: string, value: string, text: string) {
    for (const c of colorsIn(value)) {
      const p = parse(c);
      if (!p) continue;
      const { h, s } = hsl(p.hex);
      if (s <= 20) continue;
      const brand = h >= 330 || h <= 20 || (h >= 30 && h <= 50);
      const kind = h >= 75 && h <= 185 ? 'green' : !brand && !TEXT_PROPS.test(prop) ? 'nonbrand' : null;
      if (!kind) continue;
      const element = describe(el);
      const key = `${element}|${prop}|${p.hex}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const excluded = Object.entries(exclude).find(([sel]) => el.matches(sel))?.[1];
      out.push({ element, prop, value: c, hex: p.hex, hue: h, sat: s, kind, text: text.slice(0, 40), ...(excluded ? { excluded } : {}) });
    }
  }

  function checkStyle(el: Element, cs: CSSStyleDeclaration, suffix: string, hasText: boolean) {
    const text = (el.textContent || '').trim().replace(/\s+/g, ' ');
    if (hasText) check(el, 'color' + suffix, cs.color, text);
    check(el, 'background-color' + suffix, cs.backgroundColor, text);
    check(el, 'background-image' + suffix, cs.backgroundImage, text);
    for (const side of ['top', 'right', 'bottom', 'left']) {
      if (parseFloat(cs.getPropertyValue(`border-${side}-width`)) > 0 && !['none', 'hidden'].includes(cs.getPropertyValue(`border-${side}-style`)))
        check(el, `border-${side}-color` + suffix, cs.getPropertyValue(`border-${side}-color`), text);
    }
    if (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) check(el, 'outline-color' + suffix, cs.outlineColor, text);
    check(el, 'box-shadow' + suffix, cs.boxShadow, text);
    check(el, 'text-shadow' + suffix, cs.textShadow, text);
    if (el instanceof SVGElement) {
      if (!cs.fill.startsWith('url(')) check(el, 'fill' + suffix, cs.fill, text);
      if (parseFloat(cs.strokeWidth) > 0 && !cs.stroke.startsWith('url(')) check(el, 'stroke' + suffix, cs.stroke, text);
      if (el.tagName.toLowerCase() === 'stop') check(el, 'stop-color', cs.getPropertyValue('stop-color'), text);
    }
  }

  for (const el of document.querySelectorAll('body *')) {
    if (['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'HEAD'].includes(el.tagName)) continue;
    const isStop = el.tagName.toLowerCase() === 'stop';
    if (!isStop) {
      if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
    }
    checkStyle(el, getComputedStyle(el), '', ownText(el));
    for (const pseudo of ['::before', '::after']) {
      const ps = getComputedStyle(el, pseudo);
      if (ps.content === 'none' || ps.content === 'normal' || ps.display === 'none') continue;
      checkStyle(el, ps, pseudo, ps.content !== '""');
    }
  }
  return out;
}

async function settle(page: Page) {
  if (new URL(page.url()).pathname.startsWith('/sign-in'))
    await page.waitForSelector('input[name="identifier"]', { timeout: 20_000 }).catch(() => {});
  await page.waitForFunction(() => !document.body.innerText.includes('Syncing your data'), null, { timeout: 20_000 }).catch(() => {});
  await page.addStyleTag({ content: STILL }).catch(() => {});
  await page.waitForTimeout(3000);
}

test('chess-empire green scan', async () => {
  fs.mkdirSync(path.join(OUT, 'shots'), { recursive: true });
  const browser: Browser = await chromium.launch({
    args: ['--no-sandbox', '--force-color-profile=srgb', `--host-resolver-rules=MAP chess-empire.chesster.io:80 127.0.0.1:${PORT}`],
  });
  const only = process.env.CE_SCAN_ROUTES?.split(',');
  const routes = ROUTES.filter((r) => !only || only.includes(r.name) || only.includes(r.path));
  const secret = clerkSecretKey();
  const authState = path.join(OUT, '.auth.json');
  if (secret && routes.some((r) => r.signedIn)) {
    const ctx = await browser.newContext({ baseURL: BASE });
    await installClerkShim(ctx, BASE);
    const page = await ctx.newPage();
    await signInAsBot(page, secret);
    await ctx.storageState({ path: authState });
    await ctx.close();
  }

  const findings: Finding[] = [];
  const pages: { page: string; viewport: string; theme: string; url: string; green: number; nonbrand: number }[] = [];
  for (const [viewport, size] of Object.entries(VIEWPORTS)) {
    for (const theme of THEMES) {
      for (const signedIn of [false, true]) {
        const group = routes.filter((r) => !!r.signedIn === signedIn);
        if (!group.length || (signedIn && !secret)) continue;
        const ctx = await browser.newContext({
          baseURL: BASE,
          viewport: size,
          deviceScaleFactor: 1,
          reducedMotion: 'reduce',
          ...(signedIn ? { storageState: authState } : {}),
        });
        await ctx.addInitScript((t) => localStorage.setItem('theme', JSON.stringify(t)), theme);
        await installClerkShim(ctx, BASE);
        const page = await ctx.newPage();
        for (const route of group) {
          await page.goto(route.path, { waitUntil: 'load', timeout: 60_000 }).catch((e) => console.log('goto', route.path, String(e).split('\n')[0]));
          await settle(page);
          if (route.harness) {
            const html = (await harnessMarkup())[route.harness];
            await page.evaluate((markup) => {
              const main = document.querySelector('main');
              if (!main) throw new Error('no <main> to swap the harness into');
              main.outerHTML = markup;
            }, html);
            await page.addStyleTag({ content: STILL });
            await page.waitForTimeout(500);
          }
          const file = `${route.name}-${viewport}-${theme}.png`;
          await page.screenshot({ path: path.join(OUT, 'shots', file), fullPage: true });
          const found = (await page.evaluate(scanPage, EXCLUDE)).map((f) => ({ page: route.name, viewport, theme, ...f }));
          findings.push(...found);
          const green = found.filter((f) => !f.excluded && f.kind === 'green').length;
          const nonbrand = found.filter((f) => !f.excluded && f.kind === 'nonbrand').length;
          pages.push({ page: route.name, viewport, theme, url: new URL(page.url()).pathname, green, nonbrand });
          console.log(
            `${file} ${new URL(page.url()).pathname} green=${green} nonbrand=${nonbrand} excluded=${found.filter((f) => f.excluded).length}`,
          );
        }
        await ctx.close();
      }
    }
  }
  await browser.close();

  const inScope = findings.filter((f) => !f.excluded);
  const total = inScope.filter((f) => f.kind === 'green').length;
  const nonbrand = inScope.length - total;
  const excluded = findings.length - inScope.length;
  const report = { port: PORT, signedIn: !!secret, total, nonbrand, excluded, pages, findings };
  fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
  console.log(`GREEN TOTAL: ${total} NONBRAND TOTAL: ${nonbrand} (excluded out-of-scope: ${excluded})`);
});
