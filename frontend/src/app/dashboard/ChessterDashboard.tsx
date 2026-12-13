'use client'

import { useEffect, useState, useMemo } from 'react'
import { useAuth, useUser } from '@clerk/nextjs'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useTranslations, useLocale } from 'next-intl'
import DashboardLoading from './loading'
import { ApiError } from '@/lib/api'
import { coursesQuery, gamificationProfileQuery } from '@/lib/cache/queries'
import { useQueryDef } from '@/lib/cache/useCachedQuery'
import { useToast } from '@/components/ToastProvider'
import { useBackendHealth } from '@/hooks/useBackendHealth'
import { StreakBanner, StreakMini } from '@/components/gamification/StreakBanner'
import { XPDisplay } from '@/components/gamification/XPDisplay'
import { LessonPath } from '@/components/gamification/LessonPath'
import { SpeechBubble } from '@/components/mascot/SpeechBubble'
import TournamentCtaBanner from '@/components/empire/TournamentCtaBanner'
import { useCourseProgress } from '@/hooks/useCourseProgress'
import { useLessonCompletions } from '@/hooks/useLessonCompletions'
import { computeLockStates } from '@/lib/learn-gating'
import type { GamificationProfile } from '@/lib/gamification/profile'
import { deriveProfile, computeDailyStreak, computeWeekDots } from '@/lib/gamification/derived'
import { getDisplayName } from '@/lib/displayName'
import { useSiteTheme } from '@/theme/SiteThemeContext'
import { PieceTile, type ChessPiece } from '@/components/ui/PieceTile'
import { BookOpen, Bot, CircleCheck, Gamepad2, GraduationCap, Hourglass, Library, Puzzle } from 'lucide-react'

interface Course {
  id: string
  title: string
  description: string
  level: 'beginner' | 'intermediate' | 'advanced' | 'master' | 'expert'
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

export default function ChessterDashboard({
  showTournamentCta = false,
}: {
  /**
   * Render the Empire tournament CTA banner above the dashboard. Set only on
   * the chess-empire tenant host (frozen / revoked / no-membership students),
   * where the generic dashboard is the surface they land on.
   */
  showTournamentCta?: boolean
} = {}) {
  const { isSignedIn, isLoaded } = useAuth()
  const { user } = useUser()
  const router = useRouter()
  const t = useTranslations()
  const locale = useLocale()
  const { showToast } = useToast()
  const ce = useSiteTheme() === 'chess-empire'
  const backendHealthy = useBackendHealth()
  // /dashboard is a public route, so the (public) course list is cached for
  // signed-out visitors too.
  const {
    data: coursesData,
    error: coursesError,
    isLoading: loading,
  } = useQueryDef(coursesQuery<Course>(locale), { public: true })
  const courses = coursesData ?? NO_COURSES
  const error = coursesError ? (coursesError instanceof Error ? coursesError.message : 'Unknown error') : null

  // Gate time-of-day / date-dependent output so the SSR render and the FIRST
  // client render are byte-identical (React #418). `new Date()` differs between
  // the UTC server and the user's local timezone, so anything derived from the
  // current time must only be computed after mount.
  const [mounted, setMounted] = useState(false)
  useEffect(() => {
    setMounted(true)
  }, [])

  // Real per-user course progress (derived from user_progress on the backend).
  const {
    courseProgress,
    loading: progressLoading,
    error: progressError,
    refetch: refetchProgress,
  } = useCourseProgress()

  // Raw lesson-completion signal → derived XP/rank/streak for non-linked users.
  const { completions } = useLessonCompletions()

  useEffect(() => {
    if (!(coursesError instanceof ApiError)) return
    if (coursesError.status === 429) {
      showToast('Too many requests — please slow down', 'error')
    } else if (coursesError.status === 408) {
      showToast('Request timed out — try again', 'error')
    } else if (coursesError.status === 0) {
      showToast('Network error — check your connection', 'error')
    }
  }, [coursesError, showToast])

  // Real XP + streak from the gamification profile (§9). Unlinked/non-CE users
  // resolve to a hidden profile — we simply show zeros rather than mock values.
  const { data: profileData } = useQueryDef(
    isSignedIn ? gamificationProfileQuery<GamificationProfile | null>() : null,
  )
  const profile = profileData ?? null

  // Non-linked users derive XP + rank + a DAILY streak from lesson completions;
  // linked users keep their tournament-driven weekly economy (unchanged).
  const derived = useMemo(
    () => deriveProfile(completions.lesson_xp),
    [completions.lesson_xp],
  )
  // The daily streak depends on "today", which is timezone-relative — keep it at
  // 0 until mounted so server and first client render match, then fill it in.
  const derivedStreak = useMemo(
    () => (mounted ? computeDailyStreak(completions.completion_dates, new Date()) : 0),
    [completions.completion_dates, mounted],
  )

  const linked = profile?.linked === true
  // Chess Empire's streak card shows this week's days. Only the daily (lesson) streak has per-day
  // data; the weekly tournament streak of linked students has none, so it gets no dots.
  const weekDots = useMemo(
    () => (ce && mounted && !linked ? computeWeekDots(completions.completion_dates, new Date()) : undefined),
    [ce, mounted, linked, completions.completion_dates],
  )
  const userXP = linked ? profile!.xp : derived.xp
  const streakCount = linked ? profile!.streak.current_weeks : derivedStreak
  const streakUnit: 'weeks' | 'days' = linked ? 'weeks' : 'days'
  const nextMilestone = linked ? profile!.streak.next_milestone : null

  // Transform courses for LessonPath component
  const lessonPathCourses = useMemo(() => {
    const sortedCourses = [...courses].sort((a, b) => a.order_index - b.order_index)
    // No ceLevelFloor here: ChessterDashboard is only shown to non-CE or
    // unlinked users; verified CE students get EmpireHomePage (no LessonPath).
    const lockStates = computeLockStates(
      sortedCourses.map((c) => ({ id: c.id, order_index: c.order_index })),
      courseProgress
    )
    return sortedCourses
      .map((course) => {
        const progress = courseProgress[course.id]
        const isLocked = lockStates[course.id] ?? false

        return {
          id: course.id,
          slug: course.slug || generateSlug(course.title),
          title: course.title,
          level: course.level,
          progress: progress?.progress || 0,
          isLocked,
          lessons: [] // Lessons loaded on course page
        }
      })
  }, [courses, courseProgress])

  // Find current/next course to continue. Prefer a course the user is actually
  // mid-way through; only fall back to the next not-started course, then the first.
  const currentCourse = useMemo(() => {
    const unlocked = lessonPathCourses.filter(c => !c.isLocked)
    return (
      unlocked.find(c => c.progress > 0 && c.progress < 100) ||
      unlocked.find(c => c.progress < 100) ||
      lessonPathCourses[0]
    )
  }, [lessonPathCourses])

  // Progress of the course named on the card. The card's title is a single
  // course, so its count must be that course's own lessons — a global count
  // ("5 / 228" under "Основы шахмат") read as if the course had 228 lessons.
  // The old "0 / 37 next to 1090 XP" confusion came from the card picking the
  // next *unstarted* course; currentCourse now prefers the one in progress.
  const currentCourseProgress = useMemo(() => {
    const cp = currentCourse ? courseProgress[currentCourse.id] : undefined
    const total = cp?.totalLessons || 0
    const completed = Math.min(cp?.completedLessons || 0, total)
    const pct = total > 0 ? Math.round((completed / total) * 100) : 0
    return { completed, total, pct }
  }, [currentCourse, courseProgress])

  const analysisTools = [
    {
      id: 'games',
      title: t('gamesHub.title'),
      description: t('gamesHub.subtitle'),
      icon: Gamepad2,
      piece: 'knight' as ChessPiece,
      href: '/games'
    },
    {
      id: 'coach',
      title: t('dashboard.coach'),
      description: t('dashboard.coachDesc'),
      icon: GraduationCap,
      piece: 'king' as ChessPiece,
      href: '/coach'
    },
    {
      id: 'database',
      title: t('dashboard.database'),
      description: t('dashboard.databaseDesc'),
      icon: Library,
      piece: 'rook' as ChessPiece,
      href: '/database'
    },
    {
      id: 'play',
      title: t('dashboard.playBots'),
      description: t('dashboard.playBotsDesc'),
      icon: Bot,
      piece: 'pawn' as ChessPiece,
      href: '/play'
    }
  ]

  const getLevelTranslation = (level: string) => {
    const levels: Record<string, string> = {
      'beginner': t('dashboard.levels.beginner'),
      'intermediate': t('dashboard.levels.intermediate'),
      'advanced': t('dashboard.levels.advanced'),
      'master': t('dashboard.levels.master'),
      'expert': t('dashboard.levels.expert')
    }
    return levels[level] || level
  }

  const greeting = useMemo(() => {
    const name = getDisplayName(user, t('common.chessPlayer'))

    // Before mount, render a stable, time-agnostic greeting so SSR and the first
    // client render are identical; swap to the time-aware word once mounted.
    if (!mounted) return `${name}!`

    const hour = new Date().getHours()
    if (hour < 12) return `${t('mascot.greeting.morning')}, ${name}!`
    if (hour < 18) return `${t('mascot.greeting.afternoon')}, ${name}!`
    return `${t('mascot.greeting.evening')}, ${name}!`
  }, [user, t, mounted])

  const mascotMessage = useMemo(() => {
    if (streakCount >= 7) return t('mascot.messages.onFire')
    if (streakCount >= 3) return t('mascot.messages.greatConsistency')
    if (currentCourse?.progress === 0) return t('mascot.messages.readyToStart')
    return t('mascot.messages.welcomeBack')
  }, [streakCount, currentCourse?.progress, t])

  if (loading || !isLoaded) {
    return <DashboardLoading />
  }

  return (
    <div className="min-h-screen bg-gray-50 animate-page-enter">
      {/* Header with streak and XP */}
      <div data-ce-s2-hero>
        <div className="max-w-[1080px] mx-auto px-4 pt-6">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-4">
              <StreakMini streakDays={streakCount} />
              <XPDisplay xp={userXP} size="md" />
            </div>
          </div>

          <h1 className="text-3xl md:text-4xl font-bold tracking-tight text-gray-900">{greeting}</h1>
          <p className="text-gray-500 mt-1">
            {userXP.toLocaleString()} {t('gamification.xp')}
          </p>
        </div>
      </div>

      {showTournamentCta && (
        <div className="max-w-[1080px] mx-auto px-4 pt-6">
          <TournamentCtaBanner />
        </div>
      )}

      <div className="max-w-[1080px] mx-auto px-4 py-6 md:grid md:grid-cols-2 lg:grid-cols-3 md:gap-6 md:items-start">
        {backendHealthy === false && (
          <div className="bg-brand-50 border border-brand-200 rounded-xl p-3 mb-4 text-center md:col-span-2 lg:col-span-3">
            <p className="text-brand-700 text-sm">
              ♞ Some features may be temporarily unavailable. We&apos;re working on it!
            </p>
          </div>
        )}

        {/* Mascot greeting */}
        <div className="mb-6 md:col-span-2 lg:col-span-3">
          <SpeechBubble mood={streakCount >= 3 ? 'celebrating' : 'happy'} mascotSize="sm">
            {mascotMessage}
          </SpeechBubble>
        </div>

        {/* Continue Learning Card. Progress is fetched separately from the course
            list, so never render numbers from a failed/pending fetch: show a
            skeleton while loading and a retry state on error instead of stale 0s. */}
        {currentCourse && (
          <div className="mb-8 md:col-span-1 lg:col-span-2" data-testid="continue-learning">
            {progressLoading ? (
              <div
                className="block bg-white rounded-2xl shadow-md p-4 border-2 border-brand-200"
                data-testid="continue-learning-loading"
                aria-busy="true"
              >
                <div className="animate-pulse">
                  <div className="flex items-center justify-between mb-3">
                    <div className="h-4 w-32 bg-gray-200 rounded" />
                    <div className="h-5 w-16 bg-gray-200 rounded-full" />
                  </div>
                  <div className="h-6 w-48 bg-gray-200 rounded mb-3" />
                  <div className="h-3 w-full bg-gray-200 rounded-full" />
                  <div className="mt-4 h-4 w-40 bg-gray-200 rounded" />
                </div>
              </div>
            ) : progressError ? (
              <div
                className="block bg-white rounded-2xl shadow-md p-4 border-2 border-brand-200"
                data-testid="continue-learning-error"
              >
                <span className="text-sm font-medium text-brand-600 uppercase tracking-wide">
                  {t('dashboard.continueLearning')}
                </span>
                <p className="mt-2 text-sm text-gray-600">{t('dashboard.progressLoadError')}</p>
                <button
                  type="button"
                  onClick={refetchProgress}
                  className="mt-3 px-4 py-2 rounded-full bg-brand-600 text-white text-sm font-semibold hover:bg-brand-700 transition-colors active:scale-95"
                >
                  {t('dashboard.retry')}
                </button>
              </div>
            ) : (
              <Link
                href="/learn"
                data-ce-card="tint"
                className="block bg-white rounded-2xl shadow-md p-4 border-2 border-brand-200 hover:border-brand-400 transition-all hover:shadow-lg"
              >
                <div className="flex items-center justify-between mb-3">
                  <span className="text-sm font-medium text-brand-600 uppercase tracking-wide">
                    {t('dashboard.continueLearning')}
                  </span>
                  <span className="px-2 py-1 rounded-full text-xs font-medium bg-brand-100 text-brand-700">
                    {getLevelTranslation(currentCourse.level)}
                  </span>
                </div>

                <h2 className="text-xl font-bold text-gray-900 mb-2">{currentCourse.title}</h2>

                <div className="flex items-center gap-3">
                  <div className="flex-1 h-3 bg-gray-200 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-brand-600 rounded-full transition-all duration-500"
                      style={{ width: `${currentCourseProgress.pct}%` }}
                    />
                  </div>
                  <span className="text-sm font-semibold text-gray-600">
                    {currentCourseProgress.pct}%
                  </span>
                </div>

                <div className="mt-4 flex items-center justify-between">
                  <span className="text-sm text-gray-500">
                    {currentCourseProgress.completed} / {currentCourseProgress.total} {t('dashboard.lessonsCompleted')}
                  </span>
                  <span className="text-brand-600 font-semibold flex items-center gap-1">
                    {t('actions.continue')} →
                  </span>
                </div>
              </Link>
            )}
          </div>
        )}

        {/* Streak Banner (expandable) — sits to the right of the Continue Learning card */}
        <div className="mb-8 md:col-span-1 lg:col-span-1">
          <StreakBanner
            streakDays={streakCount}
            unit={streakUnit}
            nextMilestone={nextMilestone}
            weekDots={weekDots}
          />
        </div>

        {/* Quick Actions — 2-col on phones, one row of 4 on desktop, below the Continue Learning / streak row */}
        <div className="mb-8 md:col-span-2 lg:col-span-3">
          <h2 className="text-lg font-bold text-gray-900 mb-4">{t('dashboard.quickActions')}</h2>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 stagger-children">
            {analysisTools.map((tool, i) => ce ? (
              <PieceTile key={tool.id} href={tool.href} label={tool.title} icon={tool.icon} piece={tool.piece} sweep={i} />
            ) : (
              <Link
                key={tool.id}
                href={tool.href}
                className="bg-white border border-gray-200 text-gray-900 rounded-card p-4 text-center hover:border-brand-300 transition-colors active:scale-95"
              >
                <tool.icon className="h-8 w-8 mb-2 text-brand-600" aria-hidden />
                <div className="text-sm font-medium leading-tight">{tool.title}</div>
              </Link>
            ))}
          </div>
        </div>

        {/* Learning Path */}
        <div className="mb-8 md:col-span-2 lg:col-span-3">
          <h2 className="text-lg font-bold text-gray-900 mb-4">{t('dashboard.learningJourney')}</h2>

          {error && (
            <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl mb-6">
              {t('dashboard.errorLoading')}: {error}
            </div>
          )}

          {lessonPathCourses.length > 0 ? (
            <div data-ce-card="tile" data-testid="learning-journey-card" className="bg-white rounded-2xl shadow-md p-6">
              <LessonPath courses={lessonPathCourses} />
            </div>
          ) : (
            <div className="text-center text-gray-500 bg-white rounded-2xl p-8">
              <p className="text-lg">{t('dashboard.noCourses')}</p>
              <p className="mt-2 text-sm">{t('dashboard.checkBack')}</p>
            </div>
          )}
        </div>

        {/* Daily Goals / Achievements teaser */}
        <div data-ce-card className="bg-white rounded-2xl shadow-md p-6 mb-8 md:col-span-2 lg:col-span-3">
          <h2 className="text-lg font-bold text-gray-900 mb-4">{t('dashboard.todaysGoals')}</h2>
          <div className="space-y-3">
            <div className="flex items-center justify-between p-3 bg-gray-50 rounded-xl">
              <div className="flex items-center gap-3">
                <div data-ce-icon className="w-10 h-10 bg-brand-100 rounded-full flex items-center justify-center">
                  {streakCount > 0
                    ? <CircleCheck className="h-5 w-5 text-brand-600" aria-hidden />
                    : <Hourglass className="h-5 w-5 text-brand-600" aria-hidden />}
                </div>
                <div>
                  <div className="font-medium text-gray-900">{t('dashboard.practiceToday')}</div>
                  <div className="text-sm text-gray-500">{t('dashboard.keepStreakAlive')}</div>
                </div>
              </div>
              <span className="text-xs font-medium text-brand-600 bg-brand-50 px-2 py-1 rounded-full">
                +5 {t('gamification.xp')}
              </span>
            </div>

            <div className="flex items-center justify-between p-3 bg-gray-50 rounded-xl">
              <div className="flex items-center gap-3">
                <div data-ce-icon className="w-10 h-10 bg-brand-100 rounded-full flex items-center justify-center">
                  <BookOpen className="h-5 w-5 text-brand-600" aria-hidden />
                </div>
                <div>
                  <div className="font-medium text-gray-900">{t('dashboard.completeLesson')}</div>
                  <div className="text-sm text-gray-500">{t('dashboard.learnSomethingNew')}</div>
                </div>
              </div>
              <span className="text-xs font-medium text-brand-600 bg-brand-50 px-2 py-1 rounded-full">
                +10 {t('gamification.xp')}
              </span>
            </div>

            <div className="flex items-center justify-between p-3 bg-gray-50 rounded-xl">
              <div className="flex items-center gap-3">
                <div data-ce-icon className="w-10 h-10 bg-brand-100 rounded-full flex items-center justify-center">
                  <Puzzle className="h-5 w-5 text-brand-600" aria-hidden />
                </div>
                <div>
                  <div className="font-medium text-gray-900">{t('dashboard.solvePuzzles')}</div>
                  <div className="text-sm text-gray-500">{t('dashboard.sharpenTactics')}</div>
                </div>
              </div>
              <span className="text-xs font-medium text-brand-600 bg-brand-50 px-2 py-1 rounded-full">
                +15 {t('gamification.xp')}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
