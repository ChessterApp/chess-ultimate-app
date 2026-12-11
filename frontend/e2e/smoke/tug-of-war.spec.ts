import { test, expect, openPage, expectStyled, anyLocale } from './helpers';

test('tug of war renders the game shell', async ({ page }) => {
  await openPage(page, '/games/tug-of-war');
  await expect(page.getByRole('heading', { level: 1, name: anyLocale((m) => m.tugOfWar.title) })).toBeVisible();
  // The lobby's way out is the shared header's back (the match keeps its own).
  await expect(page.getByTestId('app-header-back')).toBeVisible();
  await expectStyled(page);
});
