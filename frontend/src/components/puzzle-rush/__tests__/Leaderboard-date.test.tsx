/**
 * @vitest-environment jsdom
 *
 * Regression (tester, 2026-11-28): Puzzle Rush → Рейтинг → Личный showed the
 * run date as "11/24/2026" — formatted in the browser's language, not the app's.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';

import en from '../../../../messages/en.json';
import ru from '../../../../messages/ru.json';
import Leaderboard from '../Leaderboard';

const auth = () => ({ getToken: async () => 'jwt' });
const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () =>
    new Response(JSON.stringify({
      mode: '3min', period: 'daily', scope: 'personal', me: null,
      entries: [{ rank: 1, score: 17, run_id: 'r1', ended_at: '2026-11-24T10:00:00Z' }],
    }), { status: 200 }),
  );
  global.fetch = fetchMock as unknown as typeof fetch;
});
afterEach(() => cleanup());

function renderPersonal(locale: string, messages: Record<string, unknown>) {
  return render(
    <NextIntlClientProvider locale={locale} messages={messages}>
      <Leaderboard mode="3min" auth={auth} isGuest={false} userId="u1" signInHref="/sign-in" initialScope="personal" />
    </NextIntlClientProvider>,
  );
}

describe('Leaderboard personal run date', () => {
  it('uses day.month.year in the Russian app', async () => {
    renderPersonal('ru', ru);
    expect(await screen.findByText('24.11.2026')).toBeTruthy();
    expect(screen.queryByText('11/24/2026')).toBeNull();
  });

  it('uses month/day/year in the English app', async () => {
    renderPersonal('en', en);
    expect(await screen.findByText('11/24/2026')).toBeTruthy();
  });
});
