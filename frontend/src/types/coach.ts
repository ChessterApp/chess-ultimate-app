/**
 * Coach types for the AI Chess Coach feature (board protocol + sessions)
 */

import { Key } from 'chessground/types';
import type { GameStateView } from '@/lib/coach/boards-api';
import type { ToolSummary } from '@/lib/coach/tool-summary';

// ─── Board Actions (matches Hermes board_protocol.py) ────────────────────

export interface SetFenAction {
  type: 'set_fen';
  fen: string;
}

export interface LoadPgnAction {
  type: 'load_pgn';
  pgn: string;
}

export interface SetPuzzleAction {
  type: 'set_puzzle';
  fen: string;
  solution: string[];
  /** Lichess puzzle id when the puzzle came from the puzzle database. */
  puzzle_id?: string;
  /** A warm-up puzzle's place in its set (Hermes, 18.11): «Задача 2 из 5» on the puzzle panel. */
  place?: { n: number; of: number };
}

export interface DrawArrowsAction {
  type: 'draw_arrows';
  arrows: Array<{ from: string; to: string; brush: string }>;
}

export interface HighlightSquaresAction {
  type: 'highlight_squares';
  squares: string[];
  color: string;
}

export interface NavigateAction {
  type: 'navigate';
  direction: 'first' | 'prev' | 'next' | 'last';
}

export interface FlipBoardAction {
  type: 'flip_board';
}

export interface ClearBoardAction {
  type: 'clear_board';
}

/** A game against the coach started or moved on (Hermes' start_game / make_game_move): its state. */
export interface GameAction {
  type: 'game';
  game: GameStateView;
}

/** The board shows another position of the game against the coach (an earlier ply, or the live one again when
 *  ply is null) — the game itself does not change (26.10). */
export interface GameViewAction {
  type: 'game_view';
  ply: number | null;
  fen?: string;
}

/** Every action may name the board (tab) it targets; absent = the active board. */
type Addressed = { board_id?: string };

export type BoardAction = Addressed &
  (
  | SetFenAction
  | LoadPgnAction
  | SetPuzzleAction
  | DrawArrowsAction
  | HighlightSquaresAction
  | NavigateAction
  | FlipBoardAction
  | ClearBoardAction
  | GameAction
  | GameViewAction
  );

// ─── Game Results (from TWIC search) ─────────────────────────────────────

export interface GameResult {
  /** TWIC row id (number) or a saved-game uuid / import index (string). */
  id: number | string;
  white_name: string;
  black_name: string;
  result: string;
  date: string;
  eco: string;
  opening: string;
  event: string;
  white_elo: number | null;
  black_elo: number | null;
  /**
   * Where the game comes from. Absent or 'twic' → the PGN is fetched from the
   * master database; 'user' / 'lichess' / 'chesscom' → the card carries `pgn`.
   */
  source?: 'twic' | 'user' | 'lichess' | 'chesscom' | string;
  pgn?: string;
}

// ─── Coach Response ──────────────────────────────────────────────────────

export interface CoachResponse {
  message: string;
  board_actions: BoardAction[];
}

// ─── Coach Session ───────────────────────────────────────────────────────

export interface CoachSession {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messageCount: number;
}

// ─── Coach Message ───────────────────────────────────────────────────────

export interface CoachMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  fen?: string;
  timestamp: Date;
  boardActions?: BoardAction[];
  gameResults?: GameResult[];
  /**
   * Turn correlation id for a COMPLETED assistant answer — arrives on the final
   * SSE frame. Used to attach 👍/👎 feedback; absent while streaming.
   */
  turnId?: string;
  /** Typed tool summaries of the turn (the rich cards), in arrival order. */
  summaries?: ToolSummary[];
  /**
   * A two-part answer: the quick reaction, shown as its own line above
   * `content` (the full answer). `stage` is where the stream is now.
   */
  quick?: string;
  stage?: 'quick' | 'answer';
}

// ─── Puzzle State ────────────────────────────────────────────────────────

export interface PuzzleState {
  fen: string;
  solution: string[];
  /** Moves of the solution on the board — the student's and the opponent's replies (useCoachBoard.playPuzzleReply). */
  currentMoveIndex: number;
  solved: boolean;
  /** A warm-up puzzle's place in its set: «Задача 2 из 5» on the panel (tester, 18.11). */
  place?: { n: number; of: number };
  /**
   * Which `set_puzzle` put it up — a count of them. The same position sent again is a puzzle put up again: the
   * panel starts over with it (tester 28.11: the board went back to the start while the panel still said «Задача
   * решена»).
   */
  epoch?: number;
}

// ─── Coach Board State ───────────────────────────────────────────────────

export interface CoachBoardState {
  fen: string;
  pgn: string;
  moveIndex: number;
  arrows: Array<{ from: Key; to: Key; brush: string }>;
  highlights: Key[];
  orientation: 'white' | 'black';
  puzzleMode: boolean;
  puzzleState: PuzzleState | null;
}
