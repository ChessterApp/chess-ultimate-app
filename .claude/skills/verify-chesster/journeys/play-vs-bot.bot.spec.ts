import { test, expect, openPage, expectStyled, inAnyLocale } from './fixtures';
import { readBoard, placement, samePlacement, clickMove, expectPosition, applyUci } from './board';

test.use({ feature: 'play-vs-bot' });

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

// Bot games are local + PostHog only — nothing is saved on start, per move or on leave.
test('play vs bot: start a game, move e2-e4, bot replies', async ({ page, journey }) => {
  // Maia's server fallback is a stateless move request, not a save.
  journey.allowWrite(/\/api\/maia\/move/);
  const board = page.getByTestId('game-screen').locator('cg-board');

  const botName = await journey.step('open /play and pick the first bot', async () => {
    await openPage(page, '/play');
    await expectStyled(page);
    const card = page.locator('section[aria-labelledby="play-bots-heading"] [role="button"]').first();
    const name = (await card.locator('img').first().getAttribute('alt')) ?? (await card.innerText()).split('\n').pop();
    await card.click();
    return name;
  });
  journey.note('bot', botName);

  await journey.step('start the game as white', async () => {
    await page.getByRole('button', { name: inAnyLocale((m) => m.bots.play.playAgainst) }).click();
    await expect(board).toBeVisible();
    await expectPosition(board, START);
  });
  await journey.shot('game-started');

  const afterE4 = applyUci(START, ['e2e4']);
  await journey.step('move e2-e4', async () => {
    await clickMove(page, board, 'e2e4');
    await expectPosition(board, afterE4);
  });

  await journey.step('the bot replies (position changes a second time)', async () => {
    await expect
      .poll(async () => !samePlacement(await readBoard(board), placement(afterE4)), { timeout: 60_000 })
      .toBe(true);
    const now = await readBoard(board);
    const was = placement(afterE4);
    journey.note('squaresChangedByBot', [...new Set([...Object.keys(was), ...Object.keys(now)])].filter((sq) => was[sq] !== now[sq]));
  });
  await journey.shot('bot-replied');

  await journey.step('abandon the game by navigating away', async () => {
    page.on('dialog', (d) => d.accept()); // leave-game guard's beforeunload prompt
    await page.goto('/games');
    await expect(page).toHaveURL(/\/games/);
  });
});
