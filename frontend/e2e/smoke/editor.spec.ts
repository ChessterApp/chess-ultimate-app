import { test, expect, openPage, expectStyled, anyLocale } from './helpers';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR';
const AFTER_E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR';

/** Values of the page's text inputs — the editor mirrors the position into its FEN field. */
const textValues = (page: import('@playwright/test').Page) =>
  page.locator('input[type="text"]').evaluateAll((els) => els.map((el) => (el as HTMLInputElement).value));

test('editor board renders and a dragged e2-e4 changes the position', async ({ page }) => {
  await openPage(page, '/editor');
  await expect(page.getByRole('heading', { level: 1, name: anyLocale((m) => m.editor.boardEditor) })).toBeVisible();
  const board = page.locator('cg-board');
  await expect(board).toBeVisible();
  await expect(board.locator('piece:not(.ghost)')).toHaveCount(32);
  await expectStyled(page);
  await expect.poll(() => textValues(page)).toContainEqual(expect.stringContaining(START));

  // White at the bottom: file e is column 5, rank 2 is row 7 and rank 4 is row 5.
  const box = (await board.boundingBox())!;
  const sq = box.width / 8;
  const at = (col: number, row: number) => [box.x + (col - 0.5) * sq, box.y + (row - 0.5) * sq] as const;
  await page.mouse.move(...at(5, 7));
  await page.mouse.down();
  await page.mouse.move(...at(5, 6), { steps: 5 });
  await page.mouse.move(...at(5, 5), { steps: 5 });
  await page.mouse.up();

  await expect.poll(() => textValues(page)).toContainEqual(expect.stringContaining(AFTER_E4));
});
