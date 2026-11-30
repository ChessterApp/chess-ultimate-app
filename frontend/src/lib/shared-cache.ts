/**
 * Cross-request cache for data that is the same for every viewer (Nav speed P4):
 * the CE tournament schedule, season standings, org config, CE student names.
 *
 * Mechanism: `unstable_cache` (this app does not enable Cache Components), like
 * the per-user access cache in `access-cache.ts`. Rules:
 *  - Only public / non-personal data goes through here. Anything user-specific
 *    belongs in `cachedPerUser` (keyed on the user id).
 *  - Every entry is tagged; each write path in this app that changes the data
 *    calls `invalidateSharedCache(tag)`. Writes made elsewhere (the CE admin app,
 *    the nightly sync) are bounded by the TTL.
 *  - `unstable_cache` serves stale while it revalidates in the background. That
 *    is wanted here (instant first visits), but bounded: an entry older than
 *    `maxStaleS` is ignored in favour of a blocking fresh load, so data is never
 *    "stale forever" after a long idle period.
 *  - A thrown load is never cached.
 */
import 'server-only';
import { revalidateTag, unstable_cache } from 'next/cache';

interface Stamped<T> {
  value: T;
  loadedAt: number;
}

export interface SharedCacheOptions<A extends string[]> {
  /** Seconds an entry counts as fresh (background revalidation after this). */
  ttlS: number;
  /** Seconds after which a stale entry is not served at all. Default 5 × ttlS. */
  maxStaleS?: number;
  /** Tags for invalidation. Receives the same key arguments as the loader. */
  tags: (...args: A) => string[];
}

/**
 * Wrap a loader of shared data. The string arguments are part of the cache key,
 * so `load('a')` and `load('b')` are separate entries. The loader must not read
 * request data (`cookies()` / `headers()` / `auth()`).
 */
export function cachedShared<A extends string[], T>(
  name: string,
  load: (...args: A) => Promise<T>,
  opts: SharedCacheOptions<A>,
): (...args: A) => Promise<T> {
  const maxStaleMs = (opts.maxStaleS ?? opts.ttlS * 5) * 1000;
  return async (...args: A) => {
    let loaderFailed = false;
    const read = unstable_cache(
      async (): Promise<Stamped<T>> => {
        try {
          return { value: await load(...args), loadedAt: Date.now() };
        } catch (err) {
          loaderFailed = true;
          throw err;
        }
      },
      ['shared-cache', name, ...args],
      { revalidate: opts.ttlS, tags: opts.tags(...args) },
    );
    let hit: Stamped<T>;
    try {
      hit = await read();
    } catch (err) {
      if (loaderFailed) throw err;
      // No data cache in this context (scripts, unit tests): read through.
      return load(...args);
    }
    if (Date.now() - hit.loadedAt <= maxStaleMs) return hit.value;
    return load(...args);
  };
}

/** Drop shared entries after a write. Never throws (the TTL still bounds staleness). */
export function invalidateSharedCache(...tags: string[]): void {
  for (const tag of tags) {
    try {
      revalidateTag(tag, { expire: 0 });
    } catch (err) {
      console.warn('[shared-cache] revalidateTag failed', tag, err);
    }
  }
}
