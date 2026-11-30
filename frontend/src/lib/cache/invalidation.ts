/**
 * Mutation → invalidated cache keys. Every client mutation that changes data
 * the cache holds calls `invalidateAfter(...)` once it succeeds, so the next
 * read (or the mounted view, immediately) refetches instead of showing
 * pre-mutation data. Prefixes match whole key segments (queryCache.invalidate).
 */
import { invalidate } from './queryCache'

export const MUTATION_INVALIDATIONS = {
  /** POST /api/learn/:c/:l/progress {status:'in_progress'} */
  lessonStarted: ['learn/progress', 'learn/course', 'learn/lesson'],
  /** POST /api/learn/:c/:l/progress {status:'completed'} — awards XP/coins, moves standings. */
  lessonCompleted: ['learn/progress', 'learn/course', 'learn/lesson', 'gamification'],
  /** POST …/puzzles/:i/complete — can complete the lesson (same rewards). */
  lessonPuzzleCompleted: ['learn/progress', 'learn/course', 'learn/lesson', 'gamification'],
  /** POST …/puzzles/reset */
  lessonPuzzlesReset: ['learn/progress', 'learn/course', 'learn/lesson'],
  /** POST /api/gamification/shop/buy — spends coins, adds an owned item. */
  shopPurchase: ['gamification/items', 'gamification/coins', 'gamification/inventory', 'gamification/profile'],
  /** PUT /api/gamification/loadout — avatar changes. */
  loadoutChanged: ['gamification/inventory', 'gamification/items', 'gamification/profile'],
  /** POST /api/gamification/coins/claim — new pending purchase. */
  coinsClaimed: ['gamification/coins', 'gamification/profile'],
  /** Companion egg/hatch/goal/quest/watchtower/review — can grant XP/coins. */
  companionChanged: ['gamification'],
  /** Checkout return (upgrade success) / plan change. */
  subscriptionChanged: ['subscription'],
  /** Tournament register / cancel. */
  tournamentRegistration: ['tournaments'],
  /** Family member added (link-existing / invite accepted) or removed. */
  familyChanged: ['family'],
  /** A finished Puzzle Rush run was recorded (bests may change). */
  puzzleRushRunRecorded: ['puzzlerush/bests'],
} as const satisfies Record<string, readonly string[]>

export type MutationName = keyof typeof MUTATION_INVALIDATIONS

/** Resolves once the mounted views showing the affected data have refetched. */
export function invalidateAfter(mutation: MutationName): Promise<void> {
  return Promise.all(MUTATION_INVALIDATIONS[mutation].map((k) => invalidate(k))).then(() => {})
}
