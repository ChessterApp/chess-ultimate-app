import fs from 'fs';
import path from 'path';
import { test, expect, openPage } from '../helpers';
import { AUTH_STATE, E2E_BOT_ID, NO_KEY_REASON, clerkSecretKey } from './bot';

// Signs e2e-bot in once per run and saves the browser state for the `auth` project.
// Clerk sign-in token (Backend API) → `ticket` sign-in in the page → setActive.
test('sign in as e2e-bot', async ({ page }) => {
  fs.mkdirSync(path.dirname(AUTH_STATE), { recursive: true });
  const secretKey = clerkSecretKey();
  if (!secretKey) {
    // The auth project still loads this file; the specs then skip themselves.
    fs.writeFileSync(AUTH_STATE, JSON.stringify({ cookies: [], origins: [] }));
    test.skip(true, NO_KEY_REASON);
    return;
  }

  const res = await fetch('https://api.clerk.com/v1/sign_in_tokens', {
    method: 'POST',
    headers: { Authorization: `Bearer ${secretKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ user_id: E2E_BOT_ID, expires_in_seconds: 300 }),
  });
  const body = (await res.json()) as { token?: string; errors?: { code: string }[] };
  expect(res.ok, `Clerk sign_in_tokens: HTTP ${res.status} ${body.errors?.[0]?.code ?? ''}`).toBe(true);

  await openPage(page, '/sign-in');
  await page.waitForFunction(() => window.Clerk?.loaded);
  const result = await page.evaluate(async (ticket) => {
    const clerk = window.Clerk!;
    const signIn = await clerk.client!.signIn.create({ strategy: 'ticket', ticket });
    await clerk.setActive({ session: signIn.createdSessionId });
    return { status: signIn.status, userId: clerk.user?.id };
  }, body.token!);
  expect(result).toEqual({ status: 'complete', userId: E2E_BOT_ID });

  await page.context().storageState({ path: AUTH_STATE });
});
