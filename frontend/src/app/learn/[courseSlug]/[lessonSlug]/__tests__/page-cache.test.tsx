// @vitest-environment jsdom
// Lesson page × client data cache: cached revisits and mutation invalidation.
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import React, { useEffect } from 'react';

// Stand-in board: reports its state on mount, solves on "solve", reveals the
// hint on "reveal", and counts mounts so a remount would show.
const boardMounts = { count: 0 };
vi.mock('@/components/chess', () => ({
  AnimatedChessBoard: (props: any) => {
    useEffect(() => {
      boardMounts.count++;
      props.onBoardStateChange({ currentFen: props.fen, attempts: 0, solved: false, hintRevealed: false });
    }, []); // eslint-disable-line react-hooks/exhaustive-deps
    return (
      <>
        <button onClick={() => props.onCorrectMove()}>solve</button>
        <button onClick={() => props.onBoardStateChange({ currentFen: props.fen, attempts: 1, solved: true, hintRevealed: true })}>reveal</button>
      </>
    );
  },
  PuzzleSequence: () => null,
}));
// Stable like Clerk's: a new getToken each render would re-run the main fetch.
const auth = vi.hoisted(() => ({ getToken: async () => 'tok', isSignedIn: true, isLoaded: true }));
vi.mock('@clerk/nextjs', () => ({
  useAuth: () => auth,
  SignInButton: ({ children }: any) => children,
}));
vi.mock('next/navigation', () => ({
  useParams: () => ({ courseSlug: 'basics', lessonSlug: 'rook' }),
  useRouter: () => ({ push: vi.fn() }),
}));
const localeState = vi.hoisted(() => ({ current: 'en' }));
vi.mock('next-intl', () => ({
  useTranslations: () => (k: string, v?: Record<string, unknown>) => (v ? `${k} ${Object.values(v).join(' ')}` : k),
  useLocale: () => localeState.current,
}));
vi.mock('@/components/ToastProvider', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock('@/components/providers/MembershipProvider', () => ({ useMembership: () => ({ policy: null }) }));
vi.mock('@/components/mascot/SpeechBubble', () => ({ InlineTip: ({ message }: { message: string }) => <p>{message}</p> }));
vi.mock('@/components/gamification/XPDisplay', () => ({ XPGain: () => null }));
vi.mock('@/components/gamification/CelebrationOverlay', () => ({ CelebrationOverlay: () => null, QuickCelebration: () => null }));
vi.mock('@/components/empire/LevelCompleteConversion', () => ({ default: () => null }));
vi.mock('@/components/coach/cards/MiniBoard', () => ({ default: () => null }));
vi.mock('@/components/Breadcrumbs', () => ({ default: () => null }));
vi.mock('@/components/LoadingScreen', () => ({ default: () => <p>loading</p> }));

const lessonIn = (locale: string) => ({
  id: 'l1', title: `Rook ${locale}`, content: `Move the rook ${locale}`, lesson_type: 'exercise', slug: 'rook',
  course_slug: 'basics', course_title: `Basics ${locale}`, course_level: 'beginner', progress_status: 'in_progress',
  exercise_fen: '4k3/8/8/8/8/8/8/R3K3 w - - 0 1', solution_move: 'a1a8', exercise_type: 'one_move_puzzle',
  hint_text: `Slide up ${locale}`, success_message: null, exercise_solution: { arrow: { from: 'a1', path: [] } },
  has_multiple_puzzles: false, puzzle_count: null,
});
const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock('@/lib/api', () => ({ apiFetch, ApiError: class ApiError extends Error {} }));

import LessonPage from '../page';
import { fetchQuery, fullKey, getData, isFresh, setCacheUser } from '@/lib/cache/queryCache';

const U = 'signed-in'; // the cache user for a Clerk double without a userId
const calls = (part: string, method = 'GET') =>
  apiFetch.mock.calls.filter(([url, opts]) => url.includes(part) && (opts?.method ?? 'GET') === method);

function respond(lesson = lessonIn('en')) {
  apiFetch.mockImplementation(async (url: string) => {
    if (url.includes('/chat')) return { messages: [] };
    if (url.includes('/progress')) return {};
    if (url.includes('/api/learn/basics?')) return { course: null, modules: [], lessons: {}, progress: {} };
    return lesson;
  });
}

async function seed(...keys: string[]) {
  for (const k of keys) await fetchQuery(fullKey(U, k), async () => ({ seeded: k }));
}
const stale = (k: string) => !isFresh(fullKey(U, k), 60_000);

beforeEach(() => setCacheUser(U));
afterEach(() => {
  cleanup();
  apiFetch.mockReset();
  boardMounts.count = 0;
});

describe('Lesson page — client data cache', () => {
  it('"in progress" invalidates progress, course and lesson keys (not gamification)', async () => {
    respond();
    await seed('learn/progress', 'learn/course/basics/en', 'gamification/profile');
    render(<LessonPage />);
    await screen.findByText('Rook en');
    await waitFor(() => expect(stale('learn/course/basics/en')).toBe(true));
    expect(stale('learn/progress')).toBe(true);
    expect(stale('gamification/profile')).toBe(false);
  });

  it('lesson completion invalidates progress, course, lesson and gamification keys and warms the course page', async () => {
    respond({ ...lessonIn('en'), progress_status: 'completed' });
    await seed('learn/progress', 'learn/course/basics/en', 'gamification/profile', 'gamification/derived-profile', 'gamification/coins');
    render(<LessonPage />);
    await screen.findByText('Rook en');
    // Already completed → no "in progress" POST, nothing invalidated yet.
    expect(stale('learn/progress')).toBe(false);

    fireEvent.click(screen.getByText('solve'));
    await waitFor(() => expect(calls('/progress', 'POST')).toHaveLength(1));
    await waitFor(() => expect(stale('gamification/profile')).toBe(true));
    expect(stale('learn/progress')).toBe(true);
    expect(stale('gamification/derived-profile')).toBe(true);
    expect(stale('gamification/coins')).toBe(true);
    // Course page refetched in the background for the post-celebration redirect.
    await waitFor(() => expect(calls('/api/learn/basics?')).toHaveLength(1));
  });

  it('a revisit renders the cached lesson at once, without the loading skeleton', async () => {
    respond();
    const first = render(<LessonPage />);
    await screen.findByText('Rook en');
    expect(getData(`learn/lesson/basics/rook/en`)).toBeTruthy();
    first.unmount();

    apiFetch.mockImplementation(() => new Promise(() => {})); // network hangs
    render(<LessonPage />);
    expect(screen.getByText('Rook en')).toBeTruthy();
  });

  it('a failed background refresh keeps the cached lesson on screen', async () => {
    respond();
    const first = render(<LessonPage />);
    await screen.findByText('Rook en');
    first.unmount();
    // Make the cached copy stale so the revisit refetches, then fail it.
    await new Promise((r) => setTimeout(r, 0));
    await fetchQuery(fullKey(U, 'learn/lesson/basics/rook/en'), async () => lessonIn('en'));
    const { invalidate } = await import('@/lib/cache/queryCache');
    void invalidate('learn/lesson');
    apiFetch.mockImplementation(async (url: string) => {
      if (url.includes('/chat')) return { messages: [] };
      throw new Error('offline');
    });
    render(<LessonPage />);
    expect(screen.getByText('Rook en')).toBeTruthy();
    await waitFor(() => expect(calls('/api/learn/basics/rook?').length).toBeGreaterThan(1));
    expect(screen.getByText('Rook en')).toBeTruthy();
    expect(screen.queryByText('lesson.loadError')).toBeNull();
  });

  it('renders the lesson without waiting for the chat history (Nav P4)', async () => {
    let releaseChat!: (v: unknown) => void;
    apiFetch.mockImplementation(async (url: string) => {
      if (url.includes('/chat')) return new Promise((r) => (releaseChat = r));
      if (url.includes('/progress')) return {};
      return lessonIn('en');
    });
    render(<LessonPage />);
    // Lesson on screen and the "in progress" POST sent while the chat still hangs.
    await screen.findByText('Rook en');
    await waitFor(() => expect(calls('/progress', 'POST')).toHaveLength(1));
    releaseChat({ messages: [{ role: 'assistant', content: 'Earlier tip' }] });
    await screen.findByText('Earlier tip');
    expect(calls('/chat')).toHaveLength(1);
  });
});
