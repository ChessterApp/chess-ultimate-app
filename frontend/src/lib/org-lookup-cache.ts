/**
 * Cross-request cache for the tenant-host org lookup done by the middleware
 * on every request (incl. RSC and prefetch) — Nav speed P3.
 *
 *  - Found orgs are fresh for 5 min. After that the stale answer is served at
 *    once and refreshed in the background (`waitUntil`), so a tenant request
 *    never blocks on the backend once its org has been seen.
 *  - Unknown slugs/hosts (404) are cached as "no org" for 60 s.
 *  - Transient failures (timeout, 5xx) are not cached: a known org keeps its
 *    last answer (stale-if-error), an unseen one resolves to null this time.
 *  - Concurrent lookups of the same key share one request.
 *
 * The map lives per server process / isolate. Fetches also carry
 * `next.revalidate`, so where the platform shares a data cache across
 * instances (Vercel) a cold isolate is filled from it instead of the backend.
 */

export interface OrgRef {
  id: string;
  slug: string;
}

export const ORG_FRESH_MS = 5 * 60 * 1000;
export const ORG_NEGATIVE_MS = 60 * 1000;
const MAX_ENTRIES = 1000;

/** `null` = the backend says no such org; `undefined` = lookup failed. */
export type OrgFetcher = (key: string) => Promise<OrgRef | null | undefined>;

interface Entry {
  data: OrgRef | null;
  expiry: number;
}

export function createOrgLookup(fetchOrg: OrgFetcher) {
  const cache = new Map<string, Entry>();
  const inflight = new Map<string, Promise<OrgRef | null>>();

  function refresh(key: string): Promise<OrgRef | null> {
    const pending = inflight.get(key);
    if (pending) return pending;
    const request = fetchOrg(key)
      .catch(() => undefined)
      .then((result) => {
        if (result === undefined) return cache.get(key)?.data ?? null;
        if (cache.size >= MAX_ENTRIES && !cache.has(key)) {
          cache.delete(cache.keys().next().value as string);
        }
        cache.set(key, {
          data: result,
          expiry: Date.now() + (result ? ORG_FRESH_MS : ORG_NEGATIVE_MS),
        });
        return result;
      })
      .finally(() => inflight.delete(key));
    inflight.set(key, request);
    return request;
  }

  return async function lookup(
    key: string,
    waitUntil?: (promise: Promise<unknown>) => void,
  ): Promise<OrgRef | null> {
    const entry = cache.get(key);
    if (entry && entry.expiry > Date.now()) return entry.data;
    if (entry?.data) {
      const background = refresh(key);
      waitUntil?.(background);
      return entry.data;
    }
    return refresh(key);
  };
}

/**
 * Fetch one org from the Flask lookup endpoints: JSON on 200, `null` on 404,
 * `undefined` on anything else (network error, timeout, 5xx).
 */
export async function fetchOrgFromBackend(url: string): Promise<OrgRef | null | undefined> {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(3000),
    next: { revalidate: ORG_FRESH_MS / 1000 },
  });
  if (res.status === 404) return null;
  if (!res.ok) return undefined;
  return (await res.json()) as OrgRef;
}
