import { test as base, expect, type BrowserContext, type Page, type Response } from '@playwright/test';
import en from '../../messages/en.json';
import ru from '../../messages/ru.json';
import kz from '../../messages/kz.json';

// Console errors that are known third-party noise. Add an entry only for noise actually
// observed in a smoke run, with a comment saying where it comes from.
const CONSOLE_ERROR_ALLOWLIST: RegExp[] = [];

// The production Clerk instance only answers requests whose Origin is https://*.chesster.io,
// and the Flask API (api.chesster.io) only allows chesster.io origins in CORS. Against any
// other origin (localhost, a bare IP) Clerk's Frontend API returns 400 origin_invalid, Clerk
// never loads and every page hangs on its loading state. For those runs, proxy both with a
// chesster.io Origin and hand the response back with CORS opened to the real origin. Real
// chesster.io hosts are left untouched.
const CLERK_FAPI = 'https://clerk.chesster.io/v1/**';
const CHESSTER_API = 'https://api.chesster.io/**';
const CHESSTER_ORIGIN = 'https://chesster.io';
// Clerk's server-side session cookies on the page host (see openPage).
const CLERK_HOST_COOKIES = /^__(session|client_uat)/;

export function needsClerkShim(baseURL: string) {
  const url = new URL(baseURL);
  return url.protocol !== 'https:' || !/(^|\.)chesster\.io$/.test(url.hostname);
}

/** Installs the Clerk FAPI + api.chesster.io proxies on `context` when `baseURL` needs them. */
export async function installClerkShim(context: BrowserContext, baseURL: string) {
  if (!needsClerkShim(baseURL)) return;
  const origin = new URL(baseURL).origin;
  const cors = { 'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true' };

  await context.route(CLERK_FAPI, async (route) => {
    // The browser won't send Clerk's SameSite=Lax `__client` cookie cross-site from
    // localhost, so without it every page load starts signed out. Attach the jar's cookies.
    const cookie = (await context.cookies(route.request().url())).map((c) => `${c.name}=${c.value}`).join('; ');
    const response = await route.fetch({
      headers: { ...route.request().headers(), origin: CHESSTER_ORIGIN, cookie },
    });
    await route.fulfill({ response, headers: { ...response.headers(), ...cors } });
    // FAPI sets __client_uat on .chesster.io; mirror it onto the page host so the Next
    // server's Clerk middleware accepts the __session cookie Clerk writes there for API calls.
    const uat = (await context.cookies(CHESSTER_ORIGIN)).filter((c) => c.name.startsWith('__client_uat'));
    if (uat.length) await context.addCookies(uat.map(({ name, value }) => ({ name, value, url: origin })));
  });

  await context.route(CHESSTER_API, async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') {
      await route.fulfill({
        status: 204,
        headers: {
          ...cors,
          'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
          'access-control-allow-headers': request.headers()['access-control-request-headers'] || '*',
        },
      });
      return;
    }
    const response = await route.fetch({ headers: { ...request.headers(), origin: CHESSTER_ORIGIN } });
    await route.fulfill({ response, headers: { ...response.headers(), ...cors } });
  });
}

type Fixtures = {
  /** Uncaught page errors and console errors seen during the test; asserted empty after it. */
  pageErrors: string[];
};

export const test = base.extend<Fixtures>({
  pageErrors: [
    async ({ page, baseURL }, use) => {
      if (baseURL) await installClerkShim(page.context(), baseURL);

      const errors: string[] = [];
      page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
      page.on('console', (msg) => {
        if (msg.type() !== 'error') return;
        const text = msg.text();
        if (CONSOLE_ERROR_ALLOWLIST.some((re) => re.test(text))) return;
        errors.push(`console.error: ${text}`);
      });

      await use(errors);
      // Proxied requests still in flight when the test ends would fail it (and dump their
      // headers, session JWT included, into the report).
      await page.context().unrouteAll({ behavior: 'ignoreErrors' });

      expect(errors, 'page errors / console errors').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

/**
 * Opens `path` on the project's base URL, keeping any query params of the base URL
 * (the ?org= tenant selector on localhost), and asserts the document loaded with < 400.
 */
export async function openPage(page: Page, path: string): Promise<Response> {
  const baseURL = test.info().project.use.baseURL;
  if (!baseURL) throw new Error('project has no baseURL');
  const base = new URL(baseURL);
  const url = new URL(path, base);
  base.searchParams.forEach((value, key) => {
    if (!url.searchParams.has(key)) url.searchParams.set(key, value);
  });
  if (needsClerkShim(baseURL)) {
    // Clerk's session JWT lives 60 s; a document request carrying a stale one makes the
    // Next middleware redirect to Clerk's handshake, which rejects localhost (422). Load
    // the document signed out instead — clerk-js restores the session client-side via the
    // FAPI proxy, so server-side auth() is not exercised off chesster.io.
    await page.context().clearCookies({ name: CLERK_HOST_COOKIES, domain: base.hostname });
  }
  const response = await page.goto(url.toString());
  expect(response, `no response for ${url}`).not.toBeNull();
  expect(response!.status(), `HTTP status of ${url}`).toBeLessThan(400);
  await expect(page.getByRole('main').first()).toBeVisible();
  return response!;
}

/**
 * Proves the app's CSS actually applied (a build once shipped without it): the body font
 * from globals.css (or MUI's baseline) replaced the UA serif default, and a Tailwind
 * utility resolves — a probe `.hidden` element must compute to display:none.
 */
export async function expectStyled(page: Page) {
  const { fontFamily, hiddenDisplay } = await page.evaluate(() => {
    const probe = document.createElement('div');
    probe.className = 'hidden';
    document.body.appendChild(probe);
    const hiddenDisplay = getComputedStyle(probe).display;
    probe.remove();
    return { fontFamily: getComputedStyle(document.body).fontFamily, hiddenDisplay };
  });
  expect(fontFamily, 'body font-family').not.toMatch(/^"?Times New Roman"?|^serif$/i);
  expect(hiddenDisplay, 'Tailwind `.hidden` utility').toBe('none');
}

type Messages = typeof en;
const LOCALES: Messages[] = [en, ru as Messages, kz as Messages];

/** Matches a UI string in any shipped locale, so specs don't depend on the visitor's language. */
export function anyLocale(pick: (m: Messages) => string): RegExp {
  const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`^\\s*(${LOCALES.map((m) => escape(pick(m))).join('|')})\\s*$`, 'i');
}
