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
import ru from '../../../../messages/ru.json';

vi.hoisted(() => {
  process.env.NEXT_PUBLIC_WHOP_WEEKLY_PLAN = 'plan_week';
  process.env.NEXT_PUBLIC_WHOP_MONTHLY_PLAN = 'plan_month';
  process.env.NEXT_PUBLIC_WHOP_YEARLY_PLAN = 'plan_year';
});

const h = vi.hoisted(() => ({ push: vi.fn(), back: vi.fn(), active: false }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: h.push, back: h.back }) }));
vi.mock('next/image', () => ({ default: (p: { alt: string }) => <img alt={p.alt} /> }));
vi.mock('@clerk/nextjs', () => ({ useAuth: () => ({ isLoaded: true, isSignedIn: true }) }));
vi.mock('@/hooks/useSubscription', () => ({
  useSubscription: () => ({ active: h.active, loading: false }),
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
});
afterEach(cleanup);

describe('Wheel page for free users', () => {
  it('shows the plans in place instead of navigating away', () => {
    renderPage();
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.getByText('Крути колесо с Chesster Pro')).toBeTruthy();
    expect(screen.getByText('$49.90/год')).toBeTruthy();
    expect(screen.getByText('$9.90/мес.')).toBeTruthy();
    expect(screen.getByText('$5.90/нед.')).toBeTruthy();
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
