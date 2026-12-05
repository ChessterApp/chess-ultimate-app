import { test, expect, openPage, expectStyled } from './helpers';

test('sign-in renders the Clerk form', async ({ page }) => {
  await openPage(page, '/sign-in');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  // Clerk's own stable id for the email/identifier input.
  await expect(page.locator('#identifier-field')).toBeVisible();
  await expectStyled(page);
});
