import fs from 'fs';
import path from 'path';
import { test } from '../helpers';
import { AUTH_STATE, NO_KEY_REASON, clerkSecretKey } from './bot';
import { signInAsBot } from './sign-in';

// Signs e2e-bot in once per run and saves the browser state for the `auth` project.
test('sign in as e2e-bot', async ({ page }) => {
  fs.mkdirSync(path.dirname(AUTH_STATE), { recursive: true });
  const secretKey = clerkSecretKey();
  if (!secretKey) {
    // The auth project still loads this file; the specs then skip themselves.
    fs.writeFileSync(AUTH_STATE, JSON.stringify({ cookies: [], origins: [] }));
    test.skip(true, NO_KEY_REASON);
    return;
  }
  await signInAsBot(page, secretKey);
  await page.context().storageState({ path: AUTH_STATE });
});
