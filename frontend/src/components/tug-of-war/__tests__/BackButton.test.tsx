/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const router = vi.hoisted(() => ({ back: vi.fn(), push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('next-intl', () => {
  const t = (k: string, v?: Record<string, unknown>) => (v ? `${k}:${JSON.stringify(v)}` : k);
  t.raw = () => [];
  return { useTranslations: () => t, useLocale: () => 'en' };
});
vi.mock('@/components/LanguageSwitcher', () => ({ default: () => null }));
vi.mock('@clerk/nextjs', () => ({ useAuth: () => ({ isSignedIn: false, getToken: async () => null }) }));
vi.mock('../TugBoard', () => ({ default: () => <div data-testid="tug-board" /> }));
vi.mock('../RopeScene', () => ({ default: () => null }));
vi.mock('../BotBoard', () => ({ default: () => null }));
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
vi.mock('@/lib/analytics/events', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/analytics/events')>()),
  track: vi.fn(),
}));

import BackButton from '../BackButton';
import TugOfWarPage from '@/app/games/(gated)/tug-of-war/page';

let historyLength = 1;
beforeEach(() => {
  historyLength = 1;
  vi.spyOn(window.history, 'length', 'get').mockImplementation(() => historyLength);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  router.back.mockReset();
  router.push.mockReset();
});

const back = () => screen.getByTestId('tug-back');

describe('Tug of War BackButton', () => {
  it('goes back in history outside a match', () => {
    historyLength = 3;
    render(<BackButton />);
    fireEvent.click(back());
    expect(router.back).toHaveBeenCalledTimes(1);
    expect(router.push).not.toHaveBeenCalled();
    expect(screen.queryByTestId('tug-leave-dialog')).toBeNull();
  });

  it('falls back to the games list when there is no history', () => {
    render(<BackButton />);
    fireEvent.click(back());
    expect(router.push).toHaveBeenCalledWith('/games');
    expect(router.back).not.toHaveBeenCalled();
  });

  it('asks before leaving a match: Stay keeps playing, Leave leaves', () => {
    const onBack = vi.fn();
    render(<BackButton confirm onBack={onBack} />);

    fireEvent.click(back());
    expect(screen.getByRole('alertdialog').textContent).toContain('confirmTitle');
    fireEvent.click(screen.getByRole('button', { name: 'stay' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(onBack).not.toHaveBeenCalled();

    fireEvent.click(back());
    fireEvent.click(screen.getByRole('button', { name: 'leave' }));
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('closes the dialog on Escape', () => {
    render(<BackButton confirm onBack={vi.fn()} />);
    fireEvent.click(back());
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });
});

describe('Tug of War page — Back', () => {
  it('shows Back in the lobby and confirms before leaving a match for the lobby', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          puzzles: Array.from({ length: 60 }, (_, i) => ({
            id: `p${i}`,
            fen: 'rnbk1r2/ppppn3/6pB/b3P3/3P4/2P5/PP4PP/RN3RK1 w - - 0 15',
            moves: ['f1f8'],
            rating: 900,
            themes: [],
          })),
        }),
      })),
    );
    render(<TugOfWarPage />);
    expect(back()).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'start' }));
    await waitFor(() => expect(screen.getAllByTestId('tug-board')).toHaveLength(2));

    fireEvent.click(back());
    fireEvent.click(screen.getByRole('button', { name: 'leave' }));
    await waitFor(() => expect(screen.queryByTestId('tug-board')).toBeNull());
    expect(screen.getByRole('button', { name: 'start' })).toBeTruthy();
    expect(router.back).not.toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
  });
});
