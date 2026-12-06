import { test, expect, openPage, expectStyled } from './fixtures';

test.use({ feature: 'learn-course' });

// Opening a lesson POSTs {status: 'in_progress'} to /api/learn/<course>/<lesson>/progress;
// the fixture's write guard aborts it (listed under blockedWrites), so e2e-bot's progress
// is untouched. Nothing here completes a lesson.
test('learn: open the first course and its first lesson', async ({ page, journey }) => {
  const slug = await journey.step('open /learn and the first unlocked course', async () => {
    await openPage(page, '/learn');
    await expectStyled(page);
    const course = page.locator('a[href^="/learn/"]').first();
    const href = (await course.getAttribute('href'))!;
    await course.click();
    await expect(page).toHaveURL(new RegExp(`${href}$`));
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    return href.split('/')[2];
  });
  journey.note('course', slug);
  await journey.shot('course');

  await journey.step('open the first lesson', async () => {
    const lesson = page.locator(`a[href^="/learn/${slug}/"]`).first();
    const href = (await lesson.getAttribute('href'))!;
    journey.note('lesson', href);
    await lesson.click();
    await expect(page).toHaveURL(new RegExp(`${href}$`));
  });

  await journey.step('lesson content renders (title + text or board)', async () => {
    // The lesson title is the first h1 (lesson markdown may add its own).
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await expect(page.locator('div.prose, cg-board').first()).toBeVisible();
    journey.note('hasBoard', await page.locator('cg-board').count() > 0);
  });
  await journey.shot('lesson');
});
