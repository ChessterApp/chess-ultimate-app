/**
 * What the coach's screen shows, told to the coach server with every question (29.11, docs/adr/0006).
 *
 * The mode — a puzzle being solved, a game, its review — was the page's own and never left it. The server read where
 * the student was off the board's position, and the position does not say: the puzzle panel closed with ✕ leaves the
 * pieces where they were, so for the server the puzzle was still being solved, and «дальше» skipped it instead of
 * bringing it back (tester 28.11). The page now says what it shows; the server checks its own record of tasks against
 * it (hermes/src/tasks.reconcile). A server older than this ignores the field.
 */
import type { CoachMode } from './coach-mode';

export interface ScreenEcho {
  mode: CoachMode;
  /** The puzzle on the panel: its starting position, the moves of the solution on the board, whether it is solved. */
  puzzle?: { fen: string; solved: boolean; step: number };
}

const MODES: readonly CoachMode[] = ['explore', 'play', 'puzzle', 'moments', 'viewer'];

interface ShownPuzzle {
  fen: string;
  solved: boolean;
  currentMoveIndex: number;
}

/** The echo for a question sent now: the shown mode, and the puzzle when its panel is what the student sees. */
export function screenEcho(mode: CoachMode, puzzle: ShownPuzzle | null | undefined): ScreenEcho {
  if (mode !== 'puzzle' || !puzzle) return { mode: mode === 'puzzle' ? 'explore' : mode };
  return { mode, puzzle: { fen: puzzle.fen, solved: puzzle.solved, step: puzzle.currentMoveIndex } };
}

/** The echo as the site's proxy passes it on: the known fields only, within bounds; undefined for anything else. */
export function readScreenEcho(raw: unknown): ScreenEcho | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const { mode, puzzle } = raw as { mode?: unknown; puzzle?: unknown };
  if (typeof mode !== 'string' || !MODES.includes(mode as CoachMode)) return undefined;
  const out: ScreenEcho = { mode: mode as CoachMode };
  if (mode === 'puzzle' && puzzle && typeof puzzle === 'object') {
    const { fen, solved, step } = puzzle as { fen?: unknown; solved?: unknown; step?: unknown };
    if (typeof fen === 'string' && fen.length > 0 && fen.length <= 100) {
      out.puzzle = {
        fen,
        solved: solved === true,
        step: typeof step === 'number' && Number.isFinite(step) ? Math.max(0, Math.min(400, Math.floor(step))) : 0,
      };
    }
  }
  return out;
}
