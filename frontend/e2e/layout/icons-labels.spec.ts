import fs from 'fs';
import path from 'path';
import { test, expect, openPage } from '../smoke/auth/session';

// One icon family / no emoji icons / one label per intent (appllama audit items 15, 17), in the
// Russian UI at phone and desktop widths. Screenshots + the chrome emoji found go to LAYOUT_SHOTS.
const SHOTS = process.env.LAYOUT_SHOTS || '/tmp/apl-b2-shots';
const BASE_URL = process.env.SMOKE_BASE_URL || 'http://localhost:3000';
const ROUTES = ['/', '/dashboard', '/learn', '/play', '/profile', '/settings', '/leaderboard', '/shop', '/no-such-page'];
const SIZES = [
  { tag: '390', width: 390, height: 844 },
  { tag: '1440', width: 1440, height: 900 },
];

fs.mkdirSync(SHOTS, { recursive: true });

for (const size of SIZES) {
  test.describe(`ru ${size.width}px`, () => {
    test.use({ viewport: { width: size.width, height: size.height } });

    for (const route of ROUTES) {
      test(`${route} chrome has no emoji icons`, async ({ page, context }) => {
        await context.addCookies([{ name: 'NEXT_LOCALE', value: 'ru', url: BASE_URL }]);
        await page.addInitScript(() => localStorage.setItem('chesster:initial_sync_done', 'true'));
        await openPage(page, route);
        await page.waitForLoadState('networkidle').catch(() => {});
        await page
          .waitForFunction(() => !document.querySelector('main .animate-pulse, main [aria-busy="true"]'), null, { timeout: 15_000 })
          .catch(() => {});
        await page.waitForTimeout(800);

        const m = await page.evaluate(() => {
          // Emoji presentation only; chess pieces as text glyphs are notation. Bot-world rosters
          // are game art (data/bots.ts), not chrome.
          const emoji = /(?:(?![©®™♔-♟])\p{Extended_Pictographic}|[♔-♟]️)/u;
          const chrome = 'header, nav, button, a, [role="tab"], h1, h2, h3';
          const found = [...document.querySelectorAll<HTMLElement>(chrome)]
            .filter((el) => !el.closest('[data-testid^="roster-section-"]'))
            .map((el) => el.innerText.trim())
            .filter((text) => emoji.test(text));
          return {
            url: location.pathname,
            lang: document.documentElement.lang,
            emojiInChrome: [...new Set(found)].slice(0, 20),
          };
        });
        const name = `${route === '/' ? 'root' : route.slice(1)}-${size.tag}-ru`;
        fs.writeFileSync(path.join(SHOTS, `${name}.json`), JSON.stringify(m, null, 2));
        await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });

        expect(m.lang).toBe('ru');
        expect(m.emojiInChrome).toEqual([]);
      });
    }
  });
}
