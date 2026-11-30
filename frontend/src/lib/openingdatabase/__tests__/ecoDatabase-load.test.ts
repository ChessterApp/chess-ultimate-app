/**
 * Nav speed P4 — the ECO tables are downloaded once per session even when a
 * whole move list asks for opening names at once; a failed load is retried.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { __resetEcoCacheForTests, findEcoOpening, preloadEcoDatabases } from '../ecoDatabase'

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

beforeEach(() => {
  __resetEcoCacheForTests()
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => ({
      ok: true,
      json: async () => (url.endsWith('ecoA.json') ? { [START]: { eco: 'A00', name: 'Start' } } : {}),
    })),
  )
})
afterEach(() => vi.unstubAllGlobals())

describe('ECO load', () => {
  it('concurrent lookups share one download of the six files', async () => {
    const results = await Promise.all([findEcoOpening(START), findEcoOpening(START), findEcoOpening('x')])
    expect(results[0]).toEqual({ eco: 'A00', name: 'Start' })
    expect(results[2]).toBeNull()
    expect(fetch).toHaveBeenCalledTimes(6)
  })

  it('preload starts the download; later lookups reuse it', async () => {
    preloadEcoDatabases()
    await findEcoOpening(START)
    expect(fetch).toHaveBeenCalledTimes(6)
  })

  it('a failed download is retried on the next lookup', async () => {
    vi.mocked(fetch).mockImplementationOnce(async () => ({ ok: false, status: 503 }) as never)
    await expect(findEcoOpening(START)).rejects.toThrow('503')
    expect(await findEcoOpening(START)).toEqual({ eco: 'A00', name: 'Start' })
  })
})
