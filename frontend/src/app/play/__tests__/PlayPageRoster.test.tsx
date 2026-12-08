/**
 * @vitest-environment jsdom
 *
 * PlayPage resolves ?bot= against the active tenant roster: a coach deep link
 * works on Chess Empire, while unknown or cross-roster ids fall back to the
 * bot picker. Analytics carry the roster key.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React from 'react';
import { cleanup, render, fireEvent, act } from '@testing-library/react';

const { evaluatePositionMock, getMoveMock } = vi.hoisted(() => ({
  evaluatePositionMock: vi.fn(),
  getMoveMock: vi.fn(),
}));

vi.mock('next/font/google', () => ({
  Fredoka: () => ({ style: { fontFamily: 'Fredoka' }, variable: 'fredoka', className: 'fredoka' }),
  Nunito: () => ({ style: { fontFamily: 'Nunito' }, variable: 'nunito', className: 'nunito' }),
}));

vi.mock('next-intl', () => ({
  useTranslations: () => {
    const t = (k: string) => k;
    (t as any).has = () => false;
    return t;
  },
}));

const orgState = vi.hoisted(() => ({ slug: null as string | null }));
vi.mock('@/contexts/OrganizationContext', () => ({
  useOrganization: () => ({ org: orgState.slug ? { slug: orgState.slug } : null, isWhiteLabel: !!orgState.slug }),
}));

const trackMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/analytics/events', () => ({
  ANALYTICS_EVENTS: {
    PLAY_ENGINE_WAIT: 'play_engine_wait',
    BOT_GAME_STARTED: 'bot_game_started',
    BOT_GAME_FINISHED: 'bot_game_finished',
  },
  track: trackMock,
}));

vi.mock('@/hooks/useMaia', () => ({
  useMaia: () => ({
    status: 'ready',
    error: null,
    evaluatePosition: evaluatePositionMock,
    downloadModel: vi.fn(),
    usingServerFallback: false,
  }),
}));

vi.mock('@/hooks/useStockfishPlay', () => ({
  useStockfishPlay: () => ({ status: 'ready', error: null, getMove: getMoveMock }),
}));

vi.mock('@/components/play/BotGrid', async () => {
  const actual: any = await vi.importActual('@/data/bots');
  const bot = actual.getRosterBotById(actual.CHESSTER_ROSTER, 'luna-1100');
  return {
    default: ({ onSelectBot }: any) =>
      React.createElement(
        'button',
        { 'data-testid': 'pick-bot', onClick: () => onSelectBot(bot) },
        'pick',
      ),
  };
});

vi.mock('@/components/play/GameSetup', () => ({
  default: ({ onPlay, onColorChange }: any) =>
    React.createElement('div', { 'data-testid': 'setup-screen' }, [
      React.createElement('button', { key: 'p', 'data-testid': 'play', onClick: onPlay }, 'play'),
      React.createElement(
        'button',
        { key: 'b', 'data-testid': 'color-black', onClick: () => onColorChange('black') },
        'black',
      ),
    ]),
}));

vi.mock('@/components/play/GameHeader', () => ({ default: () => null }));

vi.mock('@/components/play/PlayFriendCard', () => ({ default: () => null }));

vi.mock('@/components/play/GameDock', () => ({
  default: ({ onNewGame, onResign }: any) =>
    React.createElement('div', null, [
      React.createElement('button', { key: 'n', 'data-testid': 'new-game', onClick: onNewGame }, 'new'),
      React.createElement('button', { key: 'r', 'data-testid': 'resign', onClick: onResign }, 'resign'),
    ]),
}));

vi.mock('@/components/chess/ChessgroundBoard', () => ({
  default: ({ onMove }: any) =>
    React.createElement(
      'button',
      { 'data-testid': 'board-move', onClick: () => onMove('e2', 'e4') },
      'move',
    ),
}));

import PlayPage from '../page';

const openAt = (search: string) => {
  window.history.replaceState(null, '', `/play${search}`);
  return render(<PlayPage />);
};

describe('PlayPage — roster-aware ?bot= restore', () => {
  beforeEach(() => {
    orgState.slug = null;
    trackMock.mockClear();
  });

  afterEach(() => cleanup());

  it('chess-empire: ?bot=ce-coach-03 restores setup for that coach', () => {
    orgState.slug = 'chess-empire';
    const { queryByTestId } = openAt('?phase=setup&bot=ce-coach-03');
    expect(queryByTestId('setup-screen')).not.toBeNull();
    expect(queryByTestId('pick-bot')).toBeNull();
    expect(window.location.search).toBe('?phase=setup&bot=ce-coach-03');
  });

  it('chess-empire: a Chesster bot deep link still works', () => {
    orgState.slug = 'chess-empire';
    const { queryByTestId } = openAt('?phase=setup&bot=luna-1100');
    expect(queryByTestId('setup-screen')).not.toBeNull();
  });

  it('chesster.io: a coach id (cross-roster) falls back to the bot picker', () => {
    const { queryByTestId } = openAt('?phase=playing&bot=ce-coach-03');
    expect(queryByTestId('setup-screen')).toBeNull();
    expect(queryByTestId('pick-bot')).not.toBeNull();
  });

  it('unknown bot id falls back to the bot picker on either roster', () => {
    for (const slug of [null, 'chess-empire']) {
      orgState.slug = slug;
      const { queryByTestId } = openAt('?phase=setup&bot=no-such-bot');
      expect(queryByTestId('setup-screen')).toBeNull();
      expect(queryByTestId('pick-bot')).not.toBeNull();
      cleanup();
    }
  });

  it('tags bot game analytics with the roster key', () => {
    orgState.slug = 'chess-empire';
    const { getByTestId } = openAt('?phase=setup&bot=ce-coach-03');
    act(() => { fireEvent.click(getByTestId('play')); });
    act(() => { fireEvent.click(getByTestId('resign')); });
    const started = trackMock.mock.calls.find((c) => c[0] === 'bot_game_started');
    const finished = trackMock.mock.calls.find((c) => c[0] === 'bot_game_finished');
    expect(started?.[1]).toMatchObject({ bot_id: 'ce-coach-03', roster: 'chess-empire' });
    expect(finished?.[1]).toMatchObject({ bot_id: 'ce-coach-03', roster: 'chess-empire' });
  });

  it('chesster.io games are tagged roster: chesster', () => {
    const { getByTestId } = openAt('');
    act(() => { fireEvent.click(getByTestId('pick-bot')); });
    act(() => { fireEvent.click(getByTestId('play')); });
    const started = trackMock.mock.calls.find((c) => c[0] === 'bot_game_started');
    expect(started?.[1]).toMatchObject({ bot_id: 'luna-1100', roster: 'chesster' });
  });

  it.each([
    ['ce-coach-06', { stockfish: 1450 }],
    ['ce-coach-01', { stockfish: 2400 }],
    ['ce-coach-08', { maia: 2600 }],
  ])('%s plays on its FIDE-calibrated engine', async (botId, want: { stockfish?: number; maia?: number }) => {
    vi.useFakeTimers();
    evaluatePositionMock.mockReset().mockResolvedValue({ policy: { e2e4: 1 } });
    getMoveMock.mockReset().mockResolvedValue('e2e4');
    orgState.slug = 'chess-empire';
    const { getByTestId } = openAt(`?phase=setup&bot=${botId}`);
    act(() => { fireEvent.click(getByTestId('color-black')); });
    act(() => { fireEvent.click(getByTestId('play')); });
    await act(async () => { vi.advanceTimersByTime(1000); });
    vi.useRealTimers();
    if (want.stockfish) {
      expect(getMoveMock).toHaveBeenCalledWith(expect.any(String), want.stockfish);
      expect(evaluatePositionMock).not.toHaveBeenCalled();
    } else {
      expect(evaluatePositionMock).toHaveBeenCalledWith(expect.any(String), want.maia, want.maia);
      expect(getMoveMock).not.toHaveBeenCalled();
    }
  });
});
