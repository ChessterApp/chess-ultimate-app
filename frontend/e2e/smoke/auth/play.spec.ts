import { test, expect, openPage, expectStyled } from './session';

// Opening the lobby only lists bots; a game starts (and saves) only after picking one.
test('play lobby lists the bots', async ({ page }) => {
  await openPage(page, '/play');
  const bots = page.locator('section[aria-labelledby="play-bots-heading"]');
  await expect(bots.getByRole('heading', { name: /./ }).first()).toBeVisible();
  await expect(bots.locator('[role="button"]').first()).toBeVisible();
  expect(await bots.locator('[role="button"]').count()).toBeGreaterThan(1);
  await expectStyled(page);
});
