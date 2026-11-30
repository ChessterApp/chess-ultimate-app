/**
 * Shared (cross-viewer) server cache (Nav speed P4): hit, miss per key,
 * tag invalidation, failed load not cached, max-stale bound, and read-through
 * when no data cache exists.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { nextCacheStore } from '../../../test/next-cache-model';

vi.mock('next/cache', async () => (await import('../../../test/next-cache-model')).nextCacheModel);

import { cachedShared, invalidateSharedCache } from '../shared-cache';

const load = vi.fn(async (k: string) => `v:${k}:${load.mock.calls.length}`);
const read = cachedShared('test', load, { ttlS: 30, tags: (k) => ['t', `t:${k}`] });

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-30T12:00:00Z'));
  nextCacheStore.clear();
  load.mockClear();
});
afterEach(() => vi.useRealTimers());

describe('cachedShared', () => {
  it('serves a hit without calling the loader; keys by argument', async () => {
    expect(await read('a')).toBe('v:a:1');
    expect(await read('a')).toBe('v:a:1');
    expect(await read('b')).toBe('v:b:2');
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('per-key and global tag invalidation', async () => {
    await read('a');
    await read('b');
    invalidateSharedCache('t:a');
    expect(await read('a')).toBe('v:a:3');
    expect(await read('b')).toBe('v:b:2');
    invalidateSharedCache('t');
    expect(await read('b')).toBe('v:b:4');
  });

  it('serves stale within the max-stale bound, never beyond it', async () => {
    await read('a');
    vi.setSystemTime(Date.now() + 60_000); // past ttl, inside 5×ttl
    expect(await read('a')).toBe('v:a:1');
    nextCacheStore.clear();
    await read('a');
    vi.setSystemTime(Date.now() + 151_000);
    const fresh = await read('a');
    expect(fresh).not.toBe('v:a:1');
  });

  it('never caches a failed load', async () => {
    load.mockRejectedValueOnce(new Error('down'));
    await expect(read('a')).rejects.toThrow('down');
    expect(await read('a')).toMatch(/^v:a:/);
    expect(await read('a')).toBe(await read('a'));
  });

  it('reads through when the data cache is unavailable', async () => {
    const cache = await import('next/cache');
    const spy = vi.spyOn(cache, 'unstable_cache').mockImplementationOnce(
      () => async () => {
        throw new Error('Invariant: incrementalCache missing');
      },
    );
    expect(await read('z')).toMatch(/^v:z:/);
    spy.mockRestore();
  });
});
