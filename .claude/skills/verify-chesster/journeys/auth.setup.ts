import fs from 'fs';
import path from 'path';
import { test as base } from '@playwright/test';
import { installClerkShim } from '../../../../frontend/e2e/smoke/helpers';
import { AUTH_STATE, NO_KEY_REASON, clerkSecretKey } from '../../../../frontend/e2e/smoke/auth/bot';
import { signInAsBot } from '../../../../frontend/e2e/smoke/auth/sign-in';

// Same e2e-bot sign-in as the smoke suite, but /sign-in's own console errors (prod has an
// intermittent React #418 there) are logged, not fatal: they say nothing about the feature
// being verified. The smoke suite keeps failing on them.
base('sign in as e2e-bot', async ({ page, baseURL }) => {
  const secretKey = clerkSecretKey();
  if (!secretKey) throw new Error(NO_KEY_REASON);
  if (baseURL) await installClerkShim(page.context(), baseURL);
  page.on('pageerror', (err) => console.log(`[sign-in noise] pageerror: ${err.message.slice(0, 200)}`));
  fs.mkdirSync(path.dirname(AUTH_STATE), { recursive: true });
  await signInAsBot(page, secretKey);
  await page.context().unrouteAll({ behavior: 'ignoreErrors' });
  await page.context().storageState({ path: AUTH_STATE });
});
