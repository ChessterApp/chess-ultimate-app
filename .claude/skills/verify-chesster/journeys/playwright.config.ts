import path from 'path';
import { defineConfig, devices } from '@playwright/test';
import { AUTH_STATE } from '../../../../frontend/e2e/smoke/auth/bot';

// verify-chesster journeys. Run through scripts/run.sh, which sets:
//   VERIFY_TARGET  base URL (http://localhost:3000, https://chesster.io, ...)
//   VERIFY_TMP     scratch dir for Playwright output (traces are copied to evidence on failure)
//   SMOKE_OUT      scratch dir for the e2e-bot storage state (never inside evidence)
// `*.guest.spec.ts` run signed out; `*.bot.spec.ts` run as e2e-bot after auth.setup.ts
// (the smoke suite's signInAsBot, frontend/e2e/smoke/auth/sign-in.ts).
export default defineConfig({
  testDir: __dirname,
  outputDir: path.join(process.env.VERIFY_TMP || '/tmp/verify-chesster-tmp', 'pw'),
  timeout: 120_000,
  expect: { timeout: 20_000 },
  workers: 1,
  // A journey is evidence; a retry would hide flakiness.
  retries: 0,
  reporter: 'list',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: process.env.VERIFY_TARGET || 'http://localhost:3000',
    headless: true,
    launchOptions: { args: ['--no-sandbox'] },
    trace: 'retain-on-failure',
    screenshot: 'off',
    video: 'off',
  },
  projects: [
    { name: 'guest', testMatch: /\.guest\.spec\.ts$/ },
    { name: 'auth-setup', testMatch: /auth\.setup\.ts$/ },
    { name: 'bot', testMatch: /\.bot\.spec\.ts$/, dependencies: ['auth-setup'], use: { storageState: AUTH_STATE } },
  ],
});
