import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'fs'
import { join, resolve } from 'path'

/**
 * GET data fetches must not defeat HTTP/router caching with a `Date.now()`
 * query param (e.g. `_v=${Date.now()}` on /api/courses made every /learn visit
 * a guaranteed miss). Freshness comes from server cache headers / refetch.
 */
const SRC = resolve(__dirname, '..')
const BUSTER = /[?&](?:_v|_|v|t|ts|cb|nocache)=\$\{Date\.now\(\)\}/

function* walk(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    if (name === '__tests__' || name === 'node_modules') continue
    const p = join(dir, name)
    if (statSync(p).isDirectory()) yield* walk(p)
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\./.test(name)) yield p
  }
}

describe('no Date.now() cache-busters on data fetches', () => {
  it('finds none under src/', () => {
    const hits = [...walk(SRC)].filter(f => BUSTER.test(readFileSync(f, 'utf-8'))).map(f => f.slice(SRC.length + 1))
    expect(hits).toEqual([])
  })
})
