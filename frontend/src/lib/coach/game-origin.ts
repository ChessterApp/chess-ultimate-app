/**
 * Where a game against the coach began. «Давай сыграем с этой позиции» starts the game from the position on the board
 * (tester 04.12: a pasted endgame, the game began from the initial position); the game view then carries `start_fen`
 * and its PGN a FEN header. Everything that replays the game's moves or numbers them reads the start here.
 */
import { Chess } from 'chess.js';

/** A board at the game's start: the start position when it has one, else the initial position. */
export function gameStartBoard(startFen?: string | null): Chess {
  if (startFen) {
    try {
      return new Chess(startFen);
    } catch {
      /* unreadable: the initial position */
    }
  }
  return new Chess();
}

/** Half-moves before the game's first move, numbered as a game from the initial position numbers them: 0 for such a
 *  game; a game from a position keeps that position's move number and side to move («3.Bb5», «1…Kd7»). */
export function gamePlyBase(startFen?: string | null): number {
  if (!startFen) return 0;
  const parts = startFen.trim().split(/\s+/);
  const full = Math.max(1, Number.parseInt(parts[5] ?? '1', 10) || 1);
  return (full - 1) * 2 + (parts[1] === 'b' ? 1 : 0);
}
