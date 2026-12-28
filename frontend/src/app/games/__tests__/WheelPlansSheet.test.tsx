// @vitest-environment jsdom
/**
 * Free users opening the prize wheel get the plans in a sheet over the wheel —
 * not a jump to /upgrade/continue (the paused-school-member page, blank in the
 * Android app). ✕ / Escape / backdrop leave the wheel.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import rawRu from '../../../../messages/ru.json';
import { applyPriceList } from '@/i18n/org-prices';

vi.hoisted(() => {
  process.env.NEXT_PUBLIC_WHOP_WEEKLY_PLAN = 'plan_week';
  process.env.NEXT_PUBLIC_WHOP_MONTHLY_PLAN = 'plan_month';
  process.env.NEXT_PUBLIC_WHOP_YEARLY_PLAN = 'plan_year';
});

const h = vi.hoisted(() => ({
  push: vi.fn(),
  back: vi.fn(),
  active: false,
  loading: false,
  error: false,
  retry: vi.fn(),
  orgSlug: null as string | null,
}));
const ru = applyPriceList(rawRu, 'usd');

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: h.push, back: h.back }) }));
vi.mock('next/image', () => ({ default: (p: { alt: string }) => <img alt={p.alt} /> }));
vi.mock('@clerk/nextjs', () => ({ useAuth: () => ({ isLoaded: true, isSignedIn: true }) }));
vi.mock('@/hooks/useSubscription', () => ({
  useSubscription: () => ({ active: h.active, loading: h.loading, error: h.error, retry: h.retry }),
}));
vi.mock('@/contexts/OrganizationContext', () => ({
  useOrganization: () => ({ org: h.orgSlug ? { slug: h.orgSlug } : null }),
}));
vi.mock('@/components/wheel/WheelGame', () => ({ default: () => <div>wheel-game</div> }));

import WheelPage from '../wheel/page';

function renderPage() {
  render(
    <NextIntlClientProvider locale="ru" messages={ru}>
      <WheelPage />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  h.push.mockClear();
  h.back.mockClear();
  h.active = false;
  h.loading = false;
  h.error = false;
  h.retry.mockClear();
  h.orgSlug = null;
});
afterEach(cleanup);

describe('Wheel page for free users', () => {
  it('shows the plans in place instead of navigating away', () => {
    renderPage();
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.getByText('Крути колесо с Chesster Pro')).toBeTruthy();
    expect(screen.getByText('$199/год')).toBeTruthy();
    expect(screen.getByText('$19/мес.')).toBeTruthy();
    expect(screen.getByText('$5.99/нед.')).toBeTruthy();
    expect(screen.queryByText(/членство в школе/)).toBeNull();
    expect(h.push).not.toHaveBeenCalled();
  });

  it('keeps the real wheel page behind the sheet, not interactive', () => {
    renderPage();
    const behind = screen.getByTestId('wheel-behind-sheet');
    expect(behind.textContent).toContain('wheel-game');
    expect(behind.hasAttribute('inert')).toBe(true);
  });

  it('✕ closes the sheet by leaving the wheel', () => {
    renderPage();
    fireEvent.click(screen.getByLabelText('Закрыть'));
    expect(h.back.mock.calls.length + h.push.mock.calls.length).toBe(1);
    expect(h.push).not.toHaveBeenCalledWith('/upgrade/continue');
  });

  it('Escape and the backdrop close it too', () => {
    renderPage();
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.click(screen.getByTestId('plans-sheet-backdrop'));
    expect(h.back.mock.calls.length + h.push.mock.calls.length).toBe(2);
  });

  it('subscribers get the wheel itself', () => {
    h.active = true;
    renderPage();
    expect(screen.getByText('wheel-game')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('Wheel page on chess-empire.chesster.io', () => {
  beforeEach(() => {
    h.orgSlug = 'chess-empire';
  });

  it('free users get the wheel with no plans sheet', () => {
    renderPage();
    expect(screen.getByText('wheel-game')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByTestId('wheel-behind-sheet')).toBeNull();
    expect(h.push).not.toHaveBeenCalled();
  });

  it('does not wait on the subscription check, so the sheet cannot flash', () => {
    h.loading = true;
    renderPage();
    expect(screen.getByText('wheel-game')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('subscribers get the wheel too', () => {
    h.active = true;
    renderPage();
    expect(screen.getByText('wheel-game')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('other white-label orgs keep the plans sheet', () => {
    h.orgSlug = 'some-other-school';
    renderPage();
    expect(screen.getByRole('dialog')).toBeTruthy();
  });
});

describe('Wheel page when the subscription check failed', () => {
  it('shows "couldn\'t check / Try again" instead of the plans sheet', () => {
    h.error = true;
    renderPage();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByText('wheel-game')).toBeNull();
    fireEvent.click(screen.getByText('Попробовать снова'));
    expect(h.retry).toHaveBeenCalledTimes(1);
  });
});
