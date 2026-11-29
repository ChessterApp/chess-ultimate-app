/**
 * Routes a turn's board actions: to the study board, to a game tab (by
 * board_id), or to the game against the coach. Pure, so the page stays a thin
 * host and the routing is testable.
 */
import { Chess } from 'chess.js';
import type { BoardAction } from '@/types/coach';
import type { GameStateView } from './boards-api';

/** What a game tab shows besides its position: the coach's arrows and highlights. */
export interface ViewerAnnotations {
  arrows: Array<{ from: string; to: string; brush: string }>;
  highlights: string[];
}

export const EMPTY_ANNOTATIONS: ViewerAnnotations = { arrows: [], highlights: [] };

export interface RoutedBoardActions {
  /** The last game state the coach sent (start_game / make_game_move). */
  game: GameStateView | null;
  /** Actions for the study board. */
  study: BoardAction[];
  /** Actions addressed to a game tab that the tab handles itself, by board id. */
  tabs: Record<string, BoardAction[]>;
  /** The tab the coach last acted on (shown to the student), if any. */
  focusTab: string | null;
}

/** Actions a game tab applies itself; anything else changes the position, which the study board shows. */
const TAB_ACTIONS = new Set<BoardAction['type']>(['navigate', 'draw_arrows', 'highlight_squares']);

export function routeBoardActions(actions: BoardAction[], tabIds: readonly string[]): RoutedBoardActions {
  const out: RoutedBoardActions = { game: null, study: [], tabs: {}, focusTab: null };
  for (const action of actions) {
    if (action.type === 'game') {
      out.game = action.game;
      continue;
    }
    const tab = action.board_id && tabIds.includes(action.board_id) ? action.board_id : null;
    if (tab && TAB_ACTIONS.has(action.type)) {
      (out.tabs[tab] ??= []).push(action);
      out.focusTab = tab;
    } else {
      out.study.push(action);
    }
  }
  return out;
}

export interface ViewerState {
  /** Move index, -1 = the start position. */
  index: number;
  annotations: ViewerAnnotations;
}

/**
 * Apply a tab's actions to its viewer state; `lastIndex` = the game's last move
 * index. The coach's own navigation keeps its arrows (it often moves, then
 * draws); the student stepping through the game clears them (see the page).
 */
export function applyTabActions(state: ViewerState, actions: BoardAction[], lastIndex: number): ViewerState {
  let { index, annotations } = state;
  for (const a of actions) {
    if (a.type === 'navigate') {
      index =
        a.direction === 'first' ? -1
        : a.direction === 'last' ? lastIndex
        : a.direction === 'prev' ? Math.max(-1, index - 1)
        : Math.min(lastIndex, index + 1);
    } else if (a.type === 'draw_arrows') {
      annotations = { ...annotations, arrows: a.arrows };
    } else if (a.type === 'highlight_squares') {
      annotations = { ...annotations, highlights: a.squares };
    }
  }
  return { index, annotations };
}

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/**
 * The position the study board shows after *actions* — the one the coach's server already holds: an action of the
 * coach's it has applied to its own board, a pasted game or position the page saves there itself. Null when they set
 * no position, or one that cannot be told here (a step through the loaded game, a record that does not parse).
 *
 * The page saved every change of the board's position 700 ms later, its own moves and the server's alike — an echo of
 * what the server had just set. Two positions in one answer, the second applied on the server before the echo of the
 * first arrived, and the echo put the first back over it: a puzzle became a plain position (found 29.11, docs/adr/0006).
 * The page now takes this position as saved (useCoachBoard's own start and replay, so the strings are the same).
 */
export function positionAfter(actions: BoardAction[]): string | null {
  let fen: string | null = null;
  for (const action of actions) {
    if (action.type === 'set_fen' || action.type === 'set_puzzle') fen = action.fen;
    else if (action.type === 'clear_board') fen = START_FEN;
    else if (action.type === 'navigate') fen = null;
    else if (action.type === 'load_pgn') {
      try {
        const game = new Chess();
        game.loadPgn(action.pgn);
        const replay = new Chess();
        for (const san of game.history()) replay.move(san);
        fen = replay.fen();
      } catch {
        fen = null;
      }
    }
  }
  return fen;
}
