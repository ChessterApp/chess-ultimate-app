import { test as smokeTest } from '../helpers';
import { NO_KEY_REASON, clerkSecretKey } from './bot';

/** Smoke `test` for logged-in specs: skips the whole spec when the bot can't sign in. */
export const test = smokeTest.extend<{ requireBot: void }>({
  requireBot: [
    async ({}, use, testInfo) => {
      testInfo.skip(!clerkSecretKey(), NO_KEY_REASON);
      await use();
    },
    { auto: true },
  ],
});

export { expect, openPage, expectStyled, anyLocale } from '../helpers';
export { E2E_BOT_ID, E2E_BOT_EMAIL } from './bot';
