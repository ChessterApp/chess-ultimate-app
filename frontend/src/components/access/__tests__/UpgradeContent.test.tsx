/**
 * @vitest-environment jsdom
 *
 * Render + checkout tests for the shared upgrade page body and plan picker:
 *   - expired audience shows the trial headline, no contact-school block
 *   - continue audience shows the paused headline + contact-school block
 *   - plans audience (bare /upgrade) shows the generic upgrade copy
 *   - by default subscribing opens the Chess Empire WhatsApp chat, no checkout call
 *   - with NEXT_PUBLIC_CHECKOUT_MODE=whop, subscribing POSTs the selected plan to
 *     /api/whop/checkout and redirects; a signed-out 401 goes to sign-in and back
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';

// Whop plan ids are read at module load — stub them before importing PlanPicker.
vi.hoisted(() => {
  process.env.NEXT_PUBLIC_WHOP_WEEKLY_PLAN = 'plan_week';
  process.env.NEXT_PUBLIC_WHOP_MONTHLY_PLAN = 'plan_month';
  process.env.NEXT_PUBLIC_WHOP_YEARLY_PLAN = 'plan_year';
});

vi.mock('next-intl', () => ({
  useTranslations: () => (k: string) => k,
}));

import UpgradeContent from '../UpgradeContent';

afterEach(cleanup);

describe('UpgradeContent', () => {
  it('expired audience: trial headline, no contact-school block', () => {
    render(<UpgradeContent audience="expired" />);
    expect(screen.getByText('upgrade.expiredHeadline')).toBeTruthy();
    expect(screen.queryByText('upgrade.contactSchoolTitle')).toBeNull();
  });

  it('continue audience: paused headline + contact-school block', () => {
    render(<UpgradeContent audience="continue" />);
    expect(screen.getByText('upgrade.continueHeadline')).toBeTruthy();
    expect(screen.getByText('upgrade.contactSchoolTitle')).toBeTruthy();
  });

  it('plans audience (bare /upgrade): generic upgrade copy + plan picker, no contact-school block', () => {
    render(<UpgradeContent audience="plans" />);
    expect(screen.getByText('title')).toBeTruthy();
    expect(screen.getByText('plansSubtitle')).toBeTruthy();
    expect(screen.getByText('upgrade.startYearly')).toBeTruthy();
    expect(screen.queryByText('upgrade.expiredHeadline')).toBeNull();
    expect(screen.queryByText('upgrade.contactSchoolTitle')).toBeNull();
  });
});

function stubLocation() {
  Object.defineProperty(window, 'location', {
    value: { href: '', pathname: '/upgrade/expired', search: '?from=paywall' },
    writable: true,
  });
}

describe('PlanPicker checkout (default WhatsApp mode)', () => {
  beforeEach(stubLocation);

  it('opens the WhatsApp chat for the selected plan without calling the checkout route', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    render(<UpgradeContent audience="expired" />);
    fireEvent.click(screen.getByText('upgrade.monthly'));
    fireEvent.click(screen.getByText('upgrade.subscribe'));

    await waitFor(() => expect(window.location.href).toContain('https://wa.me/77077872210'));
    expect(window.location.href).not.toContain('whop.com');
    expect(new URL(window.location.href).searchParams.get('text')).toBe(
      'Здравствуйте! Хочу оформить подписку Chesster (план: Месяц, planPrice.monthly).',
    );
    expect(fetchMock).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

describe('PlanPicker checkout (NEXT_PUBLIC_CHECKOUT_MODE=whop)', () => {
  beforeEach(() => {
    stubLocation();
    vi.stubEnv('NEXT_PUBLIC_CHECKOUT_MODE', 'whop');
  });
  afterEach(() => vi.unstubAllEnvs());

  it('POSTs the selected (default yearly) plan and redirects to the checkout url', async () => {
    const fetchMock = vi.fn(async () => ({
      json: async () => ({ checkoutUrl: 'https://whop.com/checkout/plan_year' }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    render(<UpgradeContent audience="expired" />);
    // Yearly is selected by default → dominant CTA reads startYearly.
    fireEvent.click(screen.getByText('upgrade.startYearly'));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/whop/checkout',
        expect.objectContaining({ method: 'POST' }),
      );
    });
    const body = JSON.parse((fetchMock.mock.calls[0][1] as { body: string }).body);
    expect(body.planId).toBe('plan_year');
    await waitFor(() => {
      expect(window.location.href).toBe('https://whop.com/checkout/plan_year');
    });
    vi.unstubAllGlobals();
  });

  it('sends a signed-out user (401) to sign-in with a redirect back', async () => {
    const fetchMock = vi.fn(async () => ({ status: 401, json: async () => ({ error: 'Unauthorized' }) }));
    vi.stubGlobal('fetch', fetchMock);

    render(<UpgradeContent audience="expired" />);
    fireEvent.click(screen.getByText('upgrade.startYearly'));

    await waitFor(() => {
      expect(window.location.href).toBe(
        `/sign-in?redirect_url=${encodeURIComponent('/upgrade/expired?from=paywall')}`,
      );
    });
    vi.unstubAllGlobals();
  });
});
