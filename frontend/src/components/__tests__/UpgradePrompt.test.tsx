// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import rawRu from '../../../messages/ru.json';
import { applyPriceList, type PriceListId } from '@/i18n/org-prices';

vi.hoisted(() => {
  process.env.NEXT_PUBLIC_WHOP_WEEKLY_PLAN = 'plan_week';
  process.env.NEXT_PUBLIC_WHOP_MONTHLY_PLAN = 'plan_month';
  process.env.NEXT_PUBLIC_WHOP_YEARLY_PLAN = 'plan_year';
});

const ru = applyPriceList(rawRu, 'usd');

const h = vi.hoisted(() => ({ push: vi.fn(), signedIn: true }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: h.push }) }));
vi.mock('next/image', () => ({ default: (p: { alt: string }) => <img alt={p.alt} /> }));
vi.mock('@clerk/nextjs', () => ({ useAuth: () => ({ isLoaded: true, isSignedIn: h.signedIn }) }));
vi.mock('@/hooks/useSubscription', () => ({ useSubscription: () => ({ active: false, loading: false }) }));

import UpgradePrompt from '../UpgradePrompt';

function clickViewPlans(list: PriceListId = 'usd') {
  render(
    <NextIntlClientProvider locale="ru" messages={applyPriceList(rawRu, list)}>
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
    expect(screen.getByText('$199/год')).toBeTruthy();
    expect(screen.queryByText(/приостановлено/)).toBeNull();
  });

  it.each([
    ['usd', '$19/мес.', '$19'],
    ['kzt', '9\u00a0800\u00a0₸/мес.', '9\u00a0800\u00a0₸'],
  ] as const)('%s: the WhatsApp message quotes the price shown for the chosen plan', async (list, shown, quoted) => {
    h.signedIn = true;
    Object.defineProperty(window, 'location', { value: { href: '', host: 'chesster.io' }, writable: true });
    clickViewPlans(list);
    expect(screen.getByText(shown, { normalizer: (s) => s })).toBeTruthy();
    fireEvent.click(screen.getByText('Месяц'));
    fireEvent.click(screen.getByText('Оформить'));
    await waitFor(() => expect(window.location.href).toContain('https://wa.me/'));
    expect(new URL(window.location.href).searchParams.get('text')).toBe(
      `Здравствуйте! Хочу оформить подписку Chesster (план: Месяц, ${quoted}).`,
    );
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

describe('UpgradePrompt over a feature (the coach paywall)', () => {
  function renderOverFeature() {
    h.signedIn = true;
    return render(
      <NextIntlClientProvider locale="ru" messages={ru}>
        <UpgradePrompt feature="ИИ шахматный тренер">
          <div data-testid="feature-behind">coach screen</div>
        </UpgradePrompt>
      </NextIntlClientProvider>,
    );
  }

  it('sits over the visible, dimmed feature — scoped to it, not the viewport, so the sidebar stays uncovered', () => {
    renderOverFeature();
    const behind = screen.getByTestId('feature-behind');
    expect(behind.parentElement!.hasAttribute('inert')).toBe(true);
    const overlay = screen.getByTestId('upgrade-prompt-overlay');
    // Inside the feature's own (relative) box, positioned absolutely within it:
    expect(screen.getByTestId('upgrade-prompt-feature').contains(overlay)).toBe(true);
    expect(screen.getByTestId('upgrade-prompt-feature').className).toContain('relative');
    expect(overlay.className).toMatch(/\babsolute\b/);
    expect(overlay.className).not.toMatch(/\bfixed\b/);
    // Below the app sidebar's z-20 layer (its collapse toggle pokes into the content).
    expect(overlay.className).toContain('z-10');
    expect(overlay.className).toContain('bg-black/60');
    expect(screen.getByText('Посмотреть планы')).toBeTruthy();
  });

  it('"Maybe later" closes back onto the feature instead of leaving the page', () => {
    const back = vi.spyOn(window.history, 'back').mockImplementation(() => {});
    renderOverFeature();
    fireEvent.click(screen.getByText('Может позже'));
    expect(back).not.toHaveBeenCalled();
    expect(screen.queryByTestId('upgrade-prompt-overlay')).toBeNull();
    const behind = screen.getByTestId('feature-behind');
    expect(behind.parentElement!.hasAttribute('inert')).toBe(false);
    back.mockRestore();
  });

  it('the unlock button reopens the paywall', () => {
    renderOverFeature();
    fireEvent.click(screen.getByText('Может позже'));
    fireEvent.click(screen.getByRole('button', { name: /Открыть полный доступ/ }));
    expect(screen.getByTestId('upgrade-prompt-overlay')).toBeTruthy();
  });

  it('without a feature it stays a full-screen prompt and "Maybe later" goes back', () => {
    const back = vi.spyOn(window.history, 'back').mockImplementation(() => {});
    render(
      <NextIntlClientProvider locale="ru" messages={ru}>
        <UpgradePrompt />
      </NextIntlClientProvider>,
    );
    expect(screen.getByTestId('upgrade-prompt-overlay').className).toMatch(/\bfixed\b/);
    fireEvent.click(screen.getByText('Может позже'));
    expect(back).toHaveBeenCalled();
    back.mockRestore();
  });
});
