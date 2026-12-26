import type { Locator, Page } from '@playwright/test';
import { test, expect, openPage, expectStyled, inAnyLocale, type Journey } from './fixtures';
import { findOnBoard, readBoard, samePlacement, solveLine, type LinePuzzle } from './board';

test.use({ feature: 'puzzle-rush-resume' });

// Guest only: a finished guest run writes localStorage, nothing reaches the server.
// See features/puzzle-rush-resume.md.

const clock = (text: string | null) => {
  const [m, s] = (text ?? '').trim().split(':').map(Number);
  return m * 60 + s;
};

test('puzzle rush: leave mid-run (app nav, then reload), resume the same run, finish', async ({ page, journey }) => {
  test.setTimeout(180_000);
  const pool: LinePuzzle[] = [];
  page.on('response', async (res) => {
    if (/\/api\/puzzlerush\/pack/.test(res.url()) && res.ok()) pool.push(...((await res.json()).puzzles ?? []));
  });
  const board = page.getByTestId('rush-board').locator('cg-board');
  const score = page.getByTestId('rush-score');
  const timer = page.getByTestId('rush-timer');
  const card = page.getByTestId('rush-paused');

  await journey.step('open /games/puzzlerush as a guest and start a 3-minute rush', async () => {
    await openPage(page, '/games/puzzlerush');
    await expectStyled(page);
    await page.getByRole('dialog').getByRole('button', { name: inAnyLocale((m) => m.puzzleRush.rules.close) }).click();
    await startRush(page, score, board);
  });

  await leaveAndResume(page, journey, board, score, timer, card, pool, 'nav', async () => {
    // Another section of the app, client-side (the page unmounts, nothing reloads).
    await page.locator('nav a[href="/learn"]:visible').first().click();
    await page.waitForURL(/\/learn/);
    await page.waitForTimeout(6_000);
    await page.goBack();
    await page.waitForURL(/\/games\/puzzlerush/);
  });

  await journey.step('finish the resumed run: normal results', async () => {
    await quit(page);
  });

  await journey.step('play again and solve two more', async () => {
    await page.getByTestId('rush-results').getByRole('button', { name: inAnyLocale((m) => m.puzzleRush.results.playAgain) }).click();
    await expect(score).toHaveText('0', { timeout: 30_000 });
    await expect(board.locator('square.last-move').first()).toBeAttached({ timeout: 15_000 });
  });

  await leaveAndResume(page, journey, board, score, timer, card, pool, 'reload', async () => {
    await page.reload();
    await page.waitForTimeout(6_000);
  });

  await journey.step('finish the run resumed after reload', async () => {
    await quit(page);
    await expect(card).toHaveCount(0);
  });
});

async function startRush(page: Page, score: Locator, board: Locator) {
  await page.locator('[data-mode="3min"]').click();
  await page.getByRole('button', { name: inAnyLocale((m) => m.puzzleRush.start) }).click();
  await expect(score).toHaveText('0', { timeout: 30_000 });
  await expect(board.locator('square.last-move').first()).toBeAttached({ timeout: 15_000 });
}

/** Solve the puzzle on the board once it's a new one (its setup move played). */
async function solveCurrent(page: Page, board: Locator, pool: LinePuzzle[], notId: string | null) {
  let found: Awaited<ReturnType<typeof findOnBoard>> | null = null;
  await expect.poll(async () => {
    try {
      found = await findOnBoard(board, pool, 1);
      return found.puzzle.id !== notId;
    } catch {
      return false;
    }
  }, { timeout: 15_000 }).toBe(true);
  await solveLine(page, board, found!.fen, found!.line);
  return found!.puzzle.id;
}

async function leaveAndResume(
  page: Page, journey: Journey, board: Locator, score: Locator, timer: Locator, card: Locator,
  pool: LinePuzzle[], how: 'nav' | 'reload', leave: () => Promise<void>,
) {
  let before = { score: '', hearts: 0, time: 0, position: {} as Record<string, string> };

  await journey.step(`[${how}] solve two puzzles`, async () => {
    const start = Number(await score.textContent());
    const first = await solveCurrent(page, board, pool, null);
    await expect(score).toHaveText(String(start + 1));
    await solveCurrent(page, board, pool, first);
    await expect(score).toHaveText(String(start + 2));
    // Wait for the next puzzle's setup so the stored position is a playable one.
    await expect.poll(async () => {
      try { return (await findOnBoard(board, pool, 1)).puzzle.id; } catch { return null; }
    }, { timeout: 15_000 }).not.toBeNull();
    before = {
      score: (await score.textContent()) ?? '',
      hearts: await page.getByTestId('heart').count(),
      time: clock(await timer.textContent()),
      position: await readBoard(board),
    };
    journey.note(`${how}.before`, { score: before.score, hearts: before.hearts, time: before.time });
  });

  await journey.step(`[${how}] leave, wait, come back`, async () => leave());

  await journey.step(`[${how}] "Run paused" card shows the run`, async () => {
    await expect(card).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('rush-paused-solved')).toHaveText(before.score);
    await expect(page.getByTestId('rush-paused-hearts')).toHaveText(`${before.hearts} / 3`);
    const shown = clock(await page.getByTestId('rush-paused-time').textContent());
    journey.note(`${how}.card`, { time: shown });
    // The clock stopped while away (6 s+): at most the moment between reading and leaving.
    expect(Math.abs(shown - before.time)).toBeLessThanOrEqual(2);
  });
  await journey.shot(`paused-${how}`);

  await journey.step(`[${how}] resume: same score, hearts, position and time left`, async () => {
    await card.getByRole('button', { name: inAnyLocale((m) => m.puzzleRush.paused.resume) }).click();
    await expect(card).toHaveCount(0);
    await expect(score).toHaveText(before.score);
    await expect(page.getByTestId('heart')).toHaveCount(before.hearts);
    await expect.poll(async () => samePlacement(await readBoard(board), before.position), { timeout: 15_000 }).toBe(true);
    await page.waitForTimeout(4_000); // through the 3-2-1
    const after = clock(await timer.textContent());
    journey.note(`${how}.after`, { time: after });
    expect(after).toBeLessThanOrEqual(before.time);
    expect(before.time - after).toBeLessThanOrEqual(3);
  });
  if (how === 'nav') await journey.shot('resumed-nav'); // 3 shots max per run
}

async function quit(page: Page) {
  await page.getByRole('button', { name: inAnyLocale((m) => m.puzzleRush.run.quit) }).click();
  await expect(page.getByTestId('rush-results')).toBeVisible({ timeout: 10_000 });
}
