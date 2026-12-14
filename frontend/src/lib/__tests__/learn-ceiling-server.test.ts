/**
 * resolveLearnCeiling (Nav speed P3): the public course list is shared across
 * requests via the Next data cache, the per-user progress is always fresh, and
 * full-access members make no backend calls at all.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getAccessPolicy } from '../access-policy';

vi.mock('server-only', () => ({}));

const resolveAccessPolicyMock = vi.fn();
vi.mock('@/lib/access-membership', () => ({
  resolveAccessPolicy: () => resolveAccessPolicyMock(),
}));
vi.mock('@clerk/nextjs/server', () => ({
  auth: async () => ({ userId: 'user_a', getToken: async () => 'tok' }),
}));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => ({ value: 'en' }) }),
}));

import { loadInAppProgress, resolveLearnCeiling } from '../learn-ceiling-server';

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  resolveAccessPolicyMock.mockReset();
});

function json(body: unknown) {
  return { ok: true, json: async () => body };
}

describe('resolveLearnCeiling caching', () => {
  it('full-access members make no backend round trip', async () => {
    resolveAccessPolicyMock.mockResolvedValue(getAccessPolicy('verified'));
    const result = await resolveLearnCeiling();
    expect(result.ceiling).toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('caches the course list (5 min) but reads progress fresh', async () => {
    resolveAccessPolicyMock.mockResolvedValue(getAccessPolicy('frozen'));
    fetchMock.mockImplementation(async (url: string) =>
      url.includes('/api/courses/progress')
        ? json({ c1: { progress: 100 } })
        : json([{ id: 'c1', title: 'One', slug: 'one', order_index: 1 }]),
    );
    const result = await resolveLearnCeiling();
    expect(result.courses[0]).toMatchObject({ slug: 'one', progress: 100 });

    const [coursesCall, progressCall] = fetchMock.mock.calls;
    expect(coursesCall[0]).toContain('/api/courses?locale=en');
    expect(coursesCall[1].next).toEqual({ revalidate: 300 });
    expect(progressCall[0]).toContain('/api/courses/progress');
    expect(progressCall[1].next).toBeUndefined();
  });
});

describe('loadInAppProgress', () => {
  it('maps the order_index-sorted courses to levels', async () => {
    fetchMock.mockImplementation(async (url: string) =>
      url.includes('/api/courses/progress')
        ? json({
            c1: { completedLessons: 3, totalLessons: 3, progress: 100 },
            c2: { completedLessons: 1, totalLessons: 4, progress: 25 },
          })
        : json([
            { id: 'c2', title: 'Two', order_index: 2 },
            { id: 'c1', title: 'One', order_index: 1 },
          ]),
    );
    const result = await loadInAppProgress();
    expect(result).toEqual({
      currentLevel: 2,
      levels: [
        { level: 1, title: 'One', completed: 3, total: 3 },
        { level: 2, title: 'Two', completed: 1, total: 4 },
      ],
      completedLessons: 4,
      totalLessons: 7,
    });
  });

  it('throws when the progress fetch fails (caller falls back to CE)', async () => {
    fetchMock.mockImplementation(async (url: string) =>
      url.includes('/api/courses/progress')
        ? { ok: false, json: async () => ({}) }
        : json([{ id: 'c1', title: 'One', order_index: 1 }]),
    );
    await expect(loadInAppProgress()).rejects.toThrow(/progress unavailable/);
  });

  it('throws when the course list fetch fails', async () => {
    fetchMock.mockImplementation(async (url: string) =>
      url.includes('/api/courses/progress') ? json({}) : { ok: false, json: async () => [] },
    );
    await expect(loadInAppProgress()).rejects.toThrow(/course list unavailable/);
  });
});
