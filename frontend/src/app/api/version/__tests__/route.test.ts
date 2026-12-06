import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET } from '../route';

afterEach(() => vi.unstubAllEnvs());

describe('GET /api/version', () => {
  it('prefers the Vercel commit sha', async () => {
    vi.stubEnv('VERCEL_GIT_COMMIT_SHA', 'vercel123');
    vi.stubEnv('NEXT_PUBLIC_BUILD_SHA', 'build456');
    const res = GET();
    expect(await res.json()).toEqual({ sha: 'vercel123' });
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('falls back to the build-time sha', async () => {
    vi.stubEnv('VERCEL_GIT_COMMIT_SHA', '');
    vi.stubEnv('NEXT_PUBLIC_BUILD_SHA', 'build456');
    expect(await GET().json()).toEqual({ sha: 'build456' });
  });

  it('returns null when neither is set', async () => {
    vi.stubEnv('VERCEL_GIT_COMMIT_SHA', '');
    vi.stubEnv('NEXT_PUBLIC_BUILD_SHA', '');
    expect(await GET().json()).toEqual({ sha: null });
  });
});
