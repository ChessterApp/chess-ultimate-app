import { defineConfig, devices } from '@playwright/test';
import { AUTH_STATE } from './smoke/auth/bot';

// Layout checks at phone / tablet / desktop widths, signed in as e2e-bot (a non-pro user, so
// /coach shows its paywall). Not part of the deploy smoke gate — run it against a build:
//   SMOKE_BASE_URL=http://localhost:3100 LAYOUT_SHOTS=/tmp/shots \
//     npx playwright test -c e2e/layout.config.ts
const baseURL = process.env.SMOKE_BASE_URL || 'http://localhost:3000';

export default defineConfig({
  outputDir: process.env.SMOKE_OUT || '/tmp/smoke-local',
  timeout: 90_000,
  expect: { timeout: 30_000 },
  workers: 1,
  reporter: 'list',
  use: {
    ...devices['Desktop Chrome'],
    headless: true,
    launchOptions: { args: ['--no-sandbox'] },
    baseURL,
  },
  projects: [
    { name: 'auth-setup', testDir: 'smoke/auth', testMatch: /auth\.setup\.ts$/ },
    { name: 'layout', testDir: 'layout', dependencies: ['auth-setup'], use: { storageState: AUTH_STATE } },
  ],
});
