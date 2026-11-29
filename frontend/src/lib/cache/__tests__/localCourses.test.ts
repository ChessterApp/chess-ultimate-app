import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/powersync/PowerSyncProvider', () => ({ usePowerSyncContext: () => ({ database: null }) }))
const apiFetch = vi.fn()
vi.mock('@/lib/api', () => ({ apiFetch: (...a: unknown[]) => apiFetch(...a) }))

import { localCoursesQuery, localizeCourseRow, readLocalCourses } from '../localCourses'

const ROW = {
  id: 'c1',
  title: 'Chess Basics',
  description: 'Learn',
  level: 'beginner',
  order_index: 1,
  slug: null,
  title_ru: 'Основы',
  description_ru: null,
  title_kk: null,
  description_kk: null,
}

function db(rows: unknown[], hasSynced = true) {
  return {
    currentStatus: { hasSynced },
    getAll: vi.fn(async () => rows),
  } as never
}

describe('localizeCourseRow', () => {
  it('mirrors the backend localize(): translated title, English-derived slug, English fallback', () => {
    expect(localizeCourseRow(ROW, 'ru')).toEqual({
      id: 'c1',
      title: 'Основы',
      description: 'Learn',
      level: 'beginner',
      order_index: 1,
      slug: 'chess-basics',
    })
    // en is returned raw (no slug derivation), like the backend.
    expect(localizeCourseRow(ROW, 'en').slug).toBeUndefined()
  })
})

describe('readLocalCourses', () => {
  it('reads synced local courses', async () => {
    const out = await readLocalCourses(db([ROW]), 'en')
    expect(out?.[0].title).toBe('Chess Basics')
  })

  it('returns null (→ API) when not synced, empty, unsupported locale or untranslated', async () => {
    expect(await readLocalCourses(null, 'en')).toBeNull()
    expect(await readLocalCourses(db([ROW], false), 'en')).toBeNull()
    expect(await readLocalCourses(db([]), 'en')).toBeNull()
    expect(await readLocalCourses(db([ROW]), 'kz')).toBeNull()
    expect(await readLocalCourses(db([ROW]), 'kk')).toBeNull()
  })

  it('returns null when the local query throws', async () => {
    const broken = { currentStatus: { hasSynced: true }, getAll: vi.fn(async () => { throw new Error('no such column') }) }
    expect(await readLocalCourses(broken as never, 'en')).toBeNull()
  })
})

describe('localCoursesQuery', () => {
  it('shares the API cache key and falls back to the API', async () => {
    apiFetch.mockResolvedValueOnce([{ id: 'api' }])
    const q = localCoursesQuery(null, 'ru')
    expect(q.key).toBe('learn/courses/ru')
    expect(await q.fetcher(async () => 'tok')).toEqual([{ id: 'api' }])
    expect(apiFetch.mock.calls[0][0]).toContain('/api/courses?locale=ru')
  })

  it('serves local rows without hitting the API', async () => {
    const q = localCoursesQuery(db([ROW]), 'ru')
    expect(await q.fetcher(async () => 'tok')).toHaveLength(1)
    expect(apiFetch).toHaveBeenCalledTimes(1)
  })
})
