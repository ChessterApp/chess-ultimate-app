import { test, expect, openPage, expectStyled, anyLocale } from './helpers';

// Signed out, /learn shows a sign-in card instead of the course list (LearnClient).
test('learn renders its signed-out sign-in card', async ({ page }) => {
  await openPage(page, '/learn');
  await expect(page.getByRole('heading', { level: 1, name: anyLocale((m) => m.learn.startJourney) })).toBeVisible();
  await expect(page.getByRole('button', { name: anyLocale((m) => m.learn.signInToLearn) })).toBeVisible();
  await expectStyled(page);
});
