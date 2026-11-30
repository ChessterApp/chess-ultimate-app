// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import ru from '../../../messages/ru.json';

const h = vi.hoisted(() => ({ push: vi.fn(), signedIn: true }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: h.push }) }));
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
  it('sends signed-in users to the plan picker', () => {
    h.signedIn = true;
    clickViewPlans();
    expect(h.push).toHaveBeenCalledWith('/upgrade/continue');
  });

  it('sends signed-out users to onboarding', () => {
    h.signedIn = false;
    clickViewPlans();
    expect(h.push).toHaveBeenCalledWith('/onboarding');
  });
});
