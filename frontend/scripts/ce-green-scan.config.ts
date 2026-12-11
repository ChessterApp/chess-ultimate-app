import { defineConfig } from '@playwright/test';

// Runs scripts/ce-green-scan.ts (the Chess Empire green-colour scan). See that file for env vars.
export default defineConfig({
  testDir: '.',
  testMatch: /ce-green-scan\.ts$/,
  timeout: 30 * 60_000,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  // The smoke helpers (sign-in) read the project baseURL; the scan maps this host to CE_SCAN_PORT.
  use: { baseURL: 'http://chess-empire.chesster.io' },
  outputDir: process.env.CE_SCAN_OUT ? `${process.env.CE_SCAN_OUT}/.playwright` : '/tmp/ce-green-scan/.playwright',
});
