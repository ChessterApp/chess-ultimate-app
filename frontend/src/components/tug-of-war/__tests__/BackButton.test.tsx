/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const router = vi.hoisted(() => ({ back: vi.fn(), push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('next-intl', () => {
  const t = (k: string, v?: Record<string, unknown>) => (v ? `${k}:${JSON.stringify(v)}` : k);
  t.raw = () => [];
  return { useTranslations: () => t, useLocale: () => 'en' };
});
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
import { ChromeVisibilityProvider } from '@/components/ChromeVisibilityContext';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  router.back.mockReset();
  router.push.mockReset();
});

const back = () => screen.getByTestId('tug-back');

describe('Tug of War BackButton', () => {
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
  it('hides the app chrome in a match and confirms before leaving it for the lobby', async () => {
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
    const setChromeHidden = vi.fn();
    render(
      <ChromeVisibilityProvider value={{ setChromeHidden }}>
        <TugOfWarPage />
      </ChromeVisibilityProvider>,
    );
    // The lobby's way out is the shared header's back, not this button.
    expect(screen.queryByTestId('tug-back')).toBeNull();
    expect(setChromeHidden).toHaveBeenLastCalledWith(false);

    fireEvent.click(screen.getByRole('button', { name: 'start' }));
    await waitFor(() => expect(screen.getAllByTestId('tug-board')).toHaveLength(2));
    expect(setChromeHidden).toHaveBeenLastCalledWith(true);

    fireEvent.click(back());
    fireEvent.click(screen.getByRole('button', { name: 'leave' }));
    await waitFor(() => expect(screen.queryByTestId('tug-board')).toBeNull());
    expect(screen.getByRole('button', { name: 'start' })).toBeTruthy();
    expect(router.back).not.toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
  });
});
