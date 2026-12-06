import { test, expect, openPage, expectStyled, anyLocale } from './session';

// Read-only: the page writes to localStorage only when a control is clicked.
test('settings renders for the signed-in bot', async ({ page }) => {
  await openPage(page, '/settings');
  await expect(page.getByRole('heading', { level: 1, name: anyLocale((m) => m.settingsPage.title) })).toBeVisible();
  await expectStyled(page);
});
