// The client data cache (src/lib/cache) is module state: reset it between
// tests so cached data never leaks from one test into the next.
import { afterEach } from 'vitest'
import { __resetQueryCacheForTests } from '@/lib/cache/queryCache'

afterEach(() => {
  __resetQueryCacheForTests()
})
