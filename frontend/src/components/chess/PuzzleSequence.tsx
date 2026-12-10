'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { AnimatedChessBoard } from '@/components/chess'
import type { BoardStateReport } from '@/components/chess'
import { ChevronLeft, ChevronRight, Check, Trophy, RotateCcw } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { apiFetch, ApiError } from '@/lib/api'
import { useToast } from '@/components/ToastProvider'
import { invalidateAfter } from '@/lib/cache/invalidation'

interface Puzzle {
  id: string
  order_index: number
  fen: string
  solution_move: string
  /** Full multi-move solution line (UCI): user, opponent, user, ... */
  solution_line?: string[]
  hint_text?: string
  completed: boolean
  attempts: number
}

/** A single puzzle as forwarded to the AI tutor (trimmed fields). */
export interface TutorPuzzle {
  order_index: number
  fen: string
  solution_move?: string
  solution_line?: string[]
  hint_text?: string
  completed?: boolean
  attempts?: number
}

/** Puzzle grounding passed up to the lesson page and on to the tutor. */
export interface TutorPuzzleContext {
  mode: 'multi' | 'single' | 'none'
  current_index?: number
  total_count?: number
  current_puzzle?: TutorPuzzle
  /** Live board position including the student's moves this session. */
  current_board_fen?: string
  puzzles: TutorPuzzle[]
}

interface PuzzleSequenceProps {
  courseSlug: string
  lessonSlug: string
  getToken: () => Promise<string | null>
  /** Reports whether every puzzle is solved — on load, on each solve and on reset. */
  onAllCompleteChange?: (complete: boolean) => void
  /**
   * Optional callback reporting the full puzzle context (all puzzles, current
   * puzzle, and live board state) whenever it changes, so the lesson page can
   * give the AI tutor puzzle grounding. Backward compatible.
   */
  onPuzzleContextChange?: (ctx: TutorPuzzleContext) => void
}

/**
 * PuzzleSequence - Lichess-style multi-puzzle component
 *
 * Features:
 * - Numbered puzzle buttons (1-12) instead of dots
 * - Lottie celebration animation on correct move
 * - Auto-advance to next puzzle after animation
 * - Info panel on the right with progress tracking
 */
export default function PuzzleSequence({
  courseSlug,
  lessonSlug,
  getToken,
  onAllCompleteChange,
  onPuzzleContextChange
}: PuzzleSequenceProps) {
  const t = useTranslations('puzzles')
  const tErrors = useTranslations('errors')
  const { showToast } = useToast()
  const [puzzles, setPuzzles] = useState<Puzzle[]>([])
  const [currentIndex, setCurrentIndex] = useState(1)
  const [totalCount, setTotalCount] = useState(0)
  const [completedCount, setCompletedCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [allComplete, setAllComplete] = useState(false)
  const [justSolved, setJustSolved] = useState(false)
  const [resetting, setResetting] = useState(false)
  // Live board state relayed up from AnimatedChessBoard (student's current
  // position + attempts on the active puzzle), forwarded to the AI tutor.
  const [boardState, setBoardState] = useState<BoardStateReport | null>(null)
  // Puzzle whose hint the student has revealed (Hint pressed or a wrong move);
  // keyed by id so a stale report never shows the next puzzle's hint.
  const [hintRevealedId, setHintRevealedId] = useState<string | null>(null)

  const apiUrl = process.env.NEXT_PUBLIC_API_URL

  // Keep the latest callback in a ref so the reporting effect doesn't re-fire
  // just because the parent passed a fresh function identity.
  const onPuzzleContextChangeRef = useRef(onPuzzleContextChange)
  onPuzzleContextChangeRef.current = onPuzzleContextChange

  const onAllCompleteChangeRef = useRef(onAllCompleteChange)
  onAllCompleteChangeRef.current = onAllCompleteChange

  useEffect(() => {
    onAllCompleteChangeRef.current?.(allComplete)
  }, [allComplete])

  // Fetch all puzzles for this lesson
  const fetchPuzzles = useCallback(async () => {
    try {
      const token = await getToken()
      if (!token) return

      const data = await apiFetch<any>(
        `${apiUrl}/api/learn/${courseSlug}/${lessonSlug}/puzzles`,
        {
          headers: { 'Authorization': `Bearer ${token}` }
        }
      )
      setPuzzles(data.puzzles || [])
      setTotalCount(data.total_count || 0)
      setCompletedCount(data.completed_count || 0)
      setCurrentIndex(data.current_index || 1)
      setAllComplete(data.completed_count >= data.total_count && data.total_count > 0)
    } catch (err) {
      console.error('Error fetching puzzles:', err)
      if (err instanceof ApiError) {
        if (err.status === 0) {
          showToast('Network error — check your connection', 'error')
        } else if (err.status === 408) {
          showToast('Request timed out — try again', 'error')
        }
      }
      setError(true)
    } finally {
      setLoading(false)
    }
  }, [apiUrl, courseSlug, lessonSlug, getToken])

  useEffect(() => {
    fetchPuzzles()
  }, [fetchPuzzles])

  // Report the full puzzle context up to the lesson page whenever the puzzle
  // set, the active puzzle, or the live board position changes.
  useEffect(() => {
    const report = onPuzzleContextChangeRef.current
    if (!report || puzzles.length === 0) return

    const current = puzzles.find(p => p.order_index === currentIndex)
    const trim = (p: Puzzle): TutorPuzzle => ({
      order_index: p.order_index,
      fen: p.fen,
      solution_move: p.solution_move,
      solution_line: p.solution_line,
      hint_text: p.hint_text,
      completed: p.completed,
      attempts: p.attempts,
    })

    report({
      mode: 'multi',
      current_index: currentIndex,
      total_count: totalCount,
      current_puzzle: current
        ? { ...trim(current), attempts: boardState?.attempts ?? current.attempts }
        : undefined,
      current_board_fen: boardState?.currentFen ?? current?.fen,
      puzzles: puzzles.map(trim),
    })
  }, [puzzles, currentIndex, totalCount, boardState])

  // Mark current puzzle as complete and show Continue button
  const handlePuzzleComplete = async () => {
    try {
      const token = await getToken()
      if (!token) return

      let data: any
      try {
        data = await apiFetch<any>(
          `${apiUrl}/api/learn/${courseSlug}/${lessonSlug}/puzzles/${currentIndex}/complete`,
          {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${token}`,
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({ attempts: 1 })
          }
        )
      } catch (err) {
        console.error('Failed to mark puzzle complete')
        return
      }

      void invalidateAfter('lessonPuzzleCompleted')

      // Update local state
      setPuzzles(prev => prev.map(p =>
        p.order_index === currentIndex ? { ...p, completed: true } : p
      ))
      setCompletedCount(prev => prev + 1)
      setJustSolved(true)

      // Check if all puzzles are complete
      if (data.lesson_complete) {
        setAllComplete(true)
      } else if (currentIndex < totalCount) {
        // Auto-advance to next puzzle after Lottie animation plays (1.5s + 300ms buffer)
        setTimeout(() => {
          setJustSolved(false)
          setCurrentIndex(prev => prev + 1)
        }, 1800)
      }
    } catch (err) {
      console.error('Error completing puzzle:', err)
      showToast('Failed to save puzzle progress', 'error')
    }
  }

  // Navigation handlers
  const goToPrevious = () => {
    if (currentIndex > 1) {
      setJustSolved(false)
      setCurrentIndex(currentIndex - 1)
    }
  }

  const goToNext = () => {
    if (currentIndex < totalCount) {
      setJustSolved(false)
      setCurrentIndex(currentIndex + 1)
    }
  }

  const goToPuzzle = (index: number) => {
    setJustSolved(false)
    setCurrentIndex(index)
  }

  // Reset all progress for this lesson
  const resetProgress = async () => {
    if (!confirm(t('resetProgress'))) {
      return
    }

    setResetting(true)
    try {
      const token = await getToken()
      if (!token) return

      await apiFetch(
        `${apiUrl}/api/learn/${courseSlug}/${lessonSlug}/puzzles/reset`,
        {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json'
          }
        }
      )

      void invalidateAfter('lessonPuzzlesReset')

      // Reset local state
      setPuzzles(prev => prev.map(p => ({ ...p, completed: false, attempts: 0 })))
      setCompletedCount(0)
      setCurrentIndex(1)
      setAllComplete(false)
      setJustSolved(false)
    } catch (err) {
      console.error('Error resetting progress:', err)
      showToast(t('resetFailed'), 'error')
    } finally {
      setResetting(false)
    }
  }

  // Get current puzzle
  const currentPuzzle = puzzles.find(p => p.order_index === currentIndex)

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-purple-600"></div>
      </div>
    )
  }

  if (error || !currentPuzzle) {
    return (
      <div className="text-center py-8 text-gray-500">
        {t('noPuzzles')}
      </div>
    )
  }

  // Progress percentage
  const progressPercent = totalCount > 0 ? (completedCount / totalCount) * 100 : 0

  return (
    <div className="flex flex-col lg:flex-row gap-6">
      {/* Left: Chess Board with Continue Overlay */}
      <div className="relative flex-1">
        <AnimatedChessBoard
          key={currentPuzzle.id}
          fen={currentPuzzle.fen}
          solutionMove={currentPuzzle.solution_move}
          solutionLine={currentPuzzle.solution_line}
          onCorrectMove={handlePuzzleComplete}
          onIncorrectMove={(move) => {
            console.log('Incorrect move:', move)
          }}
          onBoardStateChange={(bs) => {
            setBoardState(bs)
            setHintRevealedId(bs.hintRevealed ? currentPuzzle.id : null)
          }}
          showHints={true}
          enableAnimations={true}
          strictValidation={true}
          showStar={false}
          revealHintsOnRequest
          showLegalDests
        />

      </div>

      {/* Right: Info Panel (Lichess-style) */}
      <div className="lg:w-80 space-y-4">
        {/* Puzzle Info Card */}
        <div className="bg-purple-600 text-white rounded-lg p-4">
          <div className="flex items-center gap-3 mb-3">
            <div className="bg-white/20 p-2 rounded">
              <svg className="w-6 h-6" viewBox="0 0 45 45" fill="currentColor">
                <g fillRule="evenodd" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M9 39h27v-3H9v3zM12 36v-4h21v4H12zM11 14V9h4v2h5V9h5v2h5V9h4v5" strokeLinecap="butt"/>
                  <path d="M34 14l-3 3H14l-3-3"/>
                  <path d="M31 17v12.5H14V17" strokeLinecap="butt" strokeLinejoin="miter"/>
                  <path d="M31 29.5l1.5 2.5h-20l1.5-2.5"/>
                  <path d="M11 14h23" fill="none" strokeLinejoin="miter"/>
                </g>
              </svg>
            </div>
            <div>
              <h3 className="font-bold text-lg">{t('lessonTitle')}</h3>
              <p className="text-sm text-white/80">{t('lessonDescription')}</p>
            </div>
          </div>

          <p className="text-sm bg-white/10 rounded p-3">
            {t('instruction')}
          </p>
        </div>

        {/* Progress */}
        <div className="bg-gray-100 dark:bg-gray-800 rounded-lg p-4">
          <div className="flex items-center justify-between mb-2">
            <span className="text-sm font-medium">{t('progress')}</span>
            <div className="flex items-center gap-2">
              <span className="text-sm text-gray-500">{completedCount}/{totalCount}</span>
              <button
                onClick={resetProgress}
                disabled={resetting || completedCount === 0}
                className="p-1 text-gray-400 hover:text-red-500 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                title={t('resetProgressButton')}
              >
                <RotateCcw className={`w-4 h-4 ${resetting ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>
          <div className="w-full h-2 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
            <div
              className="h-full bg-green-500 transition-all duration-500 ease-out"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        </div>

        {/* Numbered Puzzle Buttons (Lichess-style) */}
        <div className="bg-white dark:bg-gray-800 rounded-lg p-4 border border-gray-200 dark:border-gray-700">
          <div className="grid grid-cols-6 gap-2">
            {puzzles.map((p) => {
              const isCurrent = p.order_index === currentIndex
              const isCompleted = p.completed

              return (
                <button
                  key={p.id}
                  onClick={() => goToPuzzle(p.order_index)}
                  className={`
                    w-10 h-10 rounded-md text-sm font-semibold transition-all
                    flex items-center justify-center
                    ${isCurrent
                      ? 'bg-purple-600 text-white ring-2 ring-purple-300 ring-offset-1'
                      : isCompleted
                        ? 'bg-green-500 text-white hover:bg-green-600'
                        : 'bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-600'
                    }
                  `}
                  title={`${t('puzzleNumber', { number: p.order_index })}${isCompleted ? ` (${t('completed')})` : ''}`}
                >
                  {isCompleted && !isCurrent ? (
                    <Check className="w-4 h-4" />
                  ) : (
                    p.order_index
                  )}
                </button>
              )
            })}
          </div>
        </div>

        {/* All Complete Celebration */}
        {allComplete && (
          <div className="bg-green-50 dark:bg-green-900/30 border border-green-200 dark:border-green-800 rounded-lg p-4">
            <div className="flex items-center gap-3">
              <Trophy className="w-8 h-8 text-green-600" />
              <div>
                <p className="font-semibold text-green-800 dark:text-green-200">
                  {t('allComplete')}
                </p>
                <p className="text-sm text-green-600 dark:text-green-400">
                  {t('masteredAll', { count: totalCount })}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Hint */}
        {currentPuzzle.hint_text && !currentPuzzle.completed && hintRevealedId === currentPuzzle.id && (
          <div className="bg-purple-50 dark:bg-purple-900/30 border border-purple-200 dark:border-purple-800 rounded-lg p-3">
            <p className="text-sm text-purple-800 dark:text-purple-200">
              <span className="font-medium">{t('hint')}</span> {currentPuzzle.hint_text}
            </p>
          </div>
        )}

        {/* Navigation Buttons */}
        <div className="flex items-center justify-between">
          <button
            onClick={goToPrevious}
            disabled={currentIndex <= 1}
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-gray-100 dark:bg-gray-700
                       hover:bg-gray-200 dark:hover:bg-gray-600
                       disabled:opacity-50 disabled:cursor-not-allowed
                       transition-colors text-sm font-medium"
          >
            <ChevronLeft className="w-4 h-4" />
            {t('previous')}
          </button>

          <span className="text-sm text-gray-500">
            {currentIndex} / {totalCount}
          </span>

          <button
            onClick={goToNext}
            disabled={currentIndex >= totalCount}
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-purple-600 text-white
                       hover:bg-purple-700
                       disabled:opacity-50 disabled:cursor-not-allowed
                       transition-colors text-sm font-medium"
          >
            {t('next')}
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  )
}
