import { test, expect, openPage, expectStyled } from './helpers';

// Chess Empire has no public landing: signed-out visitors land on the tenant-branded sign-in.
test('chess empire home shows Chess Empire branding', async ({ page }) => {
  await openPage(page, '/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Chess Empire');
  await expect(page.locator('#identifier-field')).toBeVisible();
  await expectStyled(page);
});
