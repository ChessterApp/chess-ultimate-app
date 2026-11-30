/**
 * Nav speed P4 — /puzzle queue: prefetch up to 3 per filter, take in order,
 * refill once at a time, stop on failure, and remember the unsolved puzzle per
 * user until it is solved.
 */
import { describe, it, expect, beforeEach } from 'vitest'
import { setCacheUser } from '@/lib/cache/queryCache'
import {
  QUEUE_SIZE,
  __resetPuzzleQueueForTests,
  clearCurrentPuzzle,
  getCurrentPuzzle,
  puzzleFilterKey,
  refillPuzzleQueue,
  setCurrentPuzzle,
  takeQueuedPuzzle,
} from '../puzzle-queue'

let n = 0
const load = async () => ({ id: ++n })

beforeEach(() => {
  __resetPuzzleQueueForTests()
  n = 0
  setCacheUser('u1')
})

describe('puzzle queue', () => {
  it('keys filters independently of theme order', () => {
    expect(puzzleFilterKey(['fork', 'pin'], 1200, 1700)).toBe(puzzleFilterKey(['pin', 'fork'], 1200, 1700))
    expect(puzzleFilterKey([], 1200, 1700)).not.toBe(puzzleFilterKey([], 1300, 1800))
  })

  it('fills to QUEUE_SIZE, hands puzzles out in order and refills', async () => {
    const k = puzzleFilterKey([], 1200, 1700)
    expect(takeQueuedPuzzle(k)).toBeUndefined()
    await refillPuzzleQueue(k, load)
    expect(n).toBe(QUEUE_SIZE)
    expect(takeQueuedPuzzle(k)).toEqual({ id: 1 })
    expect(takeQueuedPuzzle(k)).toEqual({ id: 2 })
    await refillPuzzleQueue(k, load)
    expect(n).toBe(QUEUE_SIZE + 2)
    expect(takeQueuedPuzzle(k)).toEqual({ id: 3 })
  })

  it('concurrent refills share one run; a failure stops the refill', async () => {
    const k = 'k'
    const a = refillPuzzleQueue(k, load)
    const b = refillPuzzleQueue(k, load)
    expect(a).toBe(b)
    await a
    expect(n).toBe(QUEUE_SIZE)
    const k2 = 'k2'
    let calls = 0
    await refillPuzzleQueue(k2, async () => {
      calls++
      throw new Error('429')
    })
    expect(calls).toBe(1)
    expect(takeQueuedPuzzle(k2)).toBeUndefined()
  })

  it('remembers the unsolved puzzle for the same user and filter only', () => {
    setCurrentPuzzle('k', { id: 7 })
    expect(getCurrentPuzzle('k')).toEqual({ id: 7 })
    expect(getCurrentPuzzle('other')).toBeUndefined()
    setCacheUser('u2')
    expect(getCurrentPuzzle('k')).toBeUndefined()
    setCacheUser('u1')
    setCurrentPuzzle('k', { id: 8 })
    clearCurrentPuzzle()
    expect(getCurrentPuzzle('k')).toBeUndefined()
  })
})
