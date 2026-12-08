/**
 * Game-against-the-coach helpers: strengths offered, their names, move
 * verdict badges and rematch options.
 */
import type { GameCommentMode, GameStateView } from './boards-api';

/** Opponent strengths offered at setup (Stockfish Elo). */
export const GAME_STRENGTHS = [600, 800, 1000, 1200, 1500, 1800, 2000, 2200, 2500];

export interface GameStartOptions {
  color: 'white' | 'black' | 'random';
  elo: number;
  comment_mode: GameCommentMode;
  /** The position the game starts from (a rematch of a game from a set position); absent: the initial one. */
  start_fen?: string;
}

export type EloLevel = 'novice' | 'amateur' | 'club' | 'expert' | 'master';

/** The named level of an engine strength (an i18n key suffix). */
export function eloLevel(elo: number): EloLevel {
  if (elo < 1000) return 'novice';
  if (elo < 1500) return 'amateur';
  if (elo < 1800) return 'club';
  if (elo < 2200) return 'expert';
  return 'master';
}

/** Index of the offered strength nearest to `elo`. */
export function nearestStrengthIndex(elo: number): number {
  let best = 0;
  GAME_STRENGTHS.forEach((s, i) => {
    if (Math.abs(s - elo) < Math.abs(GAME_STRENGTHS[best] - elo)) best = i;
  });
  return best;
}

export type VerdictKind = 'blunder' | 'mistake' | 'inaccuracy' | 'good' | 'brilliant' | 'best';

export const VERDICT_SYMBOL: Record<VerdictKind, string> = {
  blunder: '??',
  mistake: '?',
  inaccuracy: '?!',
  good: '!',
  brilliant: '!!',
  best: '★',
};

export interface MoveVerdict {
  kind: VerdictKind;
  /** The square the move landed on: where the badge goes. */
  square: string;
  san: string;
  best: string | null;
}

/** The badge for the student's last move, or null when it was an ordinary good move. */
export function moveVerdict(student: GameStateView['student']): MoveVerdict | null {
  if (!student) return null;
  const square = student.uci.slice(2, 4);
  const base = { square, san: student.san, best: student.best };
  if (student.verdict !== 'ok') return { kind: student.verdict, ...base };
  if (student.best && student.best === student.san) return { kind: 'best', ...base };
  return null;
}

/**
 * «Реванш»: the settings of the last start, else what the finished game shows. A game that began from a set
 * position («давай сыграем с этой позиции») is played again from that position, with the side and the strength
 * it had — the chat started it, so the last start's settings are another game's (tester 08.12: the rematch of
 * «король и пешка — король» began from the initial position). An ordinary game never takes a position from the
 * settings of an earlier rematch.
 */
export function rematchOptions(game: GameStateView, last: GameStartOptions | null): GameStartOptions {
  const shown = { color: game.student_color, elo: game.engine_elo, comment_mode: game.comment_mode };
  if (game.start_fen) return { ...shown, start_fen: game.start_fen };
  if (!last) return shown;
  return { color: last.color, elo: last.elo, comment_mode: last.comment_mode };
}

/**
 * The game's moves no longer continue what was on the board: a move taken back, the game cut to an earlier ply or
 * turned onto a side line. What the coach said of the moves that went — its remark over the board, the last move's
 * badge — is then about a position the board no longer shows («Белый ферзь на c5 атакует…» with the queen back on
 * d4 after «Вернуть», tester 25.11).
 */
export function movesWentBack(previous: readonly string[], next: readonly string[]): boolean {
  if (next.length < previous.length) return true;
  return previous.some((san, i) => next[i] !== san);
}

/** The coach's whole remark for the play bubble: no markdown, every sentence, capped at a word. */
export function coachRemark(markdown: string, max = 600): string {
  const plain = markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_`#>|]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (plain.length <= max) return plain;
  const cut = plain.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > max / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}
