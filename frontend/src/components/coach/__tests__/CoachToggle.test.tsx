// @vitest-environment jsdom
/**
 * CoachToggle only says "upgrade" for a real "no plan" answer: while the
 * subscription is being checked, or when the check failed, it is just
 * unavailable.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import en from '../../../../messages/en.json';

const h = vi.hoisted(() => ({
  sub: { active: false, loading: false } as { active: boolean; loading: boolean; error?: boolean },
}));
vi.mock('@/hooks/useSubscription', () => ({ useSubscription: () => h.sub }));
vi.mock('next/link', () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a>,
}));

import CoachToggle from '../CoachToggle';

function renderToggle() {
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <CoachToggle isCoachMode={false} onToggle={() => {}} />
    </NextIntlClientProvider>,
  );
}

const tooltip = (en as { coach: { upgradeTooltip: string } }).coach.upgradeTooltip;

beforeEach(() => {
  h.sub = { active: false, loading: false };
});
afterEach(cleanup);

describe('CoachToggle', () => {
  it('a genuine free user sees the upgrade hint', () => {
    renderToggle();
    expect(screen.getByText(tooltip)).toBeTruthy();
  });

  it.each([
    ['checking', { active: false, loading: true }],
    ['check failed', { active: false, loading: false, error: true }],
  ])('%s: disabled, no upgrade hint', (_label, sub) => {
    h.sub = sub;
    renderToggle();
    expect(screen.queryByText(tooltip)).toBeNull();
    expect((screen.getByRole('button') as HTMLButtonElement).disabled).toBe(true);
  });

  it('a subscriber gets the working toggle', () => {
    h.sub = { active: true, loading: false };
    renderToggle();
    expect((screen.getByRole('button') as HTMLButtonElement).disabled).toBe(false);
  });
});
