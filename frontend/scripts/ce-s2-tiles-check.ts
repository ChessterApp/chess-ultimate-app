/**
 * Chess Empire S2 quick-action tiles: at 360 / 390 / 1280 px and in ru / kz / en, each tile's
 * label box must not intersect the painted region of its outline chess piece (the union of the
 * piece's shape boxes, clipped to the tile), and the label must not be cut off.
 *
 *   CE_TILES_PORT=3101 npx playwright test -c scripts/ce-s2-tiles-check.config.ts
 *
 * Signs e2e-bot in (as scripts/ce-green-scan.ts does; CLERK_SECRET_KEY or frontend/.env.local) and
 * loads /dashboard with chess-empire.chesster.io:80 mapped to the local port, so middleware sees
 * the real host. Screenshots go to CE_TILES_OUT.
 */
import fs from 'fs';
import path from 'path';
import { test, expect, chromium } from '@playwright/test';
import { installClerkShim } from '../e2e/smoke/helpers';
import { clerkSecretKey } from '../e2e/smoke/auth/bot';
import { signInAsBot } from '../e2e/smoke/auth/sign-in';

const BASE = 'http://chess-empire.chesster.io';
const PORT = process.env.CE_TILES_PORT || '3101';
const OUT = process.env.CE_TILES_OUT || '/tmp/ce-s2-tiles';
const WIDTHS = [360, 390, 1280];
const LOCALES = ['ru', 'kz', 'en'];

interface Box { x: number; y: number; w: number; h: number }
interface TileReport { piece: string; label: string; labelBox: Box; paint: Box[]; overlap: boolean; clipped: boolean }

/** Runs in the page. */
function measureTiles(): TileReport[] {
  const box = (r: DOMRect): Box => ({ x: r.x, y: r.y, w: r.width, h: r.height });
  const clip = (a: Box, b: Box): Box | null => {
    const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
    const r = Math.min(a.x + a.w, b.x + b.w), btm = Math.min(a.y + a.h, b.y + b.h);
    return r > x && btm > y ? { x, y, w: r - x, h: btm - y } : null;
  };
  return [...document.querySelectorAll<HTMLElement>('[data-ce-tile]')].map((tile) => {
    const tileBox = box(tile.getBoundingClientRect());
    const label = tile.querySelector<HTMLElement>('[data-ce-tile-label]')!;
    const labelBox = box(label.getBoundingClientRect());
    const svg = tile.querySelector<SVGSVGElement>('[data-ce-piece]')!;
    // Every drawn shape's screen box, grown by the 1.75px stroke, clipped to the tile.
    const paint = [...svg.querySelectorAll<SVGGraphicsElement>('path, circle, rect')]
      .map((el) => { const r = box(el.getBoundingClientRect()); return { x: r.x - 1, y: r.y - 1, w: r.w + 2, h: r.h + 2 }; })
      .map((b) => clip(b, tileBox))
      .filter((b): b is Box => b !== null);
    return {
      piece: svg.getAttribute('data-ce-piece')!,
      label: label.textContent ?? '',
      labelBox,
      paint,
      overlap: paint.some((p) => clip(p, labelBox) !== null),
      clipped: label.scrollWidth > label.clientWidth + 0.5 || clip(labelBox, tileBox)?.w !== labelBox.w,
    };
  });
}

test('S2 quick-action labels never touch the chess pieces', async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({
    args: ['--no-sandbox', '--force-color-profile=srgb', `--host-resolver-rules=MAP chess-empire.chesster.io:80 127.0.0.1:${PORT}`],
  });
  const authState = path.join(OUT, '.auth.json');
  {
    const secret = clerkSecretKey();
    expect(secret, 'CLERK_SECRET_KEY (signs e2e-bot in)').toBeTruthy();
    const ctx = await browser.newContext({ baseURL: BASE });
    await installClerkShim(ctx, BASE);
    await signInAsBot(await ctx.newPage(), secret!);
    await ctx.storageState({ path: authState });
    await ctx.unrouteAll({ behavior: 'ignoreErrors' });
    await ctx.close();
  }
  const results: Record<string, TileReport[]> = {};
  for (const locale of LOCALES) {
    for (const width of WIDTHS) {
      const ctx = await browser.newContext({
        baseURL: BASE,
        viewport: { width, height: 900 },
        deviceScaleFactor: 1,
        reducedMotion: 'reduce',
        storageState: authState,
      });
      await ctx.addCookies([{ name: 'NEXT_LOCALE', value: locale, url: BASE }]);
      await installClerkShim(ctx, BASE);
      const page = await ctx.newPage();
      await page.goto('/dashboard', { waitUntil: 'load', timeout: 120_000 });
      await page.waitForSelector('[data-ce-tile]', { timeout: 120_000 });
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(1500);
      const tiles = await page.evaluate(measureTiles);
      const key = `${locale}-${width}`;
      results[key] = tiles;
      const grid = await page.evaluate(() => {
        const r = document.querySelector('[data-ce-tile]')!.parentElement!.getBoundingClientRect();
        return { x: r.x, y: r.y + window.scrollY, width: r.width, height: r.height };
      });
      await page.screenshot({ path: path.join(OUT, `tiles-${key}.png`), fullPage: true, clip: { ...grid, x: Math.max(0, grid.x - 8), width: grid.width + 16 } });
      console.log(key, tiles.map((t) => `${t.piece}:"${t.label}" ${t.overlap ? 'OVERLAP' : 'ok'}${t.clipped ? ' CLIPPED' : ''}`).join(' | '));
      await ctx.unrouteAll({ behavior: 'ignoreErrors' });
      await ctx.close();
    }
  }
  await browser.close();
  fs.writeFileSync(path.join(OUT, 'tiles.json'), JSON.stringify(results, null, 2));

  const bad = Object.entries(results).flatMap(([key, tiles]) =>
    tiles.filter((t) => t.overlap || t.clipped).map((t) => `${key} ${t.piece} "${t.label}"${t.overlap ? ' overlaps its piece' : ''}${t.clipped ? ' is clipped' : ''}`),
  );
  expect(Object.values(results).every((tiles) => tiles.length === 4), 'four tiles on every run').toBe(true);
  expect(bad).toEqual([]);
});
