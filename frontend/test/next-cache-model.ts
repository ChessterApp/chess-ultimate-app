// In-memory model of `next/cache`'s `unstable_cache` + `revalidateTag` for unit
// tests. Like the real one it keys on the key parts, keeps serving a stale entry
// while it revalidates in the background, never stores a thrown load, and
// `revalidateTag` drops every entry carrying the tag.
//
// Usage (vi.mock factories are hoisted, so import inside the factory):
//   vi.mock('next/cache', async () => (await import('../../../test/next-cache-model')).nextCacheModel)
//   import { nextCacheStore } from '.../test/next-cache-model'

type Entry = { value: unknown; at: number; tags: string[]; ttl: number }

export const nextCacheStore = new Map<string, Entry>()

export const nextCacheModel = {
  unstable_cache:
    (fn: () => Promise<unknown>, keyParts: string[], opts: { revalidate: number; tags: string[] }) =>
    async () => {
      const key = JSON.stringify(keyParts)
      const entry = nextCacheStore.get(key)
      const save = (value: unknown) =>
        nextCacheStore.set(key, { value, at: Date.now(), tags: opts.tags, ttl: opts.revalidate })
      if (entry) {
        if (Date.now() - entry.at > entry.ttl * 1000) void fn().then(save, () => {})
        return entry.value
      }
      const value = await fn()
      save(value)
      return value
    },
  revalidateTag: (tag: string) => {
    for (const [key, entry] of nextCacheStore) if (entry.tags.includes(tag)) nextCacheStore.delete(key)
  },
}
