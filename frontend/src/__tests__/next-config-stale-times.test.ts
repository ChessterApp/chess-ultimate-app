import { describe, it, expect } from 'vitest'

/**
 * Client router cache: short-lived reuse of visited sections so a revisit is
 * instant (Next 16 `experimental.staleTimes`, seconds).
 */
describe('next.config staleTimes', () => {
  it('reuses dynamic pages for 30 s and static/prefetched ones for 3 min', async () => {
    const config = (await import('../../next.config')).default as {
      experimental?: { staleTimes?: { dynamic?: number; static?: number } }
    }
    expect(config.experimental?.staleTimes).toEqual({ dynamic: 30, static: 180 })
  })
})
