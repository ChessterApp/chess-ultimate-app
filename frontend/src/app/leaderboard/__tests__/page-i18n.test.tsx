// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import ru from '../../../../messages/ru.json';

const query = vi.hoisted(() => ({ data: [] as unknown[], isLoading: false }));
vi.mock('@/lib/cache/useCachedQuery', () => ({ useQueryDef: () => query }));

import LeaderboardPage from '../page';

const ENGLISH = [
  'Leaderboard', 'All Leagues', 'Include provisional', 'No rated players yet',
  'League C', 'League B', 'League A', 'Master', 'Player', 'Rating', 'Games', 'Peak', 'Loading',
];

function renderRu() {
  return render(
    <NextIntlClientProvider locale="ru" messages={ru}>
      <LeaderboardPage />
    </NextIntlClientProvider>,
  );
}

function expectNoEnglish(container: HTMLElement) {
  const text = container.textContent ?? '';
  for (const english of ENGLISH) expect(text).not.toContain(english);
}

afterEach(() => {
  cleanup();
  query.data = [];
  query.isLoading = false;
});

describe('Leaderboard page i18n (RU)', () => {
  it('empty state: title, filters and empty message in Russian', () => {
    const { container } = renderRu();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Рейтинг игроков');
    expect(screen.getByRole('option', { name: 'Все лиги' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Мастер (2200+)' })).toBeTruthy();
    expect(screen.getByText('Показывать предварительный рейтинг')).toBeTruthy();
    expect(screen.getByText('Пока нет игроков с рейтингом.')).toBeTruthy();
    expectNoEnglish(container);
  });

  it('loading state in Russian', () => {
    query.isLoading = true;
    const { container } = renderRu();
    expect(screen.getByText('Загрузка…')).toBeTruthy();
    expectNoEnglish(container);
  });

  it('table headers and league badges in Russian', () => {
    query.data = [
      { user_id: 'u1', rating: 2250, league: 'Master', games_played: 40, is_provisional: false, peak_rating: 2300, player_name: 'Аня' },
      { user_id: 'u2', rating: 1500, league: 'B', games_played: 12, is_provisional: true, player_name: 'Боря' },
    ];
    const { container } = renderRu();
    for (const header of ['Игрок', 'Лига', 'Рейтинг', 'Партии', 'Лучший']) {
      expect(screen.getByRole('columnheader', { name: header })).toBeTruthy();
    }
    expect(screen.getAllByText('Мастер').length).toBeGreaterThan(0);
    expect(screen.getByText('Лига B')).toBeTruthy();
    expectNoEnglish(container);
  });
});
