/**
 * @vitest-environment jsdom
 */
// A game against the coach from a set position (tester 04.12: «давай сыграем с этой позиции» on a pasted endgame
// began from the initial position). The game view carries start_fen and its PGN a FEN header: the board loads it,
// the notation numbers its moves as that position does, the position after it is the game's.
import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { renderHook, act, render, screen, cleanup } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';

import en from '../../../../messages/en.json';
import GameNotation from '@/components/coach/GameNotation';
import { useCoachBoard } from '@/hooks/useCoachBoard';
import { gamePlyBase, gameStartBoard } from '../game-origin';
import { gameViewFromBoard } from '../game-restore';
import type { BoardRecord } from '../boards-api';
import { positionAfter } from '../route-board-actions';
import { ownGamePosition } from '../voice-game';

const ENDGAME = '4k3/P7/8/8/8/8/8/4K3 w - - 0 1';
const ENDGAME_BLACK = '4k3/P7/8/8/8/8/8/4K3 b - - 0 1';
const LATER = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3';
const pgnFrom = (fen: string, moves: string) => `[Event "Game with the coach"]\n[SetUp "1"]\n[FEN "${fen}"]\n\n${moves} *`;

afterEach(cleanup);

describe('game-origin', () => {
  it('counts the half-moves before the game the way its position numbers them', () => {
    expect(gamePlyBase(null)).toBe(0);
    expect(gamePlyBase(ENDGAME)).toBe(0);
    expect(gamePlyBase(ENDGAME_BLACK)).toBe(1);
    expect(gamePlyBase(LATER)).toBe(4);
  });

  it('starts a replay from the game start', () => {
    expect(gameStartBoard(ENDGAME).fen()).toBe(ENDGAME);
    expect(gameStartBoard(undefined).fen()).toBe('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
    expect(gameStartBoard('not a fen').history()).toEqual([]);
  });

  it('the position after a PGN with a FEN header is the game\'s last position', () => {
    const fen = positionAfter([{ type: 'load_pgn', pgn: pgnFrom(ENDGAME, '1. a8=Q+') }]);
    expect(fen?.split(' ')[0]).toBe('Q3k3/8/8/8/8/8/8/4K3');
  });

  it('the voice reads the game\'s own positions from where it began', () => {
    const view = { fen: 'Q3k3/8/8/8/8/8/8/4K3 b - - 0 1', moves: ['a8=Q+'], start_fen: ENDGAME };
    expect(ownGamePosition(view, ENDGAME)).toBe(true);
  });
});

describe('the coach board loads a game from a position', () => {
  it('keeps every position of it, from the start position on', () => {
    const { result } = renderHook(() => useCoachBoard());
    act(() => result.current.applyBoardAction({ type: 'load_pgn', pgn: pgnFrom(ENDGAME, '1. a8=Q+ Kd7') }));
    expect(result.current.fens).toHaveLength(3);
    expect(result.current.fens[0]).toBe(ENDGAME);
    expect(result.current.fen.split(' ')[0]).toBe('Q7/3k4/8/8/8/8/8/4K3');
  });

  it('a game from a position with no moves yet shows that position', () => {
    const { result } = renderHook(() => useCoachBoard());
    act(() => result.current.applyBoardAction({ type: 'load_pgn', pgn: pgnFrom(LATER, '') }));
    expect(result.current.fen).toBe(LATER);
  });
});

describe('the notation numbers a game from a position as the position does', () => {
  const show = (moves: string[], plyBase: number) => render(
    <NextIntlClientProvider locale="en" messages={en as Record<string, unknown>}>
      <GameNotation moves={moves} plyBase={plyBase} currentIndex={null} onJump={() => {}} onJumpVariation={() => {}} />
    </NextIntlClientProvider>,
  );

  it('«3.Bb5 a6» for a game from move 3', () => {
    show(['Bb5', 'a6'], 4);
    expect(screen.getByTestId('game-notation').textContent).toContain('3.Bb5a6');
  });

  it('«1…Kd7 2.Kd2» when Black moves first', () => {
    show(['Kd7', 'Kd2'], 1);
    const text = screen.getByTestId('game-notation').textContent ?? '';
    expect(text).toContain('1…Kd7');
    expect(text).toContain('2.Kd2');
  });
});

describe('a game from a position restored from its board record', () => {
  it('keeps where it began and reads whose move it is from the position', () => {
    const record = {
      id: 'g1', kind: 'game', fen: ENDGAME_BLACK, pgn: pgnFrom(ENDGAME_BLACK, ''),
      game_state: { status: 'playing', student_color: 'black', moves: [], start_fen: ENDGAME_BLACK },
    } as unknown as BoardRecord;
    const view = gameViewFromBoard(record);
    expect(view?.start_fen).toBe(ENDGAME_BLACK);
    expect(view?.student_to_move).toBe(true);  // Black to move at the start, the student plays Black
  });
});
