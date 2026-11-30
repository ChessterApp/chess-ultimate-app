/**
 * @vitest-environment jsdom
 *
 * A position the coach's server already holds is not saved back to it (29.11). The page saved every change of the
 * board's position 700 ms later — its own moves and the server's alike; the echo of the first of two positions in one
 * answer could arrive after the server had applied the second, and put the first back over it.
 */
import { describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';

import { useCoachBoard } from '@/hooks/useCoachBoard';
import type { BoardAction } from '@/types/coach';
import { positionAfter } from '../route-board-actions';

const TASK = '7k/8/6K1/8/8/8/B6B/8 w - - 0 1';
const OTHER = '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2';
const GAME = '1. e4 e5 2. Nf3 Nc6';
const puzzle: BoardAction = { type: 'set_puzzle', fen: TASK, solution: ['Be5#'], board_id: 'b' };

/** What the board hook shows after the same actions: `positionAfter` must say exactly that string. */
function shown(actions: BoardAction[]): string {
  const { result } = renderHook(() => useCoachBoard());
  act(() => result.current.applyBoardActions(actions));
  return result.current.fen;
}

describe('the position the server already holds', () => {
  it('a puzzle or a position the coach put up is that position', () => {
    expect(positionAfter([puzzle])).toBe(TASK);
    expect(positionAfter([{ type: 'set_fen', fen: OTHER, board_id: 'b' }])).toBe(OTHER);
  });

  it('of two positions in one answer it is the last', () => {
    const both: BoardAction[] = [puzzle, { type: 'set_fen', fen: OTHER, board_id: 'b' }];
    expect(positionAfter(both)).toBe(OTHER);
    expect(shown(both)).toBe(OTHER);
  });

  it('is the very string the board shows — a loaded game, a cleared board, a puzzle', () => {
    for (const actions of [[{ type: 'load_pgn', pgn: GAME }], [{ type: 'clear_board' }], [puzzle]] as BoardAction[][]) {
      expect(positionAfter(actions)).toBe(shown(actions));
    }
  });

  it('arrows and highlights set none', () => {
    expect(positionAfter([{ type: 'draw_arrows', arrows: [] }, { type: 'highlight_squares', squares: ['e4'] }])).toBeNull();
    expect(positionAfter([])).toBeNull();
  });

  it('a step through the loaded game, or a record that does not parse, is not told here', () => {
    expect(positionAfter([{ type: 'load_pgn', pgn: GAME }, { type: 'navigate', direction: 'prev' }])).toBeNull();
    expect(positionAfter([{ type: 'load_pgn', pgn: '1. Qh9' }])).toBeNull();
  });
});
