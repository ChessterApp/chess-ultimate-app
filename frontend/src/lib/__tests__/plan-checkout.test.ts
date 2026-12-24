/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { startPlanCheckout } from '../plan-checkout';

describe('startPlanCheckout', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('NEXT_PUBLIC_WHOP_YEARLY_PLAN', 'plan_year');
    Object.defineProperty(window, 'location', {
      value: { href: '', host: 'chesster.io', pathname: '/onboarding', search: '?step=19' },
      writable: true,
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('default mode: opens WhatsApp with the plan name, no checkout call', async () => {
    expect(await startPlanCheckout('yearly')).toBe(true);
    expect(window.location.href).toBe(
      `https://wa.me/77077872210?text=${encodeURIComponent('Здравствуйте! Хочу оформить подписку Chesster (план: Год).')}`,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('default mode on the Chess Empire host: the text names Chess Empire', async () => {
    for (const host of ['chess-empire.chesster.io', 'staging-ce.chesster.io']) {
      window.location.host = host;
      expect(await startPlanCheckout('monthly')).toBe(true);
      expect(window.location.href).toBe(
        `https://wa.me/77077872210?text=${encodeURIComponent('Здравствуйте! Хочу оформить подписку Chess Empire (план: Месяц).')}`,
      );
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('default mode: quotes the price the visitor was shown', async () => {
    expect(await startPlanCheckout('monthly', '$19')).toBe(true);
    expect(window.location.href).toBe(
      `https://wa.me/77077872210?text=${encodeURIComponent('Здравствуйте! Хочу оформить подписку Chesster (план: Месяц, $19).')}`,
    );
    window.location.host = 'chess-empire.chesster.io';
    await startPlanCheckout('weekly', '2\u00a0900\u00a0₸');
    expect(window.location.href).toBe(
      `https://wa.me/77077872210?text=${encodeURIComponent('Здравствуйте! Хочу оформить подписку Chess Empire (план: Неделя, 2\u00a0900\u00a0₸).')}`,
    );
  });

  it('default mode with no host: Chesster', async () => {
    window.location.host = '';
    await startPlanCheckout('weekly');
    expect(window.location.href).toBe(
      `https://wa.me/77077872210?text=${encodeURIComponent('Здравствуйте! Хочу оформить подписку Chesster (план: Неделя).')}`,
    );
  });

  it('whop mode: POSTs the plan id and follows checkoutUrl', async () => {
    vi.stubEnv('NEXT_PUBLIC_CHECKOUT_MODE', 'whop');
    fetchMock.mockResolvedValue({ status: 200, json: async () => ({ checkoutUrl: 'https://whop.com/checkout/ch_1' }) });
    expect(await startPlanCheckout('yearly')).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith('/api/whop/checkout', expect.objectContaining({ method: 'POST' }));
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ planId: 'plan_year' });
    expect(window.location.href).toBe('https://whop.com/checkout/ch_1');
  });

  it('whop mode: 401 goes to sign-in and back', async () => {
    vi.stubEnv('NEXT_PUBLIC_CHECKOUT_MODE', 'whop');
    fetchMock.mockResolvedValue({ status: 401, json: async () => ({}) });
    await startPlanCheckout('yearly');
    expect(window.location.href).toBe(`/sign-in?redirect_url=${encodeURIComponent('/onboarding?step=19')}`);
  });

  it('whop mode: unconfigured plan does nothing', async () => {
    vi.stubEnv('NEXT_PUBLIC_CHECKOUT_MODE', 'whop');
    expect(await startPlanCheckout('weekly')).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
