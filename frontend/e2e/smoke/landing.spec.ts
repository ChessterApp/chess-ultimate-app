import { test, expect, openPage, expectStyled, anyLocale } from './helpers';

test('landing renders with its primary CTA', async ({ page }) => {
  await openPage(page, '/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByRole('button', { name: anyLocale((m) => m.common.getStarted) })).toBeVisible();
  await expectStyled(page);
});
