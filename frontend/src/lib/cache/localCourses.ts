'use client'

import type { AbstractPowerSyncDatabase } from '@powersync/web'
import { usePowerSyncContext } from '@/lib/powersync/PowerSyncProvider'
import { coursesQuery, type QueryDef } from './queries'
import { useQueryDef } from './useCachedQuery'

/**
 * Course list from the local PowerSync DB (synced `courses` table, global
 * bucket) with the Flask `/api/courses` as fallback. Same cache key as
 * `coursesQuery`, so the dashboard and Learn share one entry.
 *
 * Only `courses` can be served locally: course detail, lessons and progress
 * need `modules` (lessons hang off modules), which is not in the PowerSync
 * sync rules — see specs/NAV_SPEED_P2_REPORT.md for the rule change.
 */

interface LocalCourseRow {
  id: string
  title: string | null
  description: string | null
  level: string | null
  order_index: number | null
  slug: string | null
  title_ru: string | null
  description_ru: string | null
  title_kk: string | null
  description_kk: string | null
}

/** Locales the backend localizes for (`get_locale` in api/lessons.py). */
const LOCAL_LOCALES: Record<string, 'en' | 'ru' | 'kk'> = { en: 'en', ru: 'ru', kk: 'kk' }

function slugify(title: string): string {
  return title
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
}

/** Mirror of the backend `localize()`: translated field if present, English slug kept. */
export function localizeCourseRow(row: LocalCourseRow, locale: 'en' | 'ru' | 'kk') {
  const out = {
    id: row.id,
    title: row.title ?? '',
    description: row.description ?? '',
    level: row.level,
    order_index: row.order_index ?? 0,
    slug: row.slug ?? undefined,
  }
  if (locale === 'en') return out
  if (!out.slug && row.title) out.slug = slugify(row.title)
  const title = locale === 'ru' ? row.title_ru : row.title_kk
  const description = locale === 'ru' ? row.description_ru : row.description_kk
  if (title) out.title = title
  if (description) out.description = description
  return out
}

/**
 * Courses from the local DB, or null when it can't answer (not connected, not
 * synced yet, empty, unsupported locale, query error) — callers fall back to
 * the API.
 */
export async function readLocalCourses(
  db: AbstractPowerSyncDatabase | null,
  locale: string,
): Promise<ReturnType<typeof localizeCourseRow>[] | null> {
  const lang = LOCAL_LOCALES[locale]
  if (!db || !lang || !db.currentStatus?.hasSynced) return null
  try {
    const rows = await db.getAll<LocalCourseRow>('SELECT * FROM courses ORDER BY order_index')
    if (rows.length === 0) return null
    // No translation columns synced at all → let the API localize instead of
    // silently showing English.
    if (lang !== 'en' && !rows.some((r) => (lang === 'ru' ? r.title_ru : r.title_kk))) return null
    return rows.map((r) => localizeCourseRow(r, lang))
  } catch {
    return null
  }
}

export function localCoursesQuery<T>(
  db: AbstractPowerSyncDatabase | null,
  locale: string,
): QueryDef<T[]> {
  const api = coursesQuery<T>(locale)
  return {
    ...api,
    fetcher: async (getToken) =>
      ((await readLocalCourses(db, locale)) as T[] | null) ?? api.fetcher(getToken),
  }
}

export function useLocalCourses<T>(locale: string, enabled: boolean) {
  const { database } = usePowerSyncContext()
  return useQueryDef(enabled ? localCoursesQuery<T>(database, locale) : null)
}
