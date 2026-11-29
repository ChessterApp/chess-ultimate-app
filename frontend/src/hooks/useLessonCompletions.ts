'use client'

import { useAuth } from '@clerk/nextjs'
import { derivedProfileQuery } from '@/lib/cache/queries'
import { useQueryDef } from '@/lib/cache/useCachedQuery'

export interface LessonCompletions {
  total_completions: number
  completion_dates: string[]
  /** XP of the completed lessons, summed on the server (lesson type × course level). */
  lesson_xp: number
}

const EMPTY: LessonCompletions = { total_completions: 0, completion_dates: [], lesson_xp: 0 }

/**
 * The authenticated user's raw lesson-completion signal from
 * `GET /api/gamification/derived-profile` (cached; invalidated by lesson
 * completion). Non-linked Chesster users turn this into derived XP / rank /
 * streak (see `lib/gamification/derived.ts`).
 *
 * Returns zeros when signed out or on error, so callers can compute a safe
 * derived profile unconditionally.
 */
export function useLessonCompletions() {
  const { isLoaded, isSignedIn } = useAuth()
  const { data, error, isLoading } = useQueryDef(
    isLoaded && isSignedIn ? derivedProfileQuery<LessonCompletions>() : null,
  )
  return { completions: (!error && data) || EMPTY, loading: !isLoaded || isLoading }
}
