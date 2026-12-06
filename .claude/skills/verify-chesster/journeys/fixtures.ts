import fs from 'fs';
import path from 'path';
import { test as base, expect, type Request } from '@playwright/test';
import { installClerkShim } from '../../../../frontend/e2e/smoke/helpers';
import { clerkSecretKey, NO_KEY_REASON } from '../../../../frontend/e2e/smoke/auth/bot';

export { expect };
export { openPage, expectStyled, anyLocale } from '../../../../frontend/e2e/smoke/helpers';
import en from '../../../../frontend/messages/en.json';
import ru from '../../../../frontend/messages/ru.json';
import kz from '../../../../frontend/messages/kz.json';

const EVIDENCE_ROOT = '/var/tmp/verify-chesster';
const MAX_SHOTS = 3;
const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

type Step = { name: string; status: 'pass' | 'fail'; ms: number; error?: string };

export type Journey = {
  /** Runs `fn` as a named step; its pass/fail lands in result.json. */
  step<T>(name: string, fn: () => Promise<T>): Promise<T>;
  /** Saves a viewport PNG of a key state (max 3 per run). */
  shot(name: string): Promise<void>;
  /** Records an observed fact (e.g. score before/after) in result.json. */
  note(key: string, value: unknown): void;
  /** Lets mutating requests matching `pattern` through the write guard (stateless endpoints only). */
  allowWrite(pattern: RegExp): void;
  /** Stops the journey as `blocked`: a precondition (account state, flag) is missing, not an app bug. */
  blocked(reason: string): never;
};

const BLOCKED = 'PRECONDITION MISSING: ';

type Options = { feature: string };

/** Strips anything shaped like a JWT or Clerk key from text that goes into evidence. */
const redact = (text: string) =>
  text
    .replace(/\u001b\[[0-9;]*m/g, '')
    .replace(/eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]+/g, '<jwt>')
    .replace(/sk_(live|test)_\w+/g, '<clerk-key>')
    .slice(0, 500);

type Messages = typeof en;
/**
 * Unanchored any-locale matcher (the site defaults to ru by locale detection). `{name}`-style
 * placeholders match anything; use for labels with icons/arrows that `anyLocale` (anchored) misses.
 */
export function inAnyLocale(pick: (m: Messages) => string): RegExp {
  const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\\{\w+\\\}/g, '.+');
  return new RegExp(`(${[en, ru as Messages, kz as Messages].map((m) => escape(pick(m))).join('|')})`, 'i');
}

function evidenceDir(feature: string) {
  if (process.env.VERIFY_EVIDENCE_DIR) return process.env.VERIFY_EVIDENCE_DIR;
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
  return path.join(EVIDENCE_ROOT, `${stamp}-${feature}`);
}

export const test = base.extend<Options & { journey: Journey }>({
  feature: ['', { option: true }],
  journey: async ({ page, baseURL, feature }, use, testInfo) => {
    if (!feature) throw new Error('journey spec must call test.use({ feature: "<name>" })');
    if (testInfo.project.name === 'bot' && !clerkSecretKey()) throw new Error(NO_KEY_REASON);
    const dir = evidenceDir(feature);
    fs.mkdirSync(dir, { recursive: true });
    const startedAt = new Date();
    const steps: Step[] = [];
    const notes: Record<string, unknown> = {};
    const screenshots: string[] = [];
    const consoleErrors: string[] = [];
    const blockedWrites: string[] = [];
    const allowed: RegExp[] = [];
    let current: { name: string; t0: number } | null = null;

    if (baseURL) await installClerkShim(page.context(), baseURL);
    // Read-only guard: e2e-bot is shared, so any mutating call to an app API is aborted
    // (and recorded) unless the journey allowed it. Registered after the shim so it runs first.
    await page.context().route(/\/api\//, async (route) => {
      const req: Request = route.request();
      if (READ_METHODS.has(req.method()) || allowed.some((re) => re.test(req.url()))) return route.fallback();
      blockedWrites.push(`${req.method()} ${new URL(req.url()).pathname}`);
      await route.abort('blockedbyclient');
    });
    page.on('pageerror', (err) => consoleErrors.push(redact(`pageerror: ${err.message}`)));
    page.on('console', (msg) => {
      if (msg.type() === 'error' && consoleErrors.length < 50) consoleErrors.push(redact(msg.text()));
    });

    const journey: Journey = {
      async step(name, fn) {
        const t0 = Date.now();
        current = { name, t0 };
        try {
          const out = await test.step(name, fn);
          steps.push({ name, status: 'pass', ms: Date.now() - t0 });
          return out;
        } catch (e) {
          steps.push({ name, status: 'fail', ms: Date.now() - t0, error: redact(String((e as Error).message ?? e)) });
          throw e;
        } finally {
          current = null;
        }
      },
      async shot(name) {
        if (screenshots.length >= MAX_SHOTS) return;
        const file = `${screenshots.length + 1}-${name}.png`;
        await page.screenshot({ path: path.join(dir, file) });
        screenshots.push(file);
      },
      note(key, value) {
        notes[key] = value;
      },
      allowWrite(pattern) {
        allowed.push(pattern);
      },
      blocked(reason) {
        throw new Error(BLOCKED + reason);
      },
    };

    try {
      await use(journey);
    } finally {
      const passed = testInfo.status === testInfo.expectedStatus;
      // A test timeout interrupts a step without reaching its catch.
      const open = current as { name: string; t0: number } | null; // set inside step()'s closure
      if (open) steps.push({ name: open.name, status: 'fail', ms: Date.now() - open.t0, error: testInfo.status });
      if (!passed && screenshots.length < MAX_SHOTS && !page.isClosed()) {
        await journey.shot('failure').catch(() => {});
      }
      await page.context().unrouteAll({ behavior: 'ignoreErrors' });
      const result = {
        feature,
        status: passed ? 'pass' : testInfo.error?.message?.includes(BLOCKED) ? 'blocked' : 'fail',
        target: baseURL,
        servedSha: process.env.VERIFY_SERVED_SHA || null,
        headSha: process.env.VERIFY_HEAD_SHA || null,
        signedInAs: testInfo.project.name === 'bot' ? 'e2e-bot' : null,
        startedAt: startedAt.toISOString(),
        durationMs: Date.now() - startedAt.getTime(),
        steps,
        error: passed ? null : redact(testInfo.error?.message ?? testInfo.status ?? 'unknown'),
        notes,
        blockedWrites,
        consoleErrors,
        screenshots,
      };
      fs.writeFileSync(path.join(dir, 'result.json'), JSON.stringify(result, null, 2) + '\n');
    }
  },
});
