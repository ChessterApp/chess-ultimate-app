'use client'

import { useEffect, useState, useRef } from 'react'
import { useAuth, SignInButton } from '@clerk/nextjs'
import { apiFetch, ApiError } from '@/lib/api'
import { useToast } from '@/components/ToastProvider'
import { useParams, useRouter } from 'next/navigation'
import ReactMarkdown from 'react-markdown'
import { useTranslations, useLocale } from 'next-intl'
import { AnimatedChessBoard, PuzzleSequence } from '@/components/chess'
import type { BoardStateReport, TutorPuzzleContext } from '@/components/chess'
import LessonLoading from './loading'
import { courseDetailQuery, lessonQuery } from '@/lib/cache/queries'
import { fetchQuery, fullKey, getData, isFresh, readEntry } from '@/lib/cache/queryCache'
import { useCacheUser } from '@/lib/cache/useCachedQuery'
import { invalidateAfter } from '@/lib/cache/invalidation'
import Link from 'next/link'
import { ChevronDown, ChevronUp, MessageCircle } from 'lucide-react'
import MiniBoard from '@/components/coach/cards/MiniBoard'
import { parseTutorFrame, type TutorDiagram } from '@/lib/tutor-stream'
import Breadcrumbs from '@/components/Breadcrumbs'
import { XPGain } from '@/components/gamification/XPDisplay'
import { CelebrationOverlay, QuickCelebration } from '@/components/gamification/CelebrationOverlay'
import { InlineTip } from '@/components/mascot/SpeechBubble'
import LevelCompleteConversion from '@/components/empire/LevelCompleteConversion'
import { useMembership } from '@/components/providers/MembershipProvider'
import { slugifyTitle } from '@/lib/learn-gating'
import { shouldShowLevelComplete } from '@/lib/level-complete-guard'
import { YOUTUBE_URL_REGEX, canCompleteLesson, lessonHasVideo } from '@/lib/lesson-completion'
import { lessonXp } from '@/lib/gamification/lessonXp'
import { useYouTubeEnded } from '@/hooks/useYouTubeEnded'
import { useLocaleRefresh } from '@/hooks/useLocaleRefresh'
import type { ReactNode } from 'react'
import type { Components } from 'react-markdown'

// Defined at module scope so the component identity is stable across renders.
// An inline `p` renderer creates a new component type on every render, which
// makes React unmount/remount the subtree — destroying the YouTube iframe and
// resetting playback each time the page re-renders (e.g. on Clerk's ~50s
// silent token refresh, chat updates, or XP animations).
const MarkdownParagraph = ({ children }: { children?: ReactNode }) => {
  // Check if paragraph contains only a YouTube URL
  const childArray = Array.isArray(children) ? children : [children]
  const child = childArray[0]
  if (typeof child === 'string') {
    const text = child.trim()
    const match = text.match(YOUTUBE_URL_REGEX)

    if (match) {
      const videoId = match[1]
      return (
        <div style={{ position: 'relative', paddingBottom: '56.25%', height: 0, overflow: 'hidden' }}>
          <iframe
            src={`https://www.youtube.com/embed/${videoId}?enablejsapi=1`}
            style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%' }}
            frameBorder="0"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
          />
        </div>
      )
    }
  }

  // Default paragraph rendering
  return <p>{children}</p>
}

const markdownComponents: Components = {
  p: MarkdownParagraph,
}

interface ArrowData {
  from: string
  path: string[]
}

interface ExerciseSolution {
  arrow?: ArrowData
  targets?: string[]
  requireAll?: boolean
  [key: string]: unknown
}

interface Lesson {
  id: string
  title: string
  content: string
  lesson_type: string
  slug: string
  course_slug: string
  course_title: string
  course_level: string | null
  progress_status: string
  exercise_fen: string | null
  solution_move: string | null
  exercise_type: string | null
  hint_text: string | null
  success_message: string | null
  exercise_solution: ExerciseSolution | null
  has_multiple_puzzles: boolean | null
  puzzle_count: number | null
}

interface Message {
  role: 'user' | 'assistant'
  content: string
  // The lesson's diagram the tutor's answer is about (the `diagram` frame of the tutor stream, 2026-10-20).
  diagram?: TutorDiagram
}

// The lesson's fields the backend localizes; a language switch swaps only these.
const LESSON_TEXT_FIELDS = ['title', 'content', 'hint_text', 'success_message', 'course_title'] as const

function withLessonText(lesson: Lesson, fresh: Lesson): Lesson {
  const next = { ...lesson }
  for (const field of LESSON_TEXT_FIELDS) next[field] = fresh[field] as never
  return next
}

// The squares' colours of the mini-board (the coach's variables are scoped to the coach's pages).
const BOARD_COLOURS = { '--coach-board-light': '#f0d9b5', '--coach-board-dark': '#b58863' } as React.CSSProperties

export default function LessonPage() {
  const params = useParams()
  const courseSlug = params?.courseSlug as string
  const lessonSlug = params?.lessonSlug as string
  const router = useRouter()
  const { getToken, isLoaded, isSignedIn } = useAuth()
  const { policy } = useMembership()
  const t = useTranslations()
  const locale = useLocale()
  const { showToast } = useToast()
  const cacheUser = useCacheUser()
  // A revisit renders the last-seen lesson at once (client data cache) and
  // refreshes it in the background; the chat history always comes fresh.
  const [cachedLesson] = useState(() => getData<Lesson>(lessonQuery(courseSlug, lessonSlug, locale).key))
  const [lesson, setLesson] = useState<Lesson | null>(cachedLesson ?? null)
  // The locale the lesson's text on screen was fetched in.
  const [lessonLocale, setLessonLocale] = useState<string | null>(cachedLesson ? locale : null)
  const [messages, setMessages] = useState<Message[]>([])
  const [inputMessage, setInputMessage] = useState('')
  const [sendingMessage, setSendingMessage] = useState(false)
  const [completingLesson, setCompletingLesson] = useState(false)
  const [loading, setLoading] = useState(!cachedLesson)
  // A message key, translated at render so it follows a language switch.
  const [error, setError] = useState<string | null>(null)
  const [isChatExpanded, setIsChatExpanded] = useState(true)
  const chatContentRef = useRef<HTMLDivElement>(null)
  // The lesson whose chat history was requested (once per lesson).
  const chatHistoryFor = useRef<string | null>(null)
  // Latest puzzle context (multi- or single-puzzle) lifted from the board
  // components, sent to the AI tutor with each chat message.
  const puzzleContextRef = useRef<TutorPuzzleContext | null>(null)

  // Gamification state
  const [showXPGain, setShowXPGain] = useState(false)
  const [xpEarned, setXpEarned] = useState(0)
  const [showCelebration, setShowCelebration] = useState(false)
  const [showQuickCelebration, setShowQuickCelebration] = useState(false)
  const [quickCelebrationMessage, setQuickCelebrationMessage] = useState('')
  // Gates for the "Complete lesson" button (see lib/lesson-completion).
  const [exerciseSolved, setExerciseSolved] = useState(false)
  // Single-exercise hint text shows only after Hint is pressed or a wrong move
  const [hintRevealed, setHintRevealed] = useState(false)
  const contentRef = useRef<HTMLDivElement>(null)
  // Restricted-member level-complete conversion overlay (frozen/expired only).
  const [conversion, setConversion] = useState<{ level: number; nextTitle: string | null } | null>(null)

  useEffect(() => {
    async function fetchLesson() {
      try {
        // Wait for auth to be loaded
        if (!isLoaded) return

        if (!isSignedIn) {
          setError('lesson.signInRequired')
          setLoading(false)
          return
        }

        const token = await getToken()

        if (!token) {
          setError('lesson.authError')
          setLoading(false)
          return
        }

        const apiUrl = process.env.NEXT_PUBLIC_API_URL
        const headers = { 'Authorization': `Bearer ${token}` }

        // Chat history loads alongside but never holds the lesson back: the
        // board and text render as soon as the lesson arrives, and the history
        // is placed above anything typed meanwhile.
        const chatFor = `${courseSlug}/${lessonSlug}`
        if (chatHistoryFor.current !== chatFor) {
          chatHistoryFor.current = chatFor
          apiFetch<any>(`${apiUrl}/api/learn/${courseSlug}/${lessonSlug}/chat?locale=${locale}`, { headers })
            .then((chatData) => {
              const history: Message[] = chatData?.messages || []
              if (history.length > 0) setMessages(prev => [...history, ...prev])
            })
            .catch(() => {})
        }

        let progressStatus: string | undefined
        try {
          const def = lessonQuery<Lesson>(courseSlug, lessonSlug, locale)
          const key = cacheUser ? fullKey(cacheUser, def.key) : null
          // Joins a hover warm-up already in flight; skips the request when
          // the cached copy is fresh.
          const lessonData = key && isFresh(key, 15_000)
            ? readEntry<Lesson>(key).data!
            : key
              ? await fetchQuery(key, def.fetcher, { getToken })
              : await def.fetcher(getToken)

          setLesson(lessonData)
          setLessonLocale(locale)
          progressStatus = lessonData.progress_status
          setError(null)
          setLoading(false)
        } catch (e) {
          if (e instanceof ApiError && e.status === 401) {
            setError('lesson.sessionExpired')
            setLoading(false)
            return
          }
          throw e
        }

        // Mark lesson as in progress (fire-and-forget, don't block rendering).
        // A finished lesson stays finished — re-opening it sends nothing.
        if (progressStatus !== 'completed') {
          apiFetch(`${apiUrl}/api/learn/${courseSlug}/${lessonSlug}/progress?locale=${locale}`, {
            method: 'POST',
            headers: { ...headers, 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: 'in_progress' })
          })
            .then(() => invalidateAfter('lessonStarted'))
            .catch(err => console.warn('Failed to update progress:', err))
        }

      } catch (err) {
        console.error('Failed to fetch lesson:', err)
        // A failed background refresh keeps the cached lesson on screen.
        if (!cachedLesson) setError('lesson.loadError')
        if (err instanceof ApiError) {
          if (err.status === 408) {
            showToast(t('learn.errors.requestTimeout'), 'error')
          } else if (err.status === 0) {
            showToast(t('learn.errors.networkError'), 'error')
          }
        }
      } finally {
        setLoading(false)
      }
    }

    if (courseSlug && lessonSlug && isLoaded) {
      fetchLesson()
    }
  }, [courseSlug, lessonSlug, getToken, isLoaded, isSignedIn, cacheUser, cachedLesson])

  // A language switch refreshes the lesson's text in place: the board, the
  // solved/hint state, the chat and the progress stay as they are.
  useLocaleRefresh(
    locale,
    lessonLocale,
    async (next) => {
      const token = await getToken()
      return apiFetch<Lesson>(
        `${process.env.NEXT_PUBLIC_API_URL}/api/learn/${courseSlug}/${lessonSlug}?locale=${next}`,
        { headers: { 'Authorization': `Bearer ${token}` } },
      )
    },
    (fresh, next) => {
      setLesson(prev => (prev?.id === fresh.id ? withLessonText(prev, fresh) : prev))
      setLessonLocale(next)
    },
  )

  const sendMessage = async () => {
    if (!inputMessage.trim() || sendingMessage) return

    setSendingMessage(true)
    const userMessage = inputMessage
    setInputMessage('')

    // Optimistically add the user message and an empty assistant bubble that
    // fills in as SSE deltas arrive (mirrors the AI Coach chat client).
    setMessages(prev => [
      ...prev,
      { role: 'user', content: userMessage },
      { role: 'assistant', content: '' },
    ])

    try {
      const token = await getToken()
      const response = await fetch(
        `/api/tutor/${courseSlug}/${lessonSlug}/chat`,
        {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            message: userMessage,
            ...(puzzleContextRef.current ? { puzzle_context: puzzleContextRef.current } : {}),
          })
        }
      )

      if (!response.ok || !response.body) {
        throw new Error(`HTTP ${response.status}`)
      }

      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      let fullContent = ''
      let hadError = false

      const applyDelta = (line: string) => {
        const frame = parseTutorFrame(line)
        if (!frame) return
        if (typeof frame.delta === 'string') {
          fullContent += frame.delta
          setMessages(prev =>
            prev.map((m, i) =>
              i === prev.length - 1 ? { ...m, content: fullContent } : m
            )
          )
        }
        if (frame.diagram) {
          // The lesson's diagram the answer is about: drawn beside the answer (2026-10-20).
          const diagram = frame.diagram
          setMessages(prev =>
            prev.map((m, i) => (i === prev.length - 1 ? { ...m, diagram } : m))
          )
        }
        if (frame.error) {
          hadError = true
        }
      }

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n')
        buffer = lines.pop() || ''
        for (const line of lines) applyDelta(line)
      }
      if (buffer) applyDelta(buffer)

      if (hadError || !fullContent) {
        throw new Error('tutor stream failed')
      }
    } catch (err) {
      console.error('Failed to send message:', err)
      showToast(t('learn.errors.sendMessageFailed'), 'error')
      // Revert optimistic update (user + assistant bubbles) on error
      setMessages(prev => prev.slice(0, -2))
    } finally {
      setSendingMessage(false)
    }
  }

  // Saves the completion on the server. Returns false when it was not saved.
  const saveCompletion = async (): Promise<boolean> => {
    try {
      const token = await getToken()
      await apiFetch(
        `${process.env.NEXT_PUBLIC_API_URL}/api/learn/${courseSlug}/${lessonSlug}/progress?locale=${locale}`,
        {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ status: 'completed' })
        }
      )
      // Progress, course checkmarks, XP/coins/standings all moved.
      void invalidateAfter('lessonCompleted')
      // Warm the course page the celebration redirects to.
      if (cacheUser) {
        const course = courseDetailQuery(courseSlug, locale)
        fetchQuery(fullKey(cacheUser, course.key), course.fetcher, { getToken }).catch(() => {})
      }
      return true
    } catch (err) {
      console.error('Failed to mark lesson complete:', err)
      const notSolved = err instanceof ApiError && err.status === 409
      showToast(t(notSolved ? 'learn.errors.exerciseNotSolved' : 'learn.errors.saveProgressFailed'), 'error')
      if (notSolved) setExerciseSolved(false)
      return false
    }
  }

  // Build tutor puzzle context for a single-puzzle lesson from the lesson
  // fields + live board state, storing it for the next chat message.
  const handleSingleBoardStateChange = (bs: BoardStateReport) => {
    setHintRevealed(bs.hintRevealed)
    if (!lesson) return
    const solutionMove = lesson.solution_move || undefined
    const puzzle = {
      order_index: 1,
      fen: lesson.exercise_fen || bs.currentFen,
      solution_move: solutionMove,
      solution_line: solutionMove ? [solutionMove] : undefined,
      hint_text: lesson.hint_text || undefined,
      completed: bs.solved,
      attempts: bs.attempts,
    }
    puzzleContextRef.current = {
      mode: 'single',
      current_index: 1,
      total_count: 1,
      current_puzzle: puzzle,
      current_board_fen: bs.currentFen,
      puzzles: [puzzle],
    }
  }

  // Handle correct move in exercise: unlock the button and save the completion
  // quietly (XP is shown once, when the lesson is completed with the button).
  const handleCorrectMove = async () => {
    setQuickCelebrationMessage(t('lesson.greatMove'))
    setShowQuickCelebration(true)
    setExerciseSolved(true)
    await saveCompletion()
  }

  // When a RESTRICTED member finishes their current level, return the level +
  // next-level title for the conversion screen; null otherwise (normal flow).
  // Guarded to fire once per course via localStorage. Best-effort — any failure
  // falls back to the normal celebration + redirect.
  const resolveLevelCompletion = async (): Promise<{ level: number; nextTitle: string | null } | null> => {
    try {
      const token = await getToken()
      const apiUrl = process.env.NEXT_PUBLIC_API_URL
      const headers = { Authorization: `Bearer ${token}` }
      const [courses, progress] = await Promise.all([
        apiFetch<Array<{ id: string; title: string; slug?: string; order_index: number }>>(
          `${apiUrl}/api/courses?locale=${locale}`, { headers }
        ),
        apiFetch<Record<string, { progress: number }>>(
          `${apiUrl}/api/courses/progress`, { headers }
        ),
      ])
      const sorted = [...courses].sort((a, b) => a.order_index - b.order_index)
      const idx = sorted.findIndex((c) => (c.slug || slugifyTitle(c.title)) === courseSlug)
      if (idx === -1) return null

      const current = sorted[idx]
      // Only fire once the whole course is complete.
      if ((progress[current.id]?.progress ?? 0) !== 100) return null
      // Nothing to convert to if there is no next level.
      const next = sorted[idx + 1]
      if (!next) return null

      // Once per course completion (guards against re-firing on revisits).
      if (!shouldShowLevelComplete(current.id)) return null

      return { level: idx + 1, nextTitle: next.title }
    } catch {
      return null
    }
  }

  const completeLessonAndRedirect = async () => {
    if (completingLesson) return

    setCompletingLesson(true)
    try {
      if (!(await saveCompletion())) {
        setCompletingLesson(false)
        return
      }

      // XP only for the first completion — a finished lesson is never counted twice.
      if (!alreadyCompleted) {
        setXpEarned(xp)
        setShowXPGain(true)
      }

      // A restricted member who just finished their current level gets the
      // endowed-progress conversion screen instead of the plain redirect.
      if (policy.mode === 'restricted') {
        const conv = await resolveLevelCompletion()
        if (conv) {
          setConversion(conv)
          return
        }
      }

      // Show celebration overlay before redirecting
      setShowCelebration(true)
    } catch (err) {
      console.error('Failed to complete lesson:', err)
      setCompletingLesson(false)
    }
  }

  const handleCelebrationClose = () => {
    setShowCelebration(false)
    setCompletingLesson(false)
    router.push(`/learn/${courseSlug}`)
  }

  const alreadyCompleted = lesson?.progress_status === 'completed'
  const xp = lesson ? lessonXp(lesson.lesson_type, lesson.course_level) : 0
  const hasMultiPuzzles = !!(lesson?.has_multiple_puzzles && lesson.puzzle_count && lesson.puzzle_count > 0)
  const hasSinglePuzzle = !!(!lesson?.has_multiple_puzzles && lesson?.exercise_fen && (lesson.solution_move || lesson.exercise_solution?.targets))
  const hasVideo = lessonHasVideo(lesson?.content)
  const gate = {
    alreadyCompleted,
    hasExercise: lesson?.lesson_type === 'exercise' && (hasMultiPuzzles || hasSinglePuzzle),
    exerciseSolved,
    hasVideo,
  }
  const videoDone = useYouTubeEnded(contentRef, hasVideo && !alreadyCompleted && !gate.hasExercise)
  const canComplete = canCompleteLesson({ ...gate, videoDone })

  if (loading || !isLoaded) {
    return <LessonLoading />
  }

  if (error || !isSignedIn) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <div className="text-xl text-red-500 mb-4">
            {t(error ?? 'lesson.signInRequired')}
          </div>
          <SignInButton mode="modal">
            <button className="bg-blue-600 hover:bg-blue-700 text-white font-semibold py-2 px-6 rounded transition-colors">
              {t('common.signIn')}
            </button>
          </SignInButton>
          <div className="mt-4">
            <Link href={`/learn/${courseSlug}`} className="text-blue-600 hover:underline">
              ← {t('lesson.backToCourse')}
            </Link>
          </div>
        </div>
      </div>
    )
  }

  if (!lesson) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <div className="text-xl text-red-500 mb-4">{t('lesson.notFound')}</div>
          <Link href={`/learn/${courseSlug}`} className="text-blue-600 hover:underline">
            ← {t('lesson.backToCourse')}
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="container mx-auto px-4 py-8">
      <Breadcrumbs />
      <Link
        href={`/learn/${courseSlug}`}
        className="inline-block text-blue-600 hover:underline mb-4"
      >
        ← {t('lesson.backTo', { course: lesson.course_title || t('lesson.course') })}
      </Link>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Lesson Content */}
        <div className="lg:col-span-2 bg-white dark:bg-gray-800 rounded-lg shadow-lg p-6">
          <h1 className="text-3xl font-bold mb-4">{lesson.title}</h1>

          <span className={`inline-block px-3 py-1 rounded-full text-sm mb-6 ${
            lesson.lesson_type === 'theory'
              ? 'bg-blue-100 text-blue-800'
              : lesson.lesson_type === 'exercise'
              ? 'bg-yellow-100 text-yellow-800'
              : 'bg-purple-100 text-purple-800'
          }`}>
            {t(`course.lessonTypes.${lesson.lesson_type}`)}
          </span>

          <div ref={contentRef} className="prose dark:prose-invert max-w-none mb-6">
            <ReactMarkdown
              components={markdownComponents}
            >
              {lesson.content}
            </ReactMarkdown>
          </div>

          {/* Multi-puzzle lesson - show PuzzleSequence */}
          {hasMultiPuzzles && (
            <div className="mb-6">
              <h3 className="font-semibold mb-4">
                {t('lesson.practicePuzzles', { count: lesson.puzzle_count ?? 0 })}
              </h3>
              <PuzzleSequence
                courseSlug={courseSlug}
                lessonSlug={lessonSlug}
                getToken={getToken}
                onAllCompleteChange={setExerciseSolved}
                onPuzzleContextChange={(ctx) => { puzzleContextRef.current = ctx }}
              />
            </div>
          )}

          {/* Single puzzle lesson - show AnimatedChessBoard directly */}
          {hasSinglePuzzle && lesson.exercise_fen && (
            <div className="mb-6">
              <InlineTip message={t('mascot.messages.findBestMove')} mood="thinking" variant="compact" />
              <div className="mt-4">
                <AnimatedChessBoard
                  fen={lesson.exercise_fen}
                  solutionMove={lesson.solution_move || undefined}
                  targetSquares={lesson.exercise_solution?.targets}
                  onCorrectMove={handleCorrectMove}
                  onIncorrectMove={(move) => {
                    // Move validation handled internally
                  }}
                  onBoardStateChange={handleSingleBoardStateChange}
                  showHints={true}
                  enableAnimations={true}
                  arrowFromSquare={lesson.exercise_solution?.arrow?.from}
                  arrowPath={lesson.exercise_solution?.arrow?.path}
                  showArrowsOverlay={!lesson.exercise_solution?.targets}
                  showStar={!lesson.exercise_solution?.targets}
                  strictValidation={lesson.exercise_type === 'one_move_puzzle' && !((lesson.exercise_solution?.arrow?.path?.length ?? 0) > 1)}
                  revealHintsOnRequest
                  showLegalDests
                />
              </div>
              {lesson.hint_text && hintRevealed && (
                <InlineTip message={lesson.hint_text} mood="happy" variant="highlight" />
              )}
            </div>
          )}

          <button
            onClick={completeLessonAndRedirect}
            disabled={completingLesson || !canComplete}
            className="w-full bg-gradient-to-r from-green-500 to-green-600 hover:from-green-600 hover:to-green-700 text-white font-semibold py-4 px-6 rounded-xl transition-all shadow-lg hover:shadow-xl active:scale-98 disabled:opacity-50 flex items-center justify-center gap-3"
          >
            {completingLesson ? (
              <>
                <svg className="animate-spin h-5 w-5" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                </svg>
                {t('lesson.completing')}
              </>
            ) : (
              <>
                <span>{t('lesson.completeLesson')}</span>
                <span className="bg-white/20 px-2 py-0.5 rounded-full text-sm">
                  +{xp} XP
                </span>
              </>
            )}
          </button>
        </div>

        {/* AI Chat */}
        <div className="bg-white dark:bg-gray-800 rounded-lg shadow-lg overflow-hidden self-start">
          {/* Header with collapse toggle */}
          <div
            className="flex items-center justify-between p-4 cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-750 transition-colors"
            onClick={() => setIsChatExpanded(!isChatExpanded)}
          >
            <div className="flex items-center gap-2">
              <MessageCircle className="w-5 h-5 text-blue-600" />
              <h2 className="text-xl font-bold">{t('lesson.aiTutor')}</h2>
              {!isChatExpanded && messages.length > 0 && (
                <span className="bg-blue-100 text-blue-600 text-xs font-medium px-2 py-0.5 rounded-full">
                  {messages.length}
                </span>
              )}
            </div>
            <button
              className="p-1.5 rounded-full hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors"
              aria-label={isChatExpanded ? t('lesson.collapseChat') : t('lesson.expandChat')}
            >
              {isChatExpanded ? (
                <ChevronUp className="w-5 h-5 text-gray-500" />
              ) : (
                <ChevronDown className="w-5 h-5 text-gray-500" />
              )}
            </button>
          </div>

          {/* Collapsible content - Messages area */}
          {isChatExpanded && (
            <div className="border-t border-gray-100 dark:border-gray-700">
              <div
                ref={chatContentRef}
                className="h-[50vh] md:h-[400px] overflow-y-auto space-y-4 p-4"
              >
                {messages.length === 0 && (
                  <p className="text-gray-500 text-center mt-8">
                    {t('lesson.aiTutorPrompt')}
                  </p>
                )}

                {messages.map((msg, idx) =>
                  // Hide the empty assistant placeholder used as the SSE
                  // streaming target — the "Thinking..." bubble covers that gap.
                  msg.role === 'assistant' && !msg.content && !msg.diagram ? null : (
                    <div
                      key={idx}
                      className={`p-3 rounded-lg ${
                        msg.role === 'user'
                          ? 'bg-blue-100 dark:bg-blue-900 ml-8'
                          : 'bg-gray-100 dark:bg-gray-700 mr-8'
                      }`}
                    >
                      <div className="font-semibold text-sm mb-1">
                        {msg.role === 'user' ? t('lesson.you') : t('lesson.aiTutor')}
                      </div>
                      {msg.diagram && (
                        <div className="mb-2 flex items-start gap-3" style={BOARD_COLOURS} data-testid="tutor-diagram">
                          <MiniBoard fen={msg.diagram.fen} size={144} orientation="white" label={t('lesson.diagramLabel')} />
                          {msg.diagram.caption && (
                            <p className="text-xs text-gray-600 dark:text-gray-300">{msg.diagram.caption}</p>
                          )}
                        </div>
                      )}
                      <div className="text-sm">{msg.content}</div>
                    </div>
                  )
                )}

                {sendingMessage && !messages[messages.length - 1]?.content && !messages[messages.length - 1]?.diagram && (
                  <div className="bg-gray-100 dark:bg-gray-700 mr-8 p-3 rounded-lg">
                    <div className="font-semibold text-sm mb-1">{t('lesson.aiTutor')}</div>
                    <div className="text-sm">{t('lesson.thinking')}</div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Input - always visible */}
          <div className="flex space-x-2 p-4 border-t border-gray-100 dark:border-gray-700">
            <input
              type="text"
              value={inputMessage}
              onChange={(e) => setInputMessage(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && sendMessage()}
              placeholder={t('lesson.askQuestion')}
              enterKeyHint="send"
              className="flex-1 min-w-0 px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-gray-700 dark:border-gray-600"
              disabled={sendingMessage}
            />
            <button
              onClick={sendMessage}
              disabled={sendingMessage || !inputMessage.trim()}
              className="shrink-0 bg-blue-600 hover:bg-blue-700 text-white px-4 md:px-6 py-2 rounded-lg transition-colors disabled:opacity-50"
            >
              {t('lesson.send')}
            </button>
          </div>
        </div>
      </div>

      {/* Gamification Overlays */}
      {showXPGain && (
        <XPGain amount={xpEarned} onComplete={() => setShowXPGain(false)} />
      )}

      {showQuickCelebration && (
        <QuickCelebration
          message={quickCelebrationMessage}
          icon="✨"
          onComplete={() => setShowQuickCelebration(false)}
        />
      )}

      {showCelebration && (
        <CelebrationOverlay
          type="lessonComplete"
          title={t('gamification.celebration.lessonComplete')}
          subtitle={`${t('lesson.youveCompleted')} "${lesson.title}"`}
          xpGained={xpEarned || undefined}
          onClose={handleCelebrationClose}
          autoClose={false}
        />
      )}

      {conversion && (
        <LevelCompleteConversion
          reason={policy.reason}
          upgradePath={policy.upgradePath}
          level={conversion.level}
          nextLevelTitle={conversion.nextTitle}
          onBackToLearn={() => {
            setConversion(null)
            router.push('/learn')
          }}
        />
      )}
    </div>
  )
}
