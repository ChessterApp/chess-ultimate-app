import { test, expect, openPage, expectStyled, E2E_BOT_EMAIL } from './session';

// The profile page redirects to /sign-in when Clerk reports no user, so staying on
// /profile with the bot's name and email proves the session survived a full page load.
test('profile shows the signed-in bot', async ({ page }) => {
  await openPage(page, '/profile');
  await expect(page.getByRole('heading', { level: 1, name: 'E2E' })).toBeVisible();
  await expect(page.getByText(E2E_BOT_EMAIL)).toBeVisible();
  await expect(page).toHaveURL(/\/profile$/);
  await expectStyled(page);
});
