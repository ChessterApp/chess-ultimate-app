import { defineConfig } from '@playwright/test';

// Runs scripts/ce-s2-tiles-check.ts (S2 quick-action label vs chess-piece overlap). See that file.
export default defineConfig({
  testDir: '.',
  testMatch: /ce-s2-tiles-check\.ts$/,
  timeout: 20 * 60_000,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  // The smoke helpers (sign-in) read the project baseURL; the check maps this host to CE_TILES_PORT.
  use: { baseURL: 'http://chess-empire.chesster.io' },
  outputDir: process.env.CE_TILES_OUT ? `${process.env.CE_TILES_OUT}/.playwright` : '/tmp/ce-s2-tiles/.playwright',
});
