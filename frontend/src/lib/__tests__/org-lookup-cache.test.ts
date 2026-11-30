/**
 * Middleware org lookup cache (Nav speed P3): fresh hits, stale-while-
 * revalidate, negative caching of unknown slugs, stale-if-error and in-flight
 * dedupe.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  createOrgLookup,
  fetchOrgFromBackend,
  ORG_FRESH_MS,
  ORG_NEGATIVE_MS,
  type OrgRef,
} from '../org-lookup-cache';

const ORG: OrgRef = { id: 'org-1', slug: 'demo' };

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-30T12:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('createOrgLookup', () => {
  it('serves a found org from cache within the fresh window', async () => {
    const fetchOrg = vi.fn().mockResolvedValue(ORG);
    const lookup = createOrgLookup(fetchOrg);
    expect(await lookup('demo')).toEqual(ORG);
    vi.advanceTimersByTime(ORG_FRESH_MS - 1);
    expect(await lookup('demo')).toEqual(ORG);
    expect(fetchOrg).toHaveBeenCalledTimes(1);
  });

  it('after the fresh window serves stale at once and refreshes in the background', async () => {
    const updated = { ...ORG, slug: 'demo-renamed' };
    const fetchOrg = vi.fn().mockResolvedValueOnce(ORG).mockResolvedValueOnce(updated);
    const lookup = createOrgLookup(fetchOrg);
    await lookup('demo');
    vi.advanceTimersByTime(ORG_FRESH_MS + 1);

    const waitUntil = vi.fn();
    expect(await lookup('demo', waitUntil)).toEqual(ORG);
    expect(waitUntil).toHaveBeenCalledTimes(1);
    await waitUntil.mock.calls[0][0];
    expect(await lookup('demo')).toEqual(updated);
    expect(fetchOrg).toHaveBeenCalledTimes(2);
  });

  it('caches an unknown slug as null for 60 s, then asks again', async () => {
    const fetchOrg = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(ORG);
    const lookup = createOrgLookup(fetchOrg);
    expect(await lookup('new-school')).toBeNull();
    vi.advanceTimersByTime(ORG_NEGATIVE_MS - 1);
    expect(await lookup('new-school')).toBeNull();
    expect(fetchOrg).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(2);
    expect(await lookup('new-school')).toEqual(ORG);
  });

  it('does not cache a transient failure for an unseen org', async () => {
    const fetchOrg = vi.fn().mockResolvedValueOnce(undefined).mockResolvedValueOnce(ORG);
    const lookup = createOrgLookup(fetchOrg);
    expect(await lookup('demo')).toBeNull();
    expect(await lookup('demo')).toEqual(ORG);
  });

  it('keeps serving a known org when its refresh fails (stale-if-error)', async () => {
    const fetchOrg = vi
      .fn()
      .mockResolvedValueOnce(ORG)
      .mockRejectedValueOnce(new Error('timeout'))
      .mockResolvedValueOnce(undefined);
    const lookup = createOrgLookup(fetchOrg);
    await lookup('demo');
    vi.advanceTimersByTime(ORG_FRESH_MS + 1);
    const waitUntil = vi.fn();
    expect(await lookup('demo', waitUntil)).toEqual(ORG);
    await waitUntil.mock.calls[0][0];
    expect(await lookup('demo', waitUntil)).toEqual(ORG);
  });

  it('dedupes concurrent lookups of the same key', async () => {
    let resolve!: (org: OrgRef) => void;
    const fetchOrg = vi.fn(() => new Promise<OrgRef>((r) => (resolve = r)));
    const lookup = createOrgLookup(fetchOrg);
    const a = lookup('demo');
    const b = lookup('demo');
    resolve(ORG);
    expect(await Promise.all([a, b])).toEqual([ORG, ORG]);
    expect(fetchOrg).toHaveBeenCalledTimes(1);
  });
});

describe('fetchOrgFromBackend', () => {
  function stubFetch(status: number, body: unknown = {}) {
    const fetchMock = vi.fn().mockResolvedValue({
      status,
      ok: status >= 200 && status < 300,
      json: async () => body,
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  it('returns the org on 200 and asks the data cache to keep it 5 min', async () => {
    const fetchMock = stubFetch(200, ORG);
    expect(await fetchOrgFromBackend('http://x/by-slug/demo')).toEqual(ORG);
    expect(fetchMock.mock.calls[0][1].next).toEqual({ revalidate: 300 });
  });

  it('maps 404 to null (negative) and 5xx to undefined (transient)', async () => {
    stubFetch(404);
    expect(await fetchOrgFromBackend('http://x/by-slug/nope')).toBeNull();
    stubFetch(502);
    expect(await fetchOrgFromBackend('http://x/by-slug/demo')).toBeUndefined();
  });
});
