/**
 * @vitest-environment jsdom
 *
 * QA 30.11: leaving an unfinished bot game (back arrow, browser Back, in-app
 * links, refresh) asks "Leave the game?" — not before the first move and not
 * once the game is over. Child components/engines are stubbed.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React from 'react';
import { cleanup, render, fireEvent, act, waitFor } from '@testing-library/react';


const { evaluatePositionMock, getMoveMock, setChromeHiddenMock, boardProps, dockProps } =
  vi.hoisted(() => ({
    evaluatePositionMock: vi.fn(),
    getMoveMock: vi.fn(),
    setChromeHiddenMock: vi.fn(),
    boardProps: {} as { fen?: string; orientation?: string; hintMove?: [string, string] },
    dockProps: {} as { canHint?: boolean; canTakeback?: boolean },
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

vi.mock('@/lib/analytics/events', () => ({
  ANALYTICS_EVENTS: { PLAY_ENGINE_WAIT: 'play_engine_wait' },
  track: vi.fn(),
}));

vi.mock('@/components/ChromeVisibilityContext', () => ({
  useChromeVisibility: () => ({ setChromeHidden: setChromeHiddenMock }),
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

vi.mock('@/components/play/PlayFriendCard', () => ({ default: () => null }));
vi.mock('@/components/play/GameEndModal', () => ({ default: () => null }));

// Dock stub exposes the feature handlers + availability flags.
vi.mock('@/components/play/GameDock', () => ({
  default: (props: any) => {
    dockProps.canHint = props.canHint;
    dockProps.canTakeback = props.canTakeback;
    return React.createElement('div', null, [
      React.createElement('button', { key: 'h', 'data-testid': 'hint', onClick: props.onHint }, 'hint'),
      React.createElement('button', { key: 't', 'data-testid': 'takeback', onClick: props.onTakeback }, 'takeback'),
      React.createElement('button', { key: 'f', 'data-testid': 'flip', onClick: props.onFlip }, 'flip'),
      React.createElement('button', { key: 'n', 'data-testid': 'new-game', onClick: props.onNewGame }, 'new'),
      React.createElement('button', { key: 'r', 'data-testid': 'resign', onClick: props.onResign }, 'resign'),
    ]);
  },
}));

// Board stub records the props PlayPage feeds it and can fire a player move.
vi.mock('@/components/chess/ChessgroundBoard', () => ({
  default: (props: any) => {
    boardProps.fen = props.fen;
    boardProps.orientation = props.orientation;
    boardProps.hintMove = props.hintMove;
    return React.createElement(
      'button',
      { 'data-testid': 'board-move', onClick: () => props.onMove('e2', 'e4') },
      'move',
    );
  },
}));

import PlayPage from '../page';

function startGame() {
  const utils = render(<PlayPage />);
  fireEvent.click(utils.getByTestId('pick-bot'));
  fireEvent.click(utils.getByTestId('play'));
  return utils;
}

describe('PlayPage — leaving an unfinished bot game asks first', () => {
  let backSpy: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    window.history.replaceState(null, '', '/play');
    backSpy = vi.spyOn(window.history, 'back').mockImplementation(() => {});
  });
  afterEach(() => {
    cleanup();
    backSpy.mockRestore();
    vi.useRealTimers();
  });

  it('does not ask before the first move', () => {
    const { getByTestId, queryByTestId } = startGame();
    fireEvent.click(getByTestId('play-back-button'));
    expect(queryByTestId('leave-game-dialog')).toBeNull();
    expect(backSpy).toHaveBeenCalled();
  });

  it('asks during an active game; Stay keeps you in the game', () => {
    const { getByTestId, queryByTestId, getByText } = startGame();
    fireEvent.click(getByTestId('board-move'));

    fireEvent.click(getByTestId('play-back-button'));
    expect(getByTestId('leave-game-dialog')).toBeTruthy();
    expect(getByText('Leave the game?')).toBeTruthy();
    expect(getByText('Your progress will be lost.')).toBeTruthy();
    expect(backSpy).not.toHaveBeenCalled();

    fireEvent.click(getByTestId('leave-game-stay'));
    expect(backSpy).not.toHaveBeenCalled();
    expect(getByTestId('game-screen')).toBeTruthy();
    expect(window.location.search).toBe('?phase=playing&bot=luna-1100');
    return waitFor(() => expect(queryByTestId('leave-game-dialog')).toBeNull());
  });

  it('Leave goes back', () => {
    const { getByTestId } = startGame();
    fireEvent.click(getByTestId('board-move'));
    fireEvent.click(getByTestId('play-back-button'));
    fireEvent.click(getByTestId('leave-game-leave'));
    expect(backSpy).toHaveBeenCalledTimes(1);
  });

  it('does not ask once the game is over', () => {
    const { getByTestId, queryByTestId } = startGame();
    fireEvent.click(getByTestId('board-move'));
    fireEvent.click(getByTestId('resign'));
    fireEvent.click(getByTestId('play-back-button'));
    expect(queryByTestId('leave-game-dialog')).toBeNull();
    expect(backSpy).toHaveBeenCalled();
  });

  it('guards refresh / tab close with beforeunload only while the game is active', () => {
    const { getByTestId } = startGame();
    const fire = () => {
      const e = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(e);
      return e.defaultPrevented;
    };
    expect(fire()).toBe(false);
    fireEvent.click(getByTestId('board-move'));
    expect(fire()).toBe(true);
    fireEvent.click(getByTestId('resign'));
    expect(fire()).toBe(false);
  });

  it('holds browser Back (popstate) and restores the game entry', () => {
    const { getByTestId } = startGame();
    fireEvent.click(getByTestId('board-move'));

    act(() => {
      window.history.replaceState(null, '', '/play?phase=setup&bot=luna-1100');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });

    expect(getByTestId('leave-game-dialog')).toBeTruthy();
    expect(getByTestId('game-screen')).toBeTruthy();
    expect(window.location.search).toBe('?phase=playing&bot=luna-1100');
  });

  it('holds in-app link clicks and replays them on Leave', () => {
    const { getByTestId } = startGame();
    fireEvent.click(getByTestId('board-move'));

    const link = document.createElement('a');
    link.href = '/puzzle';
    const navigated = vi.fn((e: Event) => e.preventDefault());
    link.addEventListener('click', navigated);
    document.body.appendChild(link);

    fireEvent.click(link);
    expect(navigated).not.toHaveBeenCalled();
    expect(getByTestId('leave-game-dialog')).toBeTruthy();

    fireEvent.click(getByTestId('leave-game-leave'));
    expect(navigated).toHaveBeenCalledTimes(1);
    link.remove();
  });
});
