#!/usr/bin/env node
// Read-only readiness check for a Chesster target. Usage: doctor.mjs [target-url]
// Prints one OK/WARN/FAIL line per check; exits 1 if any check FAILs. Never prints secrets.
import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

const REPO = execSync('git rev-parse --show-toplevel', { cwd: path.dirname(fileURLToPath(import.meta.url)) })
  .toString()
  .trim();
const FRONTEND = path.join(REPO, 'frontend');
const { chromium } = createRequire(path.join(FRONTEND, 'package.json'))('@playwright/test');

const target = (process.argv[2] || process.env.VERIFY_TARGET || 'http://localhost:3000').replace(/\/$/, '');
const isLocal = !/^https:\/\/([a-z0-9-]+\.)*chesster\.io$/.test(target);
const E2E_BOT_ID = 'user_3N3ayq56mMSLGIMuSQW1NZjd5l8'; // frontend/e2e/smoke/auth/bot.ts
const MIN_FREE_GB = 5;

let failed = false;
const ok = (msg) => console.log(`OK    ${msg}`);
const warn = (msg) => console.log(`WARN  ${msg}`);
const fail = (msg) => {
  failed = true;
  console.log(`FAIL  ${msg}`);
};

async function get(url, ms = 20_000) {
  return fetch(url, { signal: AbortSignal.timeout(ms), redirect: 'follow' });
}

/** Value of KEY in a dotenv file, or null. Only ever used for prefix checks / API auth. */
function envValue(file, key) {
  if (!fs.existsSync(file)) return null;
  const line = fs.readFileSync(file, 'utf8').split('\n').find((l) => l.startsWith(`${key}=`));
  return line?.slice(key.length + 1).trim().replace(/^["']|["']$/g, '') || null;
}

console.log(`doctor: ${target}${isLocal ? ' (VPS mirror)' : ' (Vercel production)'}`);

// 1. Target answers.
try {
  const res = await get(`${target}/`);
  if (res.status === 200) ok(`${target}/ → HTTP 200`);
  else fail(`${target}/ → HTTP ${res.status}`);
} catch (e) {
  fail(`${target}/ unreachable: ${e.message}`);
}

// 2. Served build vs HEAD.
const head = execSync('git rev-parse HEAD', { cwd: REPO }).toString().trim();
try {
  const res = await get(`${target}/api/version`);
  const sha = res.ok ? (await res.json()).sha : null;
  if (res.status === 404) warn(`/api/version → 404: unknown build (route not deployed yet); HEAD is ${head.slice(0, 8)}`);
  else if (!sha) warn(`/api/version → HTTP ${res.status}, no sha: unknown build; HEAD is ${head.slice(0, 8)}`);
  else if (sha === head) ok(`serving HEAD ${head.slice(0, 8)}`);
  else
    warn(
      `${target} is serving ${sha.slice(0, 8)}, HEAD is ${head.slice(0, 8)} — results won't include ` +
        `commits after ${sha.slice(0, 8)} (git log --oneline ${sha.slice(0, 8)}..HEAD)`,
    );
} catch (e) {
  warn(`/api/version failed: ${e.message} — unknown build`);
}

// 3. Backend reachable (Flask has no health route; GET / answers "...Backend is running!").
const backends = isLocal ? ['http://localhost:5001', 'https://api.chesster.io'] : ['https://api.chesster.io'];
for (const backend of backends) {
  try {
    const res = await get(`${backend}/`, 10_000);
    const body = await res.text();
    if (res.ok && /running/i.test(body)) ok(`backend ${backend}/ → HTTP 200`);
    else fail(`backend ${backend}/ → HTTP ${res.status}`);
  } catch (e) {
    fail(`backend ${backend}/ unreachable: ${e.message}`);
  }
}
const backendKey = envValue(path.join(REPO, 'backend/.env'), 'CLERK_SECRET_KEY');
if (!backendKey) fail('backend/.env has no CLERK_SECRET_KEY — the API rejects every signed-in request');
else if (backendKey.startsWith('sk_live_')) ok('backend CLERK_SECRET_KEY is a live key');
else fail('backend CLERK_SECRET_KEY is not sk_live_ — production sessions will not verify');

// 4. e2e-bot can sign in (same lookup order as frontend/e2e/smoke/auth/bot.ts).
const botKey =
  process.env.CLERK_SECRET_KEY !== undefined
    ? process.env.CLERK_SECRET_KEY || null
    : envValue(path.join(FRONTEND, '.env.local'), 'CLERK_SECRET_KEY');
if (!botKey) {
  warn('CLERK_SECRET_KEY not set (env or frontend/.env.local) — logged-in journeys unavailable');
} else {
  try {
    const authed = await fetch(`https://api.clerk.com/v1/users/${E2E_BOT_ID}`, {
      headers: { Authorization: `Bearer ${botKey}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (authed.ok) ok('CLERK_SECRET_KEY finds e2e-bot — logged-in journeys available');
    else warn(`Clerk lookup of e2e-bot → HTTP ${authed.status} — logged-in journeys unavailable`);
  } catch (e) {
    warn(`Clerk API unreachable (${e.message}) — logged-in journeys unavailable`);
  }
}

// 5. CSS applied (Turbopack once shipped a build without it) — same probe as expectStyled.
let browser;
try {
  browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const page = await browser.newPage();
  await page.goto(`${target}/`, { waitUntil: 'load', timeout: 45_000 });
  const { fontFamily, hiddenDisplay } = await page.evaluate(() => {
    const probe = document.createElement('div');
    probe.className = 'hidden';
    document.body.appendChild(probe);
    const hiddenDisplay = getComputedStyle(probe).display;
    probe.remove();
    return { fontFamily: getComputedStyle(document.body).fontFamily, hiddenDisplay };
  });
  if (/^"?Times New Roman"?|^serif$/i.test(fontFamily)) fail(`CSS not applied: body font is "${fontFamily}"`);
  else if (hiddenDisplay !== 'none') fail(`CSS not applied: Tailwind .hidden computes to "${hiddenDisplay}"`);
  else ok(`CSS applied (body font ${fontFamily.split(',')[0]})`);
} catch (e) {
  fail(`CSS check could not load the page: ${e.message.split('\n')[0]}`);
} finally {
  await browser?.close();
}

// 6. Disk space for evidence.
const { bavail, bsize } = fs.statfsSync('/');
const freeGb = (bavail * bsize) / 1024 ** 3;
if (freeGb >= MIN_FREE_GB) ok(`disk: ${freeGb.toFixed(1)} GB free on /`);
else fail(`disk: ${freeGb.toFixed(1)} GB free on / (< ${MIN_FREE_GB} GB) — refusing to save evidence`);

console.log(failed ? 'doctor: FAIL' : 'doctor: ready');
process.exit(failed ? 1 : 0);
