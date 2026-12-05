import { test, expect, openPage, expectStyled } from './helpers';

// /puzzle is public in middleware but the page itself asks signed-out visitors to sign in
// (components/loading/SignUpWarning) — the board only renders for signed-in users.
test('puzzle page renders its signed-out prompt', async ({ page }) => {
  await openPage(page, '/puzzle');
  await expect(page.getByText('Please sign in to view this page.')).toBeVisible();
  await expectStyled(page);
});
