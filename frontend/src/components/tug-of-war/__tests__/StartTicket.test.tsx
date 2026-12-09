/**
 * @vitest-environment jsdom
 *
 * Tug of War takes a start ticket per match for a signed-in player
 * (backend/api/game_tickets.py): the school plan's 4th game of the day is
 * refused in the lobby with "3/3 today".
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('next-intl', () => {
  const t = (k: string, v?: Record<string, unknown>) => (v ? `${k}:${JSON.stringify(v)}` : k);
  t.raw = () => [];
  return { useTranslations: () => t, useLocale: () => 'en' };
});
vi.mock('@/components/LanguageSwitcher', () => ({ default: () => null }));
vi.mock('@clerk/nextjs', () => ({ useAuth: () => ({ isSignedIn: true, getToken: async () => 'clerk-jwt' }) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ back: vi.fn(), push: vi.fn() }) }));
vi.mock('../TugBoard', () => ({ default: () => <div data-testid="tug-board" /> }));
vi.mock('../RopeScene', () => ({ default: () => null }));
vi.mock('../BotBoard', () => ({ default: () => <div data-testid="tug-bot-board" /> }));
vi.mock('@/lib/tug-of-war/sound', () => ({
  TugSound: class {
    win() {}
    setMuted() {}
    unlock() {
      return true;
    }
  },
  loadMuted: () => true,
  saveMuted: () => {},
}));
vi.mock('@/lib/tug-of-war/confetti', () => ({
  fireWinConfetti: async () => {},
  resetConfetti: async () => {},
}));
const trackMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/analytics/events', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/analytics/events')>()),
  track: trackMock,
}));

import TugOfWarPage from '@/app/games/(gated)/tug-of-war/page';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
  trackMock.mockReset();
});

const packPuzzle = (i: number) => ({
  id: `p${i}`,
  fen: 'rnbk1r2/ppppn3/6pB/b3P3/3P4/2P5/PP4PP/RN3RK1 w - - 0 15',
  moves: ['f1f8'],
  rating: 1100,
  themes: [],
});

function stubBackend(ticket: { status: number; body: unknown }) {
  const tickets: Array<{ body: unknown; auth: string | null }> = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/puzzles/start-ticket') {
        tickets.push({
          body: JSON.parse(String(init?.body)),
          auth: new Headers(init?.headers).get('Authorization'),
        });
        return new Response(JSON.stringify(ticket.body), { status: ticket.status });
      }
      return { ok: true, json: async () => ({ puzzles: Array.from({ length: 60 }, (_, i) => packPuzzle(i)) }) };
    }),
  );
  return tickets;
}

async function startExpertMatch() {
  render(<TugOfWarPage />);
  fireEvent.click(screen.getByRole('radio', { name: /mode.bot.title/ }));
  fireEvent.click(screen.getByTestId('zebra-expert'));
}

describe('Tug of War page — start ticket', () => {
  it('a granted ticket starts the match', async () => {
    const tickets = stubBackend({ status: 200, body: { allowed: true, plan: 'school', used: 1, limit: 3 } });
    await startExpertMatch();
    await waitFor(() => expect(screen.getByTestId('tug-bot-rank')).toBeTruthy());
    expect(tickets).toEqual([{ body: { game: 'tug_of_war' }, auth: 'Bearer clerk-jwt' }]);
    expect(screen.queryByTestId('tug-start-refused')).toBeNull();
  });

  it('the 4th game of the day is refused in the lobby with 3/3 today', async () => {
    stubBackend({
      status: 429,
      body: { error: 'daily_limit_reached', game: 'tug_of_war', used: 3, limit: 3, resets_at: '2026-12-09T19:00:00Z' },
    });
    await startExpertMatch();
    const banner = await screen.findByTestId('tug-start-refused');
    expect(banner.textContent).toBe('dailyLimit:{"used":3,"limit":3}');
    expect(screen.queryByTestId('tug-bot-rank')).toBeNull();
    expect(trackMock).not.toHaveBeenCalledWith('tug_of_war_started', expect.anything());
  });

  it('a paused membership is refused', async () => {
    stubBackend({ status: 403, body: { error: 'MEMBERSHIP_RESTRICTED', reason: 'frozen' } });
    await startExpertMatch();
    expect((await screen.findByTestId('tug-start-refused')).textContent).toBe('paused');
  });
});
