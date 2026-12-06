import { test, expect, openPage, expectStyled, anyLocale } from './session';

// Signed in, /learn shows the course path instead of the signed-out card (learn.spec.ts).
test('learn shows the course list to the signed-in bot', async ({ page }) => {
  await openPage(page, '/learn');
  await expect(page.getByRole('heading', { level: 1, name: anyLocale((m) => m.learn.title) })).toBeVisible();
  await expect(page.locator('a[href^="/learn/"]').first()).toBeVisible();
  await expect(page.getByRole('button', { name: anyLocale((m) => m.learn.signInToLearn) })).toHaveCount(0);
  await expectStyled(page);
});
