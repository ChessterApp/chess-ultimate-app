import { test, expect, openPage, expectStyled, anyLocale } from './session';

// Read-only: the page writes to localStorage only when a control is clicked.
test('settings renders for the signed-in bot', async ({ page }) => {
  await openPage(page, '/settings');
  await expect(page.getByRole('heading', { level: 1, name: anyLocale((m) => m.settingsPage.title) })).toBeVisible();
  // The language switch lives here, not in the app header.
  await expect(page.getByRole('radiogroup', { name: anyLocale((m) => m.settingsPage.language) })).toBeVisible();
  await expectStyled(page);
});
