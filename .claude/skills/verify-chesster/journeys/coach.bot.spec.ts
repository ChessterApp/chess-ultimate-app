import { test, expect, openPage, expectStyled, inAnyLocale } from './fixtures';

test.use({ feature: 'coach' });

// Never sends: a message costs money (LLM) and writes a session. The engine-note prewarm POST
// fired on load is aborted by the write guard (blockedWrites).
test('coach: chat UI ready, send enables after typing', async ({ page, journey }) => {
  const input = page.getByRole('textbox', { name: inAnyLocale((m) => m.coach.inputPlaceholder) });
  const send = page.getByTestId('composer-send');

  await journey.step('open /coach signed in', async () => {
    await openPage(page, '/coach');
    await expectStyled(page);
    // No active subscription → UpgradePrompt replaces the chat (a precondition, not a bug).
    const composer = page.getByTestId('coach-composer');
    const upgrade = page.getByRole('heading', { name: inAnyLocale((m) => m.upgradePrompt.title) });
    await expect(composer.or(upgrade).first()).toBeVisible();
    if (await upgrade.isVisible())
      journey.blocked('e2e-bot has no active subscription — /coach renders UpgradePrompt instead of the chat');
    await expect(composer).toBeVisible();
    await expect(input).toBeEnabled();
  });
  await journey.shot('coach-ready');

  await journey.step('type a question: send button enabled', async () => {
    await input.fill('What is the best reply to 1.e4?');
    await expect(send).toBeEnabled();
  });
  await journey.shot('send-enabled');

  await journey.step('clear the input without sending', async () => {
    await input.fill('');
    await expect(input).toHaveValue('');
  });
});
