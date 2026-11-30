import { describe, it, expect, beforeEach } from 'vitest'
import { fetchQuery, fullKey, isFresh, setCacheUser } from '../queryCache'
import { MUTATION_INVALIDATIONS, invalidateAfter, type MutationName } from '../invalidation'

// One representative cached key per namespace.
const KEYS = [
  'learn/courses/en',
  'learn/progress',
  'learn/course/basics/en',
  'learn/lesson/basics/rook/en',
  'gamification/profile',
  'gamification/derived-profile',
  'gamification/achievements',
  'gamification/inventory',
  'gamification/items',
  'gamification/coins',
  'gamification/companion',
  'gamification/legion',
  'gamification/cup',
  'subscription/status',
  'tournaments/list/all',
  'leaderboard/all/rated',
  'puzzlerush/bests',
  'databases/list',
  'family/members',
]

// What each mutation must leave stale (and, implicitly, everything else fresh).
const EXPECTED: Record<MutationName, string[]> = {
  lessonStarted: ['learn/progress', 'learn/course/basics/en', 'learn/lesson/basics/rook/en'],
  lessonCompleted: [
    'learn/progress', 'learn/course/basics/en', 'learn/lesson/basics/rook/en',
    'gamification/profile', 'gamification/derived-profile', 'gamification/achievements', 'gamification/inventory',
    'gamification/items', 'gamification/coins', 'gamification/companion', 'gamification/legion', 'gamification/cup',
  ],
  lessonPuzzleCompleted: [
    'learn/progress', 'learn/course/basics/en', 'learn/lesson/basics/rook/en',
    'gamification/profile', 'gamification/derived-profile', 'gamification/achievements', 'gamification/inventory',
    'gamification/items', 'gamification/coins', 'gamification/companion', 'gamification/legion', 'gamification/cup',
  ],
  lessonPuzzlesReset: ['learn/progress', 'learn/course/basics/en', 'learn/lesson/basics/rook/en'],
  shopPurchase: ['gamification/items', 'gamification/coins', 'gamification/inventory', 'gamification/profile'],
  loadoutChanged: ['gamification/inventory', 'gamification/items', 'gamification/profile'],
  coinsClaimed: ['gamification/coins', 'gamification/profile'],
  companionChanged: [
    'gamification/profile', 'gamification/derived-profile', 'gamification/achievements', 'gamification/inventory',
    'gamification/items', 'gamification/coins', 'gamification/companion', 'gamification/legion', 'gamification/cup',
  ],
  subscriptionChanged: ['subscription/status'],
  tournamentRegistration: ['tournaments/list/all'],
  puzzleRushRunRecorded: ['puzzlerush/bests'],
  familyChanged: ['family/members'],
}

beforeEach(async () => {
  setCacheUser('u1')
  for (const k of KEYS) await fetchQuery(fullKey('u1', k), async () => k)
})

describe('MUTATION_INVALIDATIONS', () => {
  it('covers every mutation', () => {
    expect(Object.keys(EXPECTED).sort()).toEqual(Object.keys(MUTATION_INVALIDATIONS).sort())
  })

  for (const name of Object.keys(EXPECTED) as MutationName[]) {
    it(`${name} invalidates exactly its keys`, async () => {
      await invalidateAfter(name)
      const staleKeys = KEYS.filter((k) => !isFresh(fullKey('u1', k), 60_000))
      expect(staleKeys.sort()).toEqual([...EXPECTED[name]].sort())
    })
  }
})
