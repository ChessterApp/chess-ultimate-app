import { test, expect, openPage, expectStyled, anyLocale } from './session';

test('games hub lists the games', async ({ page }) => {
  await openPage(page, '/games');
  await expect(page.getByRole('heading', { level: 1, name: anyLocale((m) => m.gamesHub.title) })).toBeVisible();
  for (const href of ['/games/puzzlerush', '/games/wheel', '/games/tug-of-war']) {
    await expect(page.locator(`a[href="${href}"]`)).toBeVisible();
  }
  await expectStyled(page);
});
