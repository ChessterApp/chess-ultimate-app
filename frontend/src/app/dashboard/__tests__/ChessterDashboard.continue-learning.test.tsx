/**
 * @vitest-environment jsdom
 *
 * The Continue Learning card must never silently render progress numbers from a
 * failed or pending fetch. While progress is loading it shows a skeleton; on
 * error it shows a retry affordance (which re-invokes the hook's refetch) and no
 * numbers; only a successful load renders the real progress.
 */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { cleanup, render, fireEvent } from '@testing-library/react';

vi.mock('@clerk/nextjs', () => ({
  useAuth: () => ({ getToken: async () => 'tok', isSignedIn: true, isLoaded: true }),
  useUser: () => ({ user: { firstName: 'Test' } }),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
  useLocale: () => 'en',
}));

// One unlocked, in-progress course so `currentCourse` is defined.
const COURSE = {
  id: 'course-tactics-1',
  slug: 'chess-tactics-1',
  title: 'Chess Tactics 1',
  level: 'beginner',
  order_index: 0,
};
vi.mock('@/lib/api', () => ({
  apiFetch: vi.fn(async () => [COURSE]),
  ApiError: class ApiError extends Error {},
}));

vi.mock('@/components/ToastProvider', () => ({
  useToast: () => ({ showToast: vi.fn() }),
}));

vi.mock('@/hooks/useBackendHealth', () => ({
  useBackendHealth: () => true,
}));

// Configurable per test.
const refetch = vi.fn();
let progressReturn: {
  courseProgress: Record<string, unknown>;
  loading: boolean;
  error: string | null;
  refetch: () => void;
};
vi.mock('@/hooks/useCourseProgress', () => ({
  useCourseProgress: () => progressReturn,
}));

// Configurable per test: the Continue Learning card's headline count must match
// this exact number of completed lessons.
let totalCompletions = 0;
vi.mock('@/hooks/useLessonCompletions', () => ({
  useLessonCompletions: () => ({
    completions: { total_completions: totalCompletions, completion_dates: [], lesson_xp: 0 },
  }),
}));

vi.mock('@/components/LoadingScreen', () => ({
  __esModule: true,
  default: () => <div data-testid="loading" />,
}));
vi.mock('@/components/gamification/StreakBanner', () => ({
  StreakBanner: () => <div />,
  StreakMini: () => <div />,
}));
vi.mock('@/components/gamification/XPDisplay', () => ({
  XPDisplay: () => <div />,
}));
vi.mock('@/components/gamification/LessonPath', () => ({
  LessonPath: () => <div />,
}));
vi.mock('@/components/mascot/SpeechBubble', () => ({
  SpeechBubble: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

import ChessterDashboard from '../ChessterDashboard';
import { apiFetch } from '@/lib/api';

beforeEach(() => {
  refetch.mockReset();
  totalCompletions = 0;
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, json: async () => null })));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('ChessterDashboard — Continue Learning fetch states', () => {
  it('shows a loading skeleton while progress is loading', async () => {
    progressReturn = { courseProgress: {}, loading: true, error: null, refetch };
    const { findByTestId, queryByTestId } = render(<ChessterDashboard />);

    expect(await findByTestId('continue-learning-loading')).toBeTruthy();
    expect(queryByTestId('continue-learning-error')).toBeNull();
  });

  it('shows a retry state with no progress numbers on error', async () => {
    progressReturn = { courseProgress: {}, loading: false, error: '503', refetch };
    const { findByTestId, container } = render(<ChessterDashboard />);

    const errorCard = await findByTestId('continue-learning-error');
    expect(errorCard).toBeTruthy();
    // No progress percentage rendered in the error state.
    expect(container.textContent).not.toContain('%');

    const retryBtn = errorCard.querySelector('button')!;
    fireEvent.click(retryBtn);
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it('renders the current course progress once loaded successfully', async () => {
    totalCompletions = 5; // 5 lessons completed
    progressReturn = {
      courseProgress: {
        'course-tactics-1': {
          courseId: 'course-tactics-1',
          completedLessons: 5,
          totalLessons: 20,
          progress: 25,
        },
      },
      loading: false,
      error: null,
      refetch,
    };
    const { findByTestId, queryByTestId } = render(<ChessterDashboard />);

    const card = await findByTestId('continue-learning');
    expect(card.textContent).toContain('25%');
    expect(card.textContent).toContain('5 / 20');
    expect(queryByTestId('continue-learning-loading')).toBeNull();
    expect(queryByTestId('continue-learning-error')).toBeNull();
  });

  // Regression (tester, 2026-11-28): the card titled "Основы шахмат" showed
  // "5 / 228" — a count summed over EVERY course. The count must be the named
  // course's own lessons.
  it('counts only the course named on the card, not every course', async () => {
    vi.mocked(apiFetch).mockResolvedValue([
      { id: 'basics', slug: 'basics', title: 'Chess Basics', level: 'beginner', order_index: 0 },
      { id: 'tactics', slug: 'tactics', title: 'Chess Tactics', level: 'beginner', order_index: 1 },
      { id: 'mate3', slug: 'mate3', title: 'Mate in 3 Moves', level: 'intermediate', order_index: 2 },
    ] as never);
    totalCompletions = 5;
    progressReturn = {
      courseProgress: {
        basics: { courseId: 'basics', completedLessons: 5, totalLessons: 40, progress: 13 },
        tactics: { courseId: 'tactics', completedLessons: 0, totalLessons: 151, progress: 0 },
        mate3: { courseId: 'mate3', completedLessons: 0, totalLessons: 37, progress: 0 },
      },
      loading: false,
      error: null,
      refetch,
    };
    const { findByTestId } = render(<ChessterDashboard />);

    const card = await findByTestId('continue-learning');
    expect(card.textContent).toContain('Chess Basics');
    expect(card.textContent).toContain('5 / 40');
    expect(card.textContent).toContain('13%');
    expect(card.textContent).not.toContain('5 / 228');
  });

  // The September "0 / 37 next to 1090 XP" bug came from picking the next
  // unstarted course; the course the user is mid-way through must be shown.
  it('shows the in-progress course, not the next unstarted one', async () => {
    vi.mocked(apiFetch).mockResolvedValue([
      { id: 'basics', slug: 'basics', title: 'Chess Basics', level: 'beginner', order_index: 0 },
      { id: 'tactics', slug: 'tactics', title: 'Chess Tactics', level: 'beginner', order_index: 1 },
      { id: 'mate3', slug: 'mate3', title: 'Mate in 3 Moves', level: 'intermediate', order_index: 2 },
    ] as never);
    totalCompletions = 52;
    progressReturn = {
      courseProgress: {
        basics: { courseId: 'basics', completedLessons: 40, totalLessons: 40, progress: 100 },
        tactics: { courseId: 'tactics', completedLessons: 12, totalLessons: 37, progress: 32 },
        mate3: { courseId: 'mate3', completedLessons: 0, totalLessons: 37, progress: 0 },
      },
      loading: false,
      error: null,
      refetch,
    };
    const { findByTestId } = render(<ChessterDashboard />);

    const card = await findByTestId('continue-learning');
    expect(card.textContent).toContain('Chess Tactics');
    expect(card.textContent).toContain('12 / 37');
    expect(card.textContent).not.toContain('0 / 37');
  });
});
