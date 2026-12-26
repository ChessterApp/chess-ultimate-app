import { test, expect, openPage, expectStyled, inAnyLocale } from './fixtures';
import { findOnBoard, solveLine, type LinePuzzle } from './board';

test.use({ feature: 'puzzle-rush' });

// Guest run: nothing reaches the server (a finished guest run only writes localStorage), and
// the journey still stops before the run ends. See features/puzzle-rush.md.
test('puzzle rush: start a run, solve the first puzzle, tiles react', async ({ page, journey }) => {
  const pool: LinePuzzle[] = [];
  page.on('response', async (res) => {
    if (/\/api\/puzzlerush\/pack/.test(res.url()) && res.ok()) pool.push(...((await res.json()).puzzles ?? []));
  });
  const board = page.getByTestId('rush-board').locator('cg-board');
  const score = page.getByTestId('rush-score');
  const timer = page.getByTestId('rush-timer');

  await journey.step('open /puzzle as a guest', async () => {
    await openPage(page, '/puzzle');
    await expectStyled(page);
    // A fresh browser always gets the rules dialog on first visit.
    await page.getByRole('dialog').getByRole('button', { name: inAnyLocale((m) => m.puzzleRush.rules.close) }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('[data-mode="3min"]')).toBeVisible();
  });

  await journey.step('start a 3-minute rush', async () => {
    await page.locator('[data-mode="3min"]').click();
    await page.getByRole('button', { name: inAnyLocale((m) => m.puzzleRush.start) }).click();
    await expect(page.getByTestId('rush-turn')).toBeVisible({ timeout: 30_000 });
    await expect(score).toHaveText('0');
    // The countdown ends with the opponent's setup move.
    await expect(board.locator('square.last-move').first()).toBeAttached();
  });

  const before = { score: await score.textContent(), timer: await timer.textContent() };
  journey.note('before', before);
  await journey.shot('run-started');

  await journey.step('solve the first puzzle on the board', async () => {
    const { puzzle, fen, line } = await findOnBoard(board, pool, 1);
    journey.note('puzzle', { id: puzzle.id, line });
    await solveLine(page, board, fen, line);
  });

  await journey.step('score, results grid and timer react', async () => {
    await expect(score).toHaveText('1');
    await expect(page.getByTestId('rush-grid').locator('[data-result="solved"]')).toHaveCount(1);
    await expect(page.getByTestId('heart')).toHaveCount(3);
    await expect(timer).not.toHaveText(before.timer ?? '');
    journey.note('after', { score: await score.textContent(), timer: await timer.textContent() });
  });
  await journey.shot('puzzle-solved');
});
