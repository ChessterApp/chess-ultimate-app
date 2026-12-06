import { test, expect, openPage, expectStyled, inAnyLocale } from './fixtures';
import { findOnBoard, solveLine, type LinePuzzle } from './board';

test.use({ feature: 'tug-of-war' });

// Tug of War writes nothing server-side (only GET /api/puzzles/tug/pack + localStorage).
test('tug of war: you vs Chesster, solve one puzzle, rope moves', async ({ page, journey }) => {
  const pool: LinePuzzle[] = [];
  page.on('response', async (res) => {
    if (/\/api\/puzzles\/tug\/pack/.test(res.url()) && res.ok()) pool.push(...((await res.json()).puzzles ?? []));
  });
  const arena = page.getByTestId('tug-arena');
  const board = arena.locator('cg-board').first(); // the zebra's view-only board comes second
  const rope = page.getByTestId('tug-rope-knot');

  await journey.step('open /games/tug-of-war', async () => {
    await openPage(page, '/games/tug-of-war');
    await expectStyled(page);
    await expect(page.getByTestId('tug-back')).toBeVisible();
  });

  await journey.step('start You vs Chesster against Baby Zebra', async () => {
    await page.getByRole('radio', { name: inAnyLocale((m) => m.tugOfWar.mode.bot.title) }).click();
    await page.getByTestId('zebra-baby').click();
    await expect(arena).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('tug-side-prompt')).toBeVisible();
    await expect(board.locator('piece').first()).toBeAttached();
  });

  const ropeBefore = Number(await rope.getAttribute('data-rope'));
  journey.note('ropeBefore', ropeBefore);
  await journey.shot('match-started');

  await journey.step('solve the puzzle on my board', async () => {
    const { puzzle, fen, line } = await findOnBoard(board, pool, 0);
    journey.note('puzzle', { id: puzzle.id, line });
    await solveLine(page, board, fen, line);
  });

  await journey.step('rope moves towards me', async () => {
    await expect.poll(async () => Number(await rope.getAttribute('data-rope'))).toBeGreaterThan(ropeBefore);
    journey.note('ropeAfter', Number(await rope.getAttribute('data-rope')));
  });
  await journey.shot('rope-moved');
});
