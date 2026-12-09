/**
 * Cross-request, per-user cache for access/membership lookups (Nav speed P3).
 *
 * The root layout and every gated layout guard resolve the caller's membership
 * on each soft navigation — a Supabase (Sydney) round trip each. This caches
 * that answer in the Next data cache (`unstable_cache`; the app does not enable
 * Cache Components) for at most `ACCESS_CACHE_TTL_S` seconds.
 *
 * Safety rules:
 *  - The key always includes the Clerk user id, so one user's answer is never
 *    served to another.
 *  - `unstable_cache` serves a stale entry while it revalidates in the
 *    background, which would let a revoked membership linger past the TTL.
 *    Each entry is stamped with its load time and anything older than the TTL
 *    is ignored in favour of a fresh lookup, so staleness is hard-bounded.
 *  - A paused (frozen/expired) answer is never cached: a paused member is
 *    re-read on every request, so a thaw made anywhere (the CE freeze-thaw
 *    route, the admin route, the hourly reconcile) applies on their very next
 *    request, on every server instance.
 *  - Every frontend write that changes membership or a personal subscription
 *    calls `invalidateAccessCache` (per-user tag, or the global tag when the
 *    affected user is unknown). A freeze made outside this app (hourly CE
 *    sync, the CE admin app) is bounded by the TTL alone.
 */
import 'server-only';
import { revalidateTag, unstable_cache } from 'next/cache';

export const ACCESS_CACHE_TTL_S = 60;
export const ACCESS_CACHE_TAG = 'access';

export function accessUserTag(userId: string): string {
  return `access:${userId}`;
}

interface Stamped<T> {
  value: T;
  loadedAt: number;
}

/**
 * Wrap a per-user loader with the access cache. The loader must throw on a
 * failed lookup (a thrown error is never cached) and must not read request
 * data (`cookies()`/`headers()`/`auth()`); pass everything in via `userId`.
 * `keep` decides which answers may be cached (default: all); an answer it
 * rejects is returned but re-read on the next call.
 */
export function cachedPerUser<T>(
  name: string,
  load: (userId: string) => Promise<T>,
  keep: (value: T) => boolean = () => true,
): (userId: string) => Promise<T> {
  return async (userId: string) => {
    let loaderFailed = false;
    let unkept: { value: T } | null = null;
    const read = unstable_cache(
      async (): Promise<Stamped<T>> => {
        let value: T;
        try {
          value = await load(userId);
        } catch (err) {
          loaderFailed = true;
          throw err;
        }
        if (!keep(value)) {
          // Throwing is the only way to keep unstable_cache from storing it.
          unkept = { value };
          throw new Error('access-cache: answer not kept');
        }
        return { value, loadedAt: Date.now() };
      },
      ['access-cache', name, userId],
      {
        revalidate: ACCESS_CACHE_TTL_S,
        tags: [ACCESS_CACHE_TAG, accessUserTag(userId)],
      },
    );
    let hit: Stamped<T>;
    try {
      hit = await read();
    } catch (err) {
      if (unkept) return (unkept as { value: T }).value;
      if (loaderFailed) throw err;
      // No data cache in this context (scripts, unit tests): read through.
      return load(userId);
    }
    if (Date.now() - hit.loadedAt <= ACCESS_CACHE_TTL_S * 1000) return hit.value;
    return load(userId);
  };
}

/**
 * Drop cached access answers after a membership/subscription write. Pass the
 * affected Clerk user id when known; omit it (or pass null) to drop every
 * user's entry. Never throws — the TTL still bounds staleness if the call runs
 * outside a request scope (scripts, tests).
 */
export function invalidateAccessCache(userId?: string | null): void {
  const tag = userId ? accessUserTag(userId) : ACCESS_CACHE_TAG;
  try {
    revalidateTag(tag, { expire: 0 });
  } catch (err) {
    console.warn('[access-cache] revalidateTag failed', tag, err);
  }
}
