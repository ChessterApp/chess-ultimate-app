import { test, expect, openPage, expectStyled, E2E_BOT_ID } from './session';

test('dashboard greets the signed-in bot', async ({ page }) => {
  await openPage(page, '/dashboard');
  // Greeting is "<time-of-day word>, <display name>!"; the bot's first name is E2E.
  await expect(page.getByRole('heading', { level: 1, name: /\bE2E!$/ })).toBeVisible();
  await page.waitForFunction((id) => window.Clerk?.user?.id === id, E2E_BOT_ID);
  await expectStyled(page);
});
