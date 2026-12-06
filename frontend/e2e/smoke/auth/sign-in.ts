import { expect, type Page } from '@playwright/test';
import { openPage } from '../helpers';
import { E2E_BOT_ID } from './bot';
import type { LoadedClerk } from '@clerk/shared/types';

declare global {
  interface Window {
    Clerk?: LoadedClerk;
  }
}

/**
 * Signs e2e-bot in on `page`: Clerk sign-in token (Backend API) → `ticket` sign-in in the
 * page → setActive. Shared by the smoke auth setup and the verify-chesster skill's journeys.
 */
export async function signInAsBot(page: Page, secretKey: string) {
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
}
