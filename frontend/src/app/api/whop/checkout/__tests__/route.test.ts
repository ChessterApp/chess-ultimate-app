import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

const auth = vi.hoisted(() => vi.fn());
vi.mock('@clerk/nextjs/server', () => ({ auth }));

let POST: typeof import('../route').POST;

beforeAll(async () => {
  vi.stubEnv('NEXT_PUBLIC_WHOP_MONTHLY_PLAN', 'plan_monthly');
  ({ POST } = await import('../route'));
});

function req(planId = 'plan_monthly', host?: string, extra: Record<string, string> = {}) {
  return new NextRequest('https://chesster.io/api/whop/checkout', {
    method: 'POST',
    headers: { ...(host ? { host } : {}), ...extra },
    body: JSON.stringify({ planId }),
  });
}

const textOf = async (res: Response) => new URL((await res.json()).checkoutUrl).searchParams.get('text');

describe('POST /api/whop/checkout (NEXT_PUBLIC_CHECKOUT_MODE=whop)', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_CHECKOUT_MODE', 'whop');
    auth.mockResolvedValue({ userId: 'user_1' });
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('WHOP_API_KEY', 'whop_key');
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.stubEnv('WHOP_API_KEY', '');
    vi.stubEnv('NEXT_PUBLIC_CHECKOUT_MODE', '');
    vi.restoreAllMocks();
  });

  it('401s a signed-out user without calling Whop', async () => {
    auth.mockResolvedValue({ userId: null });
    const res = await POST(req());
    expect(res.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('400s an unknown plan', async () => {
    expect((await POST(req('plan_bogus'))).status).toBe(400);
  });

  it('creates a v1 checkout configuration carrying the clerk id and returns its purchase_url', async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ id: 'ch_1', purchase_url: 'https://whop.com/checkout/ch_1' }), { status: 200 }),
    );
    const res = await POST(req());
    expect(res.status).toBe(200);
    expect((await res.json()).checkoutUrl).toBe('https://whop.com/checkout/ch_1');

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.whop.com/api/v1/checkout_configurations');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('Bearer whop_key');
    expect(JSON.parse(init.body)).toEqual({
      plan_id: 'plan_monthly',
      metadata: { clerk_user_id: 'user_1' },
      redirect_url: 'https://chesster.io/upgrade/success',
    });
  });

  it('falls back to the plain checkout URL with metadata when the API fails', async () => {
    fetchMock.mockResolvedValue(new Response('{"error":"nope"}', { status: 500 }));
    const { checkoutUrl } = await (await POST(req())).json();
    const url = new URL(checkoutUrl);
    expect(url.origin + url.pathname).toBe('https://whop.com/checkout/plan_monthly');
    expect(url.searchParams.get('d')).toBe('https://chesster.io/upgrade/success');
    expect(url.searchParams.get('metadata[clerk_user_id]')).toBe('user_1');
    expect(console.warn).toHaveBeenCalled();
  });

  it('falls back when the API call throws', async () => {
    fetchMock.mockRejectedValue(new Error('network down'));
    const { checkoutUrl } = await (await POST(req())).json();
    expect(checkoutUrl).toContain('whop.com/checkout/plan_monthly');
  });

  it('falls back without calling Whop when WHOP_API_KEY is unset', async () => {
    vi.stubEnv('WHOP_API_KEY', '');
    const { checkoutUrl } = await (await POST(req())).json();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(checkoutUrl).toContain('metadata[clerk_user_id]=user_1');
  });
});

describe('POST /api/whop/checkout (default WhatsApp mode)', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    auth.mockResolvedValue({ userId: 'user_1' });
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('WHOP_API_KEY', 'whop_key');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.stubEnv('WHOP_API_KEY', '');
  });

  it('still 401s a signed-out user', async () => {
    auth.mockResolvedValue({ userId: null });
    expect((await POST(req())).status).toBe(401);
  });

  it('returns the WhatsApp link with the plan name in checkoutUrl and never calls Whop', async () => {
    const res = await POST(req());
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toContain('whop.com');
    const url = new URL(JSON.parse(text).checkoutUrl);
    expect(url.origin + url.pathname).toBe('https://wa.me/77077872210');
    expect(url.searchParams.get('text')).toBe(
      'Здравствуйте! Хочу оформить подписку Chesster (план: Месяц, $19).',
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('names Chess Empire when the Host header is the Chess Empire host or its staging alias', async () => {
    for (const host of ['chess-empire.chesster.io', 'staging-ce.chesster.io']) {
      expect(await textOf(await POST(req('plan_monthly', host, { 'x-org-slug': 'chess-empire', 'x-vercel-ip-country': 'US' })))).toBe(
        'Здравствуйте! Хочу оформить подписку Chess Empire (план: Месяц, 9\u00a0800\u00a0₸).',
      );
      expect(await textOf(await POST(req('plan_bogus', host)))).toBe('Здравствуйте! Хочу оформить подписку Chess Empire.');
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('keeps Chesster for the apex Host header and quotes the country list', async () => {
    expect(await textOf(await POST(req('plan_monthly', 'chesster.io')))).toBe(
      'Здравствуйте! Хочу оформить подписку Chesster (план: Месяц, $19).',
    );
    expect(await textOf(await POST(req('plan_monthly', 'chesster.io', { 'x-vercel-ip-country': 'KZ' })))).toBe(
      'Здравствуйте! Хочу оформить подписку Chesster (план: Месяц, 9\u00a0800\u00a0₸).',
    );
    expect(await textOf(await POST(req('plan_monthly', 'chesster.io', { 'x-vercel-ip-country': 'DE' })))).toBe(
      'Здравствуйте! Хочу оформить подписку Chesster (план: Месяц, $19).',
    );
  });

  it('drops the plan name when the plan id is unknown', async () => {
    const { checkoutUrl } = await (await POST(req('plan_bogus'))).json();
    expect(new URL(checkoutUrl).searchParams.get('text')).toBe(
      'Здравствуйте! Хочу оформить подписку Chesster.',
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
