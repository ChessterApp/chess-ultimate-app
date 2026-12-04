// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import ru from '../../../messages/ru.json';

vi.hoisted(() => {
  process.env.NEXT_PUBLIC_WHOP_WEEKLY_PLAN = 'plan_week';
  process.env.NEXT_PUBLIC_WHOP_MONTHLY_PLAN = 'plan_month';
  process.env.NEXT_PUBLIC_WHOP_YEARLY_PLAN = 'plan_year';
});

const h = vi.hoisted(() => ({ push: vi.fn(), signedIn: true }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: h.push }) }));
vi.mock('next/image', () => ({ default: (p: { alt: string }) => <img alt={p.alt} /> }));
vi.mock('@clerk/nextjs', () => ({ useAuth: () => ({ isLoaded: true, isSignedIn: h.signedIn }) }));
vi.mock('@/hooks/useSubscription', () => ({ useSubscription: () => ({ active: false, loading: false }) }));

import UpgradePrompt from '../UpgradePrompt';

function clickViewPlans() {
  render(
    <NextIntlClientProvider locale="ru" messages={ru}>
      <UpgradePrompt />
    </NextIntlClientProvider>,
  );
  fireEvent.click(screen.getByText('Посмотреть планы'));
}

beforeEach(() => h.push.mockClear());
afterEach(cleanup);

describe('UpgradePrompt "View plans"', () => {
  it('opens the plans in place for signed-in users instead of /upgrade/continue', () => {
    h.signedIn = true;
    clickViewPlans();
    expect(h.push).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.getByText('$49.90/год')).toBeTruthy();
    expect(screen.queryByText(/приостановлено/)).toBeNull();
  });

  it('closing the plans sheet returns to the prompt', () => {
    h.signedIn = true;
    clickViewPlans();
    fireEvent.click(screen.getByTestId('plans-sheet-backdrop'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('Посмотреть планы')).toBeTruthy();
  });

  it('sends signed-out users to onboarding', () => {
    h.signedIn = false;
    clickViewPlans();
    expect(h.push).toHaveBeenCalledWith('/onboarding');
  });
});
