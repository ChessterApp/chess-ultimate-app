import fs from 'fs';
import path from 'path';
import { test, expect, openPage } from '../smoke/auth/session';

// One accent / no gradient bands / one radius rule (appllama audit items 13, 14, 16): every core
// route at phone, tablet and desktop widths in light and dark, no horizontal overflow at any.
// Screenshots + measurements go to LAYOUT_SHOTS.
const SHOTS = process.env.LAYOUT_SHOTS || '/tmp/layout-shots';
const ROUTES = ['/', '/dashboard', '/learn', '/play', '/puzzle', '/profile', '/settings', '/shop'];
const SIZES = [
  { tag: '390', width: 390, height: 844 },
  { tag: '768', width: 768, height: 1024 },
  { tag: '1440', width: 1440, height: 900 },
];
const MODES = ['light', 'dark'] as const;

fs.mkdirSync(SHOTS, { recursive: true });

for (const mode of MODES) {
  for (const size of SIZES) {
    test.describe(`${mode} ${size.width}px`, () => {
      test.use({ viewport: { width: size.width, height: size.height }, colorScheme: mode });

      for (const route of ROUTES) {
        test(`${route} has no horizontal overflow`, async ({ page }) => {
          // useDarkMode reads the explicit choice from localStorage (usehooks-ts JSON); a returning
          // user skips SyncBoundary's first-sync gate.
          await page.addInitScript((m) => {
            localStorage.setItem('theme', JSON.stringify(m));
            localStorage.setItem('chesster:initial_sync_done', 'true');
          }, mode);
          await openPage(page, route);
          await page.waitForLoadState('networkidle').catch(() => {});
          // Let data-driven screens leave their skeletons before the shot (best effort).
          await page
            .waitForFunction(() => !document.querySelector('main .animate-pulse, main [aria-busy="true"]'), null, { timeout: 15_000 })
            .catch(() => {});
          await page.waitForTimeout(800);

          const m = await page.evaluate(() => ({
            url: location.pathname,
            dark: document.documentElement.classList.contains('dark'),
            scrollWidth: document.documentElement.scrollWidth,
            clientWidth: document.documentElement.clientWidth,
          }));
          const name = `${route === '/' ? 'root' : route.slice(1)}-${size.tag}-${mode}`;
          // One file per shot: a failed test restarts the worker, so in-memory state would be lost.
          fs.writeFileSync(path.join(SHOTS, `${name}.json`), JSON.stringify(m));
          await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });

          expect(m.dark).toBe(mode === 'dark');
          expect(m.scrollWidth).toBeLessThanOrEqual(m.clientWidth);
        });
      }
    });
  }
}
