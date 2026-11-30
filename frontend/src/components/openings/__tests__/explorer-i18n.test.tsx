// @vitest-environment jsdom
//
// The explorer renders in the active locale: Russian headers, plurals and
// locale-formatted counts instead of hard-coded English.
import { describe, it, expect, afterEach } from 'vitest';
import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import ru from '../../../../messages/ru.json';
import kz from '../../../../messages/kz.json';
import MoveTree from '../MoveTree';
import EmptyState from '../EmptyState';
import PositionSummary from '../PositionSummary';
import SourceBadge from '../SourceBadge';
import type { MoveCandidate } from '@/hooks/useMasterGames';

afterEach(cleanup);

const move = (san: string, count: number): MoveCandidate => ({
  uci: san, san, count, percentage: 10, white_wins: 1, draws: 1, black_wins: 1,
  avg_elo: 2500, avg_year: 2010, score: '', winrate: '',
});
const MOVES = ['e4', 'd4', 'c4', 'Nf3', 'g3', 'b3', 'f4'].map((s) => move(s, 12345));

function renderIn(locale: 'ru' | 'kz', ui: React.ReactElement) {
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === 'ru' ? ru : kz}>{ui}</NextIntlClientProvider>,
  );
}

describe('explorer i18n', () => {
  it('renders MoveTree headers, "+N more" and counts in Russian', () => {
    renderIn('ru', <MoveTree moves={MOVES} totalGames={0} loading={false} onMoveClick={() => {}} />);
    // the active sort column carries a ▾ suffix
    for (const h of ['Ход', 'Партии', 'Счёт', 'Ср. Эло', 'Ср. год']) expect(screen.getByText(new RegExp(`^${h}`))).toBeTruthy();
    expect(screen.getByText('Ещё 2 ▾')).toBeTruthy();
    // ru groups thousands with a (narrow) no-break space, not a comma
    expect(screen.getAllByText(/^12\s345$/).length).toBe(5);
  });

  it('pluralises game counts per Russian rules', () => {
    const { rerender } = renderIn('ru', <PositionSummary ecoCode="B90" openingName={null} totalGames={1} moves={[]} />);
    expect(screen.getByText('1 партия')).toBeTruthy();
    const at = (n: number) => (
      <NextIntlClientProvider locale="ru" messages={ru}>
        <PositionSummary ecoCode="B90" openingName={null} totalGames={n} moves={[]} />
      </NextIntlClientProvider>
    );
    rerender(at(3));
    expect(screen.getByText('3 партии')).toBeTruthy();
    rerender(at(5));
    expect(screen.getByText('5 партий')).toBeTruthy();
  });

  it('translates empty states and source badges in Kazakh', () => {
    renderIn('kz', <><EmptyState type="no-games" /><SourceBadge source="twic" /><SourceBadge source="lichess" /></>);
    expect(screen.getByText('Бұл позицияда ойындар табылмады')).toBeTruthy();
    expect(screen.getByText('Шеберлер ойындары')).toBeTruthy();
    expect(screen.getByText('Lichess')).toBeTruthy();
  });
});
