import { test, expect, openPage, expectStyled, anyLocale } from './helpers';

test('tug of war renders the game shell', async ({ page }) => {
  await openPage(page, '/games/tug-of-war');
  await expect(page.getByRole('heading', { level: 1, name: anyLocale((m) => m.tugOfWar.title) })).toBeVisible();
  await expect(page.getByTestId('tug-back')).toBeVisible();
  await expectStyled(page);
});
