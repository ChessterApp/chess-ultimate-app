import fs from 'fs';
import path from 'path';

/** Dedicated Clerk user for logged-in smoke checks (public_metadata {e2e: true}, no password). */
export const E2E_BOT_ID = 'user_3N3ayq56mMSLGIMuSQW1NZjd5l8';
export const E2E_BOT_EMAIL = 'e2e-bot@chesster.io';

/** Signed-in browser state written by auth.setup.ts and loaded by the `auth` project. */
export const AUTH_STATE = path.join(process.env.SMOKE_OUT || '/tmp/smoke-local', '.auth', 'e2e-bot.json');

/**
 * Clerk Backend API key used to mint a sign-in token for the bot. CLERK_SECRET_KEY from the
 * environment wins — set it empty to run without auth — else it is read from
 * frontend/.env.local. Never log it.
 */
export function clerkSecretKey(): string | null {
  if (process.env.CLERK_SECRET_KEY !== undefined) return process.env.CLERK_SECRET_KEY || null;
  const envFile = path.resolve(__dirname, '../../../.env.local');
  if (!fs.existsSync(envFile)) return null;
  const line = fs
    .readFileSync(envFile, 'utf8')
    .split('\n')
    .find((l) => l.startsWith('CLERK_SECRET_KEY='));
  const value = line?.slice('CLERK_SECRET_KEY='.length).trim().replace(/^["']|["']$/g, '');
  return value || null;
}

export const NO_KEY_REASON = 'CLERK_SECRET_KEY not set (env or frontend/.env.local) — logged-in checks skipped';
