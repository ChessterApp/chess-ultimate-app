/**
 * Client-side puzzle queue for /puzzle (Nav speed P4).
 *
 * - Keeps up to `QUEUE_SIZE` prefetched puzzles per filter (themes + rating
 *   range), so "next puzzle" renders at once and the queue refills in the
 *   background.
 * - Remembers the puzzle on screen until it is solved, so leaving /puzzle and
 *   coming back shows the same unsolved puzzle immediately instead of a new
 *   fetch behind a spinner. That one is tied to the signed-in user (cleared on
 *   a user switch); the queue itself holds public puzzles only.
 *
 * Module state: lives for the tab, like the client data cache.
 */
import { getCacheUser } from '@/lib/cache/queryCache'

export const QUEUE_SIZE = 3

export function puzzleFilterKey(themes: string[], ratingFrom?: number, ratingTo?: number): string {
  return `${[...themes].sort().join(',')}|${ratingFrom ?? ''}|${ratingTo ?? ''}`
}

const queues = new Map<string, unknown[]>()
const refilling = new Map<string, Promise<void>>()
let current: { user: string | null; key: string; puzzle: unknown } | null = null

/** Take the next prefetched puzzle for `key`, if any. */
export function takeQueuedPuzzle<T>(key: string): T | undefined {
  return queues.get(key)?.shift() as T | undefined
}

/**
 * Top the queue for `key` back up to QUEUE_SIZE, one request at a time (the
 * upstream is a third-party API). Failures stop the refill silently.
 */
export function refillPuzzleQueue<T>(key: string, load: () => Promise<T>): Promise<void> {
  const running = refilling.get(key)
  if (running) return running
  const run = (async () => {
    try {
      const q = queues.get(key) ?? []
      queues.set(key, q)
      while (q.length < QUEUE_SIZE) q.push(await load())
    } catch {
      // Next take falls back to a direct fetch.
    } finally {
      refilling.delete(key)
    }
  })()
  refilling.set(key, run)
  return run
}

/** The puzzle now on screen (unsolved) for this filter. */
export function setCurrentPuzzle<T>(key: string, puzzle: T): void {
  current = { user: getCacheUser(), key, puzzle }
}

/** The last unsolved puzzle for `key`, for the same user only. */
export function getCurrentPuzzle<T>(key: string): T | undefined {
  if (!current || current.key !== key || current.user !== getCacheUser()) return undefined
  return current.puzzle as T
}

/** Solved (or skipped): a revisit should get a new puzzle. */
export function clearCurrentPuzzle(): void {
  current = null
}

/** Test helper. */
export function __resetPuzzleQueueForTests(): void {
  queues.clear()
  refilling.clear()
  current = null
}
