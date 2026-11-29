'use client'

import { useAuth } from '@clerk/nextjs'
import { courseProgressQuery } from '@/lib/cache/queries'
import { useQueryDef } from '@/lib/cache/useCachedQuery'

export interface CourseProgress {
  courseId: string
  completedLessons: number
  totalLessons: number
  progress: number
}

const EMPTY: Record<string, CourseProgress> = {}

/**
 * Real per-authenticated-user course progress from `GET /api/courses/progress`,
 * through the client data cache: a revisit shows the last-seen progress at
 * once and refreshes it in the background. Lesson/puzzle completion
 * invalidates it (lib/cache/invalidation.ts).
 *
 * Returns an empty map when the user is not signed in. Unlike most cached
 * views, a failed (re)fetch empties the map until the next success: the
 * Continue Learning card must never show numbers the server just failed to
 * confirm (mirrors useLessonCompletions).
 */
export function useCourseProgress() {
  const { isLoaded, isSignedIn } = useAuth()
  const { data, error, isLoading, refetch } = useQueryDef(
    isLoaded && isSignedIn ? courseProgressQuery<Record<string, CourseProgress>>() : null,
  )

  return {
    courseProgress: (!error && data) || EMPTY,
    loading: !isLoaded || isLoading,
    error: error ? (error instanceof Error ? error.message : 'Unknown error') : null,
    refetch,
  }
}
