import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@clerk/nextjs/server', () => ({
  clerkMiddleware: (handler: (auth: { protect: () => Promise<void> }, req: NextRequest) => Promise<void>) => {
    return async (req: NextRequest) => {
      // Simulate Clerk middleware: invoke handler; if it calls auth.protect()
      // and there's no session cookie, redirect to /sign-in. Otherwise NextResponse.next().
      let protectCalled = false;
      // Real Clerk `auth` is callable (session resolution) and also carries
      // .protect() — the pass-through middleware now calls `await auth()`.
      const fakeAuth = Object.assign(async () => ({ userId: null }), {
        protect: async () => {
          protectCalled = true;
        },
      });
      await handler(fakeAuth, req);
      const hasSession = req.cookies?.get?.('__session');
      if (protectCalled && !hasSession) {
        const signInUrl = new URL('/sign-in', req.url);
        return Response.redirect(signInUrl, 307);
      }
      const { NextResponse } = await import('next/server');
      return NextResponse.next();
    };
  },
  createRouteMatcher: (patterns: string[]) => (req: NextRequest) => {
    const path = new URL(req.url).pathname;
    return patterns.some(p => {
      const regex = new RegExp('^' + p.replace(/\(\.\*\)/g, '.*').replace(/\//g, '\\/') + '$');
      return regex.test(path);
    });
  },
}));

function makeRequest(url: string, headers: Record<string, string> = {}): NextRequest {
  return new NextRequest(new URL(url), {
    headers: { host: new URL(url).host, ...headers },
  });
}
import { canonicalHost, STAGING_HOST_ALIASES } from '../lib/staging-hosts';
import { slugFromHost } from '../lib/org-name-from-host';

describe('canonicalHost', () => {
  it('maps the staging aliases to their production hosts', () => {
    expect(canonicalHost('staging.chesster.io')).toBe('chesster.io');
    expect(canonicalHost('staging-ce.chesster.io')).toBe('chess-empire.chesster.io');
    expect(STAGING_HOST_ALIASES['staging.chesster.io']).toBe('chesster.io');
  });

  it('strips the port and lowercases before mapping', () => {
    expect(canonicalHost('STAGING.Chesster.io:443')).toBe('chesster.io');
    expect(canonicalHost('staging-ce.chesster.io:3000')).toBe('chess-empire.chesster.io');
    expect(canonicalHost('localhost:3000')).toBe('localhost');
  });

  it('passes unknown hosts through (bare, lowercased)', () => {
    expect(canonicalHost('chesster.io')).toBe('chesster.io');
    expect(canonicalHost('almatychess.chesster.io')).toBe('almatychess.chesster.io');
    expect(canonicalHost('Chess.Example.com:8080')).toBe('chess.example.com');
    expect(canonicalHost('staging.example.com')).toBe('staging.example.com');
  });

  it('returns an empty string for empty input', () => {
    expect(canonicalHost('')).toBe('');
    expect(canonicalHost(null)).toBe('');
    expect(canonicalHost(undefined)).toBe('');
  });
});

describe('slugFromHost with staging hosts', () => {
  it('staging.chesster.io is the apex (no slug)', () => {
    expect(slugFromHost('staging.chesster.io')).toBeNull();
  });

  it('staging-ce.chesster.io resolves to chess-empire', () => {
    expect(slugFromHost('staging-ce.chesster.io')).toBe('chess-empire');
  });

  it('real hosts are unchanged', () => {
    expect(slugFromHost('chesster.io')).toBeNull();
    expect(slugFromHost('www.chesster.io')).toBeNull();
    expect(slugFromHost('chess-empire.chesster.io')).toBe('chess-empire');
    expect(slugFromHost('almatychess.chesster.io:443')).toBe('almatychess');
    expect(slugFromHost('chess.example.com')).toBeNull();
  });
});

describe('middleware with staging hosts', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.restoreAllMocks();
  });

  it('staging.chesster.io is the apex: no slug, no org', async () => {
    global.fetch = vi.fn() as unknown as typeof fetch;
    const { isApexHost, extractOrgSlug, resolveOrg } = await import('../middleware');
    const req = makeRequest('https://staging.chesster.io/');
    expect(isApexHost(req)).toBe(true);
    expect(extractOrgSlug(req)).toBeNull();
    expect(await resolveOrg(req)).toBeNull();
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('staging-ce.chesster.io resolves as the chess-empire tenant', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id: 'org-ce', slug: 'chess-empire' }),
    }) as unknown as typeof fetch;
    const { isApexHost, extractOrgSlug, resolveOrg } = await import('../middleware');
    const req = makeRequest('https://staging-ce.chesster.io/');
    expect(isApexHost(req)).toBe(false);
    expect(extractOrgSlug(req)).toBe('chess-empire');
    expect(await resolveOrg(req)).toEqual({ id: 'org-ce', slug: 'chess-empire' });
    expect((global.fetch as ReturnType<typeof vi.fn>).mock.calls[0][0]).toContain('/by-slug/chess-empire');
  });

  it('staging-ce injects the chess-empire org headers and skips auth.protect', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id: 'org-ce', slug: 'chess-empire' }),
    }) as unknown as typeof fetch;
    const { default: middleware } = await import('../middleware');
    const req = makeRequest('https://staging-ce.chesster.io/admin');
    const res = await middleware(req, {} as never);
    expect(res.status).not.toBe(307);
    expect(res.headers.get('x-org-slug')).toBe('chess-empire');
    expect(req.headers.get('x-org-id')).toBe('org-ce');
  });

  it('staging.chesster.io /super-admin is not redirected away (apex)', async () => {
    global.fetch = vi.fn() as unknown as typeof fetch;
    const { default: middleware } = await import('../middleware');
    const req = makeRequest('https://staging.chesster.io/super-admin');
    const res = await middleware(req, {} as never);
    expect(res.headers.get('location') ?? '').not.toContain('https://chesster.io/super-admin');
    expect(global.fetch).not.toHaveBeenCalled();
  });

  describe('regression: real hosts unchanged', () => {
    const cases: Array<[string, boolean, string | null]> = [
      ['https://chesster.io/', true, null],
      ['https://www.chesster.io/', true, null],
      ['https://chess-empire.chesster.io/', false, 'chess-empire'],
      ['https://almatychess.chesster.io/', false, 'almatychess'],
      ['https://chess.example.com/', false, null],
      ['http://localhost:3000/?org=x', true, 'x'],
    ];
    for (const [url, apex, slug] of cases) {
      it(`${url} → apex=${apex}, slug=${slug}`, async () => {
        const { isApexHost, extractOrgSlug } = await import('../middleware');
        const req = makeRequest(url);
        expect(isApexHost(req)).toBe(apex);
        expect(extractOrgSlug(req)).toBe(slug);
      });
    }

    it('a custom domain still resolves by host', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ id: 'org-cd', slug: 'almatychess' }),
      }) as unknown as typeof fetch;
      const { resolveOrg } = await import('../middleware');
      const org = await resolveOrg(makeRequest('https://chess.example.com/'));
      expect(org).toEqual({ id: 'org-cd', slug: 'almatychess' });
      expect((global.fetch as ReturnType<typeof vi.fn>).mock.calls[0][0]).toContain(
        '/by-custom-domain/chess.example.com',
      );
    });
  });
});
