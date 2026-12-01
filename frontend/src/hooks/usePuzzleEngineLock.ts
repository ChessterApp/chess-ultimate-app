import { useCallback, useState } from "react";

/**
 * Keeps engine analysis locked on a puzzle until it is solved or the solution
 * is revealed, so a kid can't read the answer off Stockfish (QA 30.11 #6).
 * The unlock belongs to the puzzle object: the next puzzle starts locked again,
 * while a reset of the same puzzle stays unlocked (the answer was already seen).
 */
export function usePuzzleEngineLock(puzzle: object | null, solved: boolean) {
  const [unlockedFor, setUnlockedFor] = useState<object | null>(null);

  // Solving unlocks for good (a reset of the same puzzle keeps it open).
  if (solved && puzzle && unlockedFor !== puzzle) setUnlockedFor(puzzle);

  const unlock = useCallback(() => setUnlockedFor(puzzle), [puzzle]);

  const locked = !puzzle || (!solved && unlockedFor !== puzzle);
  return { locked, unlock };
}
