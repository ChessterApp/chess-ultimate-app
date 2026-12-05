import path from 'path';
import { defineConfig, devices } from '@playwright/test';

// Logged-out deploy smoke suite. Runs against any deployment:
//   SMOKE_BASE_URL     apex host        (default http://localhost:3000)
//   SMOKE_CE_BASE_URL  Chess Empire host (default http://localhost:3000/?org=chess-empire —
//                      localhost resolves tenants via the ?org= dev path; query params on a
//                      base URL are carried onto every page the spec opens, see helpers.ts)
//   SMOKE_OUT          traces/screenshots/report.json (default /tmp/smoke-local)
//   SMOKE_WORKERS      parallel browsers (default 2)
const outputDir = process.env.SMOKE_OUT || '/tmp/smoke-local';

export default defineConfig({
  testDir: 'smoke',
  outputDir,
  timeout: 30_000,
  // The VPS build gates first visits on PowerSync's initial sync (SyncBoundary), which takes
  // several seconds, longer while other smoke browsers are loading.
  expect: { timeout: 15_000 },
  // Every page warms up Stockfish + the Maia ONNX model; four browsers next to the Next
  // server saturate the 4-core VPS and stall first loads. Use SMOKE_WORKERS=4 against a
  // remote host.
  workers: Number(process.env.SMOKE_WORKERS) || 2,
  retries: 1,
  reporter: [['list'], ['json', { outputFile: path.join(outputDir, 'report.json') }]],
  use: {
    ...devices['Desktop Chrome'],
    headless: true,
    // We run as root on the VPS; Chromium refuses to start sandboxed as root.
    launchOptions: { args: ['--no-sandbox'] },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'apex',
      testIgnore: /ce\.spec\.ts$/,
      use: { baseURL: process.env.SMOKE_BASE_URL || 'http://localhost:3000' },
    },
    {
      name: 'ce',
      testMatch: /ce\.spec\.ts$/,
      use: { baseURL: process.env.SMOKE_CE_BASE_URL || 'http://localhost:3000/?org=chess-empire' },
    },
  ],
});
