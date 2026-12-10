import fs from 'fs';
import path from 'path';
import type { Page } from '@playwright/test';
import { test, expect, openPage, anyLocale } from '../smoke/auth/session';

// Analyze (/analyze → /position) and the coach paywall at phone, tablet and desktop widths
// (live audit 2026-12-10: board clipped at 390/768, chat squeezed to ~180px at 1440, coach
// paywall over a blank void covering the sidebar). Screenshots go to LAYOUT_SHOTS.
const SHOTS = process.env.LAYOUT_SHOTS || '/tmp/layout-shots';
const SIZES = [
  { tag: 'phone', width: 390, height: 844 },
  { tag: 'tablet', width: 768, height: 1024 },
  { tag: 'desktop', width: 1440, height: 900 },
];

fs.mkdirSync(SHOTS, { recursive: true });
const measurements: Record<string, unknown> = {};
test.afterAll(() => {
  fs.writeFileSync(path.join(SHOTS, 'measurements.json'), JSON.stringify(measurements, null, 2));
});

/** The part of `selector`'s box that is actually visible: clipped by the viewport and every overflow ancestor. */
async function visibleBox(page: Page, selector: string) {
  return page.locator(selector).first().evaluate((el) => {
    const r = el.getBoundingClientRect();
    let [left, top, right, bottom] = [r.left, r.top, r.right, r.bottom];
    right = Math.min(right, document.documentElement.clientWidth);
    left = Math.max(left, 0);
    for (let a = el.parentElement; a; a = a.parentElement) {
      const s = getComputedStyle(a);
      if (s.overflowX === 'visible' && s.overflowY === 'visible') continue;
      const c = a.getBoundingClientRect();
      if (s.overflowX !== 'visible') [left, right] = [Math.max(left, c.left), Math.min(right, c.right)];
      if (s.overflowY !== 'visible' && s.overflowY !== 'auto' && s.overflowY !== 'scroll') {
        [top, bottom] = [Math.max(top, c.top), Math.min(bottom, c.bottom)];
      }
    }
    return { width: r.width, height: r.height, visibleWidth: right - left, visibleHeight: bottom - top, left: r.left, right: r.right };
  });
}

const docOverflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

for (const size of SIZES) {
  test.describe(`${size.tag} ${size.width}px`, () => {
    test.use({ viewport: { width: size.width, height: size.height } });

    test('analyze: whole board visible, no horizontal overflow, readable 44px mode controls', async ({ page }) => {
      await openPage(page, '/analyze');
      await expect(page).toHaveURL(/\/position/);
      const board = page.locator('cg-board').first();
      await expect(board).toBeVisible();
      await page.waitForTimeout(1500); // the ResizeObserver fit settles after the panel lays out

      const box = await visibleBox(page, 'cg-board');
      const overflow = await docOverflow(page);
      const chips = await page.locator('[data-testid^="mode-chip-"]').evaluateAll((els) =>
        els.map((el) => {
          const r = el.getBoundingClientRect();
          const label = el.querySelector('.MuiChip-label') ?? el;
          return { width: r.width, height: r.height, fontSize: parseFloat(getComputedStyle(label).fontSize), text: label.textContent };
        }),
      );
      const chat = await page.locator('main textarea:not([aria-hidden])').first().evaluate((el) => {
        const field = el.closest('.MuiTextField-root') ?? el;
        return field.getBoundingClientRect().width;
      });
      const trigger = page.getByRole('button', { name: 'Open chat sessions' });
      const triggerBox = (await trigger.isVisible()) ? await trigger.boundingBox() : null;
      const panelBox = (await page.getByTestId('analysis-board-panel').boundingBox())!;

      measurements[`analyze-${size.tag}`] = { viewport: size, board: box, docOverflow: overflow, chips, chatInputWidth: chat, trigger: triggerBox };
      await page.screenshot({ path: path.join(SHOTS, `analyze-${size.tag}.png`) });

      // Whole 8×8: nothing of the board's box is cut by the viewport or an overflow container.
      expect(box.visibleWidth).toBeGreaterThanOrEqual(box.width - 1);
      expect(box.visibleHeight).toBeGreaterThanOrEqual(box.height - 1);
      expect(overflow).toBeLessThanOrEqual(0);
      expect(chips).toHaveLength(2);
      for (const chip of chips) {
        expect(chip.height).toBeGreaterThanOrEqual(44);
        expect(chip.fontSize).toBeGreaterThanOrEqual(13);
      }
      if (size.width >= 1440) expect(chat).toBeGreaterThanOrEqual(300);
      if (size.width >= 1440) {
        // With chats the list opens as a column: the board still fits and the chat keeps its width.
        await page.getByRole('button', { name: anyLocale((m) => m.analysis.newChat) }).first().click();
        await expect(page.getByTestId('chat-sidebar-column')).toBeVisible();
        await page.waitForTimeout(1000);
        const withChats = {
          board: await visibleBox(page, 'cg-board'),
          docOverflow: await docOverflow(page),
          chatInputWidth: await page.locator('main textarea:not([aria-hidden])').first().evaluate((el) =>
            (el.closest('.MuiTextField-root') ?? el).getBoundingClientRect().width),
        };
        measurements[`analyze-${size.tag}-with-chats`] = withChats;
        await page.screenshot({ path: path.join(SHOTS, `analyze-${size.tag}-with-chats.png`) });
        expect(withChats.board.visibleWidth).toBeGreaterThanOrEqual(withChats.board.width - 1);
        expect(withChats.docOverflow).toBeLessThanOrEqual(0);
        expect(withChats.chatInputWidth).toBeGreaterThanOrEqual(300);
      }
      if (triggerBox) {
        // The chat-list button sits in the flow above the board panel, not over it.
        expect(triggerBox.height).toBeGreaterThanOrEqual(44);
        expect(triggerBox.y + triggerBox.height).toBeLessThanOrEqual(panelBox.y + 1);
      }
    });

    test('coach paywall: over the dimmed coach, closes back onto it, sidebar uncovered', async ({ page }) => {
      await openPage(page, '/coach');
      const preview = page.getByTestId('coach-paywall-preview');
      const overlay = page.getByTestId('upgrade-prompt-overlay');
      await expect(preview).toBeVisible();
      await expect(overlay).toBeVisible();
      await page.screenshot({ path: path.join(SHOTS, `coach-paywall-${size.tag}.png`) });

      const overlayBox = (await overlay.boundingBox())!;
      const result: Record<string, unknown> = { viewport: size, overlay: overlayBox, docOverflow: await docOverflow(page) };
      if (size.width >= 768) {
        // The app sidebar is left of the overlay and still takes clicks.
        const sidebarRight = await page.locator('main').evaluate((m) => m.getBoundingClientRect().left);
        const hit = await page.evaluate(() => {
          const el = document.elementFromPoint(30, window.innerHeight / 2);
          return { inOverlay: !!el?.closest('[data-testid="upgrade-prompt-overlay"]'), inMain: !!el?.closest('main') };
        });
        result.sidebarRight = sidebarRight;
        result.sidebarHit = hit;
        expect(overlayBox.x).toBeGreaterThanOrEqual(sidebarRight - 1);
        expect(hit.inOverlay).toBe(false);
        expect(hit.inMain).toBe(false);
      }

      await page.getByRole('button', { name: anyLocale((m) => m.upgradePrompt.maybeLater) }).click();
      await expect(overlay).toHaveCount(0);
      await expect(preview).toBeVisible();
      await expect(page).toHaveURL(/\/coach/);
      await page.screenshot({ path: path.join(SHOTS, `coach-dismissed-${size.tag}.png`) });
      measurements[`coach-${size.tag}`] = result;
    });
  });
}
