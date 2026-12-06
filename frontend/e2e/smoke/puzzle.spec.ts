import { test, expect, openPage, expectStyled, anyLocale } from './helpers';

// /puzzle is Puzzle Rush; guests can play (scores stay on the device).
test('puzzle page renders Puzzle Rush for guests', async ({ page }) => {
  await openPage(page, '/puzzle');
  await expect(page.getByRole('radiogroup', { name: anyLocale((m) => m.puzzleRush.tabs.play) })).toBeVisible();
  await expect(page.locator('[data-mode="survival"]')).toBeVisible();
  await expectStyled(page);
});
