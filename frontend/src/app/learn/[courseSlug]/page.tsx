'use client'

import { useEffect, useMemo } from 'react'
import { useAuth, SignInButton } from '@clerk/nextjs'
import { useParams } from 'next/navigation'
import Link from 'next/link'
import { useTranslations, useLocale } from 'next-intl'
import CourseLoading from './loading'
import { ApiError } from '@/lib/api'
import { courseDetailQuery } from '@/lib/cache/queries'
import { useQueryDef } from '@/lib/cache/useCachedQuery'
import { useToast } from '@/components/ToastProvider'
import { warmHandlers, warmWhenIdle } from '@/lib/cache/warmup'
import Breadcrumbs from '@/components/Breadcrumbs'

interface Course {
  id: string
  title: string
  description: string
  level: string
  slug: string
}

interface Module {
  id: string
  title: string
  description: string
  order_index: number
}

interface Lesson {
  id: string
  module_id: string
  title: string
  slug: string
  lesson_type: string
  order_index: number
  requires_lesson_id: string | null
}

interface Progress {
  status: string
  completed_at: string | null
}

interface CourseData {
  course: Course | null
  modules: Module[]
  lessons: Record<string, Lesson[]>
  progress: Record<string, Progress>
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

export default function CoursePage() {
  const params = useParams()
  const courseSlug = params?.courseSlug as string
  const { isLoaded, isSignedIn } = useAuth()
  const t = useTranslations()
  const locale = useLocale()
  const { showToast } = useToast()

  // Cached per course + locale: a revisit renders the last-seen module list
  // at once and refreshes in the background. Lesson progress mutations
  // invalidate it (lib/cache/invalidation.ts).
  const { data, error: fetchError, isLoading, refetch } = useQueryDef(
    courseSlug && isLoaded && isSignedIn ? courseDetailQuery<CourseData>(courseSlug, locale) : null,
  )
  // A failed background refresh keeps showing the cached course.
  const error = data
    ? null
    : fetchError instanceof ApiError && fetchError.status === 401
      ? new Error('Session expired')
      : fetchError
        ? new Error('Failed to fetch course data')
        : null

  useEffect(() => {
    if (!(fetchError instanceof ApiError)) return
    if (fetchError.status === 408) {
      showToast(t('learn.errors.requestTimeout'), 'error')
    } else if (fetchError.status === 0) {
      showToast(t('learn.errors.networkError'), 'error')
    }
  }, [fetchError, showToast, t])

  const isLessonUnlocked = (lesson: Lesson): boolean => {
    if (!lesson.requires_lesson_id) return true
    const requiredProgress = data?.progress[lesson.requires_lesson_id]
    return requiredProgress?.status === 'completed'
  }

  const lessonHref = (lesson: Lesson) => `/learn/${courseSlug}/${lesson.slug || generateSlug(lesson.title)}`

  // The "continue" lesson (first unlocked, unfinished one in module order) is
  // the likeliest next click: warm its data once the browser is idle.
  const continueHref = useMemo(() => {
    if (!data) return null
    for (const m of data.modules) {
      for (const l of data.lessons[m.id] ?? []) {
        const unlocked = !l.requires_lesson_id || data.progress[l.requires_lesson_id]?.status === 'completed'
        if (unlocked && data.progress[l.id]?.status !== 'completed') {
          return `/learn/${courseSlug}/${l.slug || generateSlug(l.title)}`
        }
      }
    }
    return null
  }, [data, courseSlug])
  useEffect(() => (continueHref ? warmWhenIdle(continueHref) : undefined), [continueHref])

  // In-place skeleton only on a first visit (cached data renders at once).
  if (!isLoaded || isLoading) {
    return <CourseLoading />
  }

  if (!isSignedIn) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <div className="text-xl text-red-500 mb-4">
            {t('course.signInRequired')}
          </div>
          <SignInButton mode="modal">
            <button className="bg-blue-600 hover:bg-blue-700 text-white font-semibold py-2 px-6 rounded transition-colors">
              {t('common.signIn')}
            </button>
          </SignInButton>
          <div className="mt-4">
            <Link href="/learn" className="text-blue-600 hover:underline">
              ← {t('course.backToDashboard')}
            </Link>
          </div>
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <div className="text-xl text-red-500 mb-4">
            {error.message === 'Session expired'
              ? t('course.sessionExpired')
              : t('course.loadError')}
          </div>
          <button
            onClick={() => refetch()}
            className="bg-blue-600 hover:bg-blue-700 text-white font-semibold py-2 px-6 rounded transition-colors mr-4"
          >
            {t('course.retry')}
          </button>
          <Link href="/learn" className="text-blue-600 hover:underline">
            ← {t('course.backToDashboard')}
          </Link>
        </div>
      </div>
    )
  }

  if (!data?.course) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <div className="text-xl text-red-500 mb-4">{t('course.notFound')}</div>
          <Link href="/learn" className="text-blue-600 hover:underline">
            ← {t('course.backToDashboard')}
          </Link>
        </div>
      </div>
    )
  }

  const { course, modules, lessons, progress } = data

  const getLessonTypeLabel = (type: string) => {
    const types: Record<string, string> = {
      'theory': t('course.lessonTypes.theory'),
      'exercise': t('course.lessonTypes.exercise'),
      'puzzle': t('course.lessonTypes.puzzle')
    }
    return types[type] || type
  }

  const getLevelLabel = (level: string) => {
    const levels: Record<string, string> = {
      'beginner': t('dashboard.levels.beginner'),
      'intermediate': t('dashboard.levels.intermediate'),
      'advanced': t('dashboard.levels.advanced'),
      'master': t('dashboard.levels.master'),
      'expert': t('dashboard.levels.expert')
    }
    return levels[level] || level
  }

  return (
    <div className="container mx-auto px-4 py-8">
      <Breadcrumbs />
      <Link href="/learn" className="text-blue-600 hover:underline mb-4 inline-block">
        ← {t('course.backToDashboard')}
      </Link>

      <div className="mb-8">
        <h1 className="text-4xl font-bold mb-2">{course.title}</h1>
        <p className="text-gray-600 dark:text-gray-300 mb-4">{course.description}</p>
        <span className={`px-3 py-1 rounded-full text-sm ${
          course.level === 'beginner' ? 'bg-green-100 text-green-800' :
          course.level === 'intermediate' ? 'bg-yellow-100 text-yellow-800' :
          course.level === 'master' ? 'bg-purple-100 text-purple-800' :
          course.level === 'expert' ? 'bg-amber-100 text-amber-800' :
          'bg-red-100 text-red-800'
        }`}>
          {getLevelLabel(course.level)}
        </span>
      </div>

      <div className="space-y-8">
        {modules.map((module) => (
          <div key={module.id} className="bg-white dark:bg-gray-800 rounded-lg shadow-lg p-6">
            <h2 className="text-2xl font-bold mb-2">{module.title}</h2>
            <p className="text-gray-600 dark:text-gray-300 mb-4">{module.description}</p>

            <div className="space-y-3">
              {lessons[module.id]?.map((lesson) => {
                const unlocked = isLessonUnlocked(lesson)
                const lessonProgress = progress[lesson.id]
                const isCompleted = lessonProgress?.status === 'completed'

                return (
                  <div
                    key={lesson.id}
                    className={`flex items-center justify-between p-4 rounded-lg border-2 ${
                      !unlocked
                        ? 'bg-gray-100 dark:bg-gray-700 border-gray-300 dark:border-gray-600 opacity-60'
                        : isCompleted
                        ? 'bg-green-50 dark:bg-green-900 border-green-300 dark:border-green-700'
                        : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-600'
                    }`}
                  >
                    <div className="flex items-center space-x-4">
                      {!unlocked && (
                        <span className="text-2xl">🔒</span>
                      )}
                      {isCompleted && (
                        <span className="text-2xl">✅</span>
                      )}
                      <div>
                        <h3 className="font-semibold">{lesson.title}</h3>
                        <span className={`text-sm px-2 py-1 rounded ${
                          lesson.lesson_type === 'theory'
                            ? 'bg-blue-100 text-blue-800'
                            : lesson.lesson_type === 'exercise'
                            ? 'bg-yellow-100 text-yellow-800'
                            : 'bg-purple-100 text-purple-800'
                        }`}>
                          {getLessonTypeLabel(lesson.lesson_type)}
                        </span>
                      </div>
                    </div>

                    {unlocked ? (
                      <Link
                        href={lessonHref(lesson)}
                        {...warmHandlers(lessonHref(lesson))}
                        className="bg-blue-600 hover:bg-blue-700 text-white font-semibold py-2 px-6 rounded transition-colors"
                      >
                        {isCompleted ? t('course.review') : t('course.start')}
                      </Link>
                    ) : (
                      <span className="text-gray-500 text-sm">
                        {t('course.completePreviousToUnlock')}
                      </span>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        ))}
      </div>

      {modules.length === 0 && (
        <div className="text-center text-gray-500 mt-12">
          <p className="text-xl">{t('course.noModules')}</p>
        </div>
      )}
    </div>
  )
}
