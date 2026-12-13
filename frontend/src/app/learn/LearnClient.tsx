'use client'

import { useEffect, useMemo } from 'react'
import { useAuth, SignInButton } from '@clerk/nextjs'
import { useTranslations, useLocale } from 'next-intl'
import { useRouter } from 'next/navigation'
import Image from 'next/image'
import Link from 'next/link'
import { ChevronRight, Library } from 'lucide-react'
import LearnLoading from './loading'
import { ApiError } from '@/lib/api'
import { useLocalCourses } from '@/lib/cache/localCourses'
import { useHydrated } from '@/hooks/useHydrated'
import { useToast } from '@/components/ToastProvider'
import { LessonPath } from '@/components/gamification/LessonPath'
import { SpeechBubble } from '@/components/mascot/SpeechBubble'
import { useCourseProgress } from '@/hooks/useCourseProgress'
import { computeLockStates, resolveRestrictedCeiling } from '@/lib/learn-gating'
import { getAccessPolicy, type AccessPolicy } from '@/lib/access-policy'

interface Course {
  id: string
  title: string
  description: string
  level: 'beginner' | 'intermediate' | 'advanced' | 'master' | 'expert' | 'legendary' | 'grandmaster'
  order_index: number
  slug?: string
}

// Generate slug from title if not available
function generateSlug(title: string): string {
  return title
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
}

const NO_COURSES: Course[] = []

export default function LearnClient({
  ceLevelFloor,
  policy = getAccessPolicy(null),
}: {
  ceLevelFloor?: number
  policy?: AccessPolicy
}) {
  const { isSignedIn, isLoaded } = useAuth()
  const hydrated = useHydrated()
  const t = useTranslations()
  const locale = useLocale()
  const router = useRouter()
  const { showToast } = useToast()

  // Real per-user course progress (derived from user_progress on the backend).
  const { courseProgress } = useCourseProgress()

  // Cached course list (local PowerSync DB first, API fallback): a revisit
  // renders at once and refreshes in the background.
  const { data, error: coursesError, isLoading } = useLocalCourses<Course>(locale, isSignedIn === true)
  const courses = data ?? NO_COURSES
  const error = coursesError ? (coursesError instanceof Error ? coursesError.message : 'Unknown error') : null

  useEffect(() => {
    if (!(coursesError instanceof ApiError)) return
    if (coursesError.status === 429) {
      showToast(t('learn.errors.tooManyRequests'), 'error')
    } else if (coursesError.status === 408) {
      showToast(t('learn.errors.requestTimeout'), 'error')
    } else if (coursesError.status === 0) {
      showToast(t('learn.errors.networkError'), 'error')
    }
  }, [coursesError, showToast, t])

  // Transform courses for LessonPath component
  const lessonPathCourses = useMemo(() => {
    const sortedCourses = [...courses].sort((a, b) => a.order_index - b.order_index)
    const gatingCourses = sortedCourses.map((c) => ({ id: c.id, order_index: c.order_index }))

    // Restricted (frozen/expired) members are capped at their current level.
    const restrictedCeiling = resolveRestrictedCeiling(policy, gatingCourses, courseProgress)

    const lockStates = computeLockStates(gatingCourses, courseProgress, ceLevelFloor, restrictedCeiling)
    // Without the ceiling — anything locked here but unlocked below was locked
    // *by the restriction*, so it gets the distinct "membership" treatment.
    const baseLockStates = computeLockStates(gatingCourses, courseProgress, ceLevelFloor)

    return sortedCourses
      .map((course) => {
        const progress = courseProgress[course.id]
        const isLocked = lockStates[course.id] ?? false
        const isCeilingLocked = isLocked && !(baseLockStates[course.id] ?? false)

        return {
          id: course.id,
          slug: course.slug || generateSlug(course.title),
          title: course.title,
          level: course.level,
          progress: progress?.progress || 0,
          isLocked,
          isCeilingLocked,
          lessons: [] // Lessons loaded on course page
        }
      })
  }, [courses, courseProgress, ceLevelFloor, policy])

  // The server always renders the skeleton (Clerk isn't loaded there). Hydration
  // must render it too: on a slow load Clerk can be ready before this boundary
  // hydrates, and switching to the sign-in card then is React #418.
  if (!hydrated || isLoading || !isLoaded) {
    return <LearnLoading />
  }

  if (!isSignedIn) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl shadow-lg p-8 max-w-md text-center">
          <Image src="/static/images/chesster-logo-v3.png" alt="Chesster" width={64} height={64} className="w-16 h-16 mx-auto mb-4" />
          <h1 className="text-2xl font-bold text-gray-900 mb-2">{t('learn.startJourney')}</h1>
          <p className="text-gray-600 mb-6">
            {t('learn.signInPrompt')}
          </p>
          <SignInButton mode="modal">
            <button className="w-full bg-brand-600 hover:bg-brand-700 text-white font-semibold py-3 px-6 rounded-full transition-colors">
              {t('learn.signInToLearn')}
            </button>
          </SignInButton>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gray-50 animate-page-enter">
      {/* Header */}
      <div data-ce-s2-hero>
        <div className="max-w-[720px] mx-auto px-4 pt-2 md:pt-6">
          <h1 className="text-3xl md:text-4xl font-bold tracking-tight text-gray-900">{t('learn.title')}</h1>
          <p className="text-gray-500 mt-1">{t('learn.subtitle')}</p>
        </div>
      </div>

      <div className="max-w-[720px] mx-auto px-4 py-6">
        {/* Mascot welcome */}
        <div className="mb-6">
          <SpeechBubble mood="encouraging" mascotSize="sm">
            {t('mascot.messages.followPath')}
          </SpeechBubble>
        </div>

        {/* The Database has no tab — Learn is its entry point on phones. */}
        <Link
          href="/database"
          data-ce-card
          className="mb-6 flex items-center gap-3 rounded-2xl bg-white border border-gray-200 px-4 py-3 shadow-sm transition-colors hover:border-brand-300 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-500/40"
        >
          <span data-ce-icon="circle" className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
            <Library className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-gray-900">{t('learn.databaseEntry.title')}</span>
            <span className="block truncate text-xs text-gray-500">{t('learn.databaseEntry.description')}</span>
          </span>
          <ChevronRight className="h-5 w-5 flex-shrink-0 text-gray-400" aria-hidden="true" />
        </Link>

        {error && (
          <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl mb-6">
            {error}
          </div>
        )}

        {/* Single continuous course path */}
        {lessonPathCourses.length > 0 ? (
          /* Same parchment card as the home Learning Journey; unstyled outside CE. */
          <div data-ce-card="tile" data-ce-journey data-testid="learning-journey-card">
            <LessonPath
              courses={lessonPathCourses}
              ceilingHint={t('access.learnCeiling.hint')}
              onCeilingLockClick={() =>
                router.replace('/learn?locked=level', { scroll: false })
              }
            />
          </div>
        ) : (
          <div className="text-center text-gray-500 bg-white rounded-2xl p-8">
            <p className="text-lg">{t('dashboard.noCourses')}</p>
            <p className="mt-2 text-sm">{t('dashboard.checkBack')}</p>
          </div>
        )}
      </div>
    </div>
  )
}
