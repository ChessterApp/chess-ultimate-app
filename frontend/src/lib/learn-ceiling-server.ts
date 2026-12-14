/**
 * Server-side Learn ceiling resolver for restricted (frozen/expired) members.
 *
 * Fetches the course list (public) plus the signed-in user's per-course progress
 * (authenticated) and derives their current-level ceiling with the pure
 * `resolveRestrictedCeiling`. Powers two server surfaces that must NOT trust
 * client state:
 *   - the `/learn/[courseSlug]` route guard (redirect above-ceiling courses)
 *   - the restricted Home hub ("Level N complete — continue with Level N+1")
 *
 * The policy comes from the per-user access cache and the public course list
 * from the Next data cache (5 min); progress is always read fresh, because
 * finishing a level moves the ceiling.
 *
 * Best-effort throughout: full-access members short-circuit before any fetch,
 * and any failure resolves to an open state (no ceiling) so a transient backend
 * blip never locks a member out of Learn.
 *
 * `loadInAppProgress` reuses the same two fetchers to show Online-branch
 * Chess Empire students their real Learn levels on the home card.
 */
import 'server-only';
import { auth } from '@clerk/nextjs/server';
import { cookies } from 'next/headers';
import { type AccessPolicy } from '@/lib/access-policy';
import { resolveAccessPolicy } from '@/lib/access-membership';
import {
  resolveRestrictedCeiling,
  slugifyTitle,
  type GatingCourse,
} from '@/lib/learn-gating';
import {
  buildInAppProgress,
  type InAppCourseProgress,
  type InAppProgress,
} from '@/lib/in-app-progress';

const BACKEND_URL = process.env.BACKEND_URL || 'http://localhost:5001';
const DEFAULT_LOCALE = 'ru';
const FETCH_TIMEOUT_MS = 6000;
/** The course list is public and rarely edited — share it across requests. */
const COURSES_REVALIDATE_S = 300;

interface BackendCourse {
  id: string;
  title: string;
  slug?: string | null;
  order_index: number;
}

export interface CeilingCourse {
  id: string;
  slug: string;
  title: string;
  order_index: number;
  progress: number;
  /** 1-based position in the order_index-sorted path. */
  position: number;
}

export interface LearnCeiling {
  policy: AccessPolicy;
  /** 1-based ceiling position, or undefined for full-access / no data. */
  ceiling: number | undefined;
  /** Courses sorted by order_index, enriched with slug + progress + position. */
  courses: CeilingCourse[];
}

/**
 * Resolve the caller's access policy and, when restricted, their Learn ceiling
 * plus the enriched course path. Full-access callers get `ceiling: undefined`
 * and an empty course list with no backend round-trips.
 */
export async function resolveLearnCeiling(): Promise<LearnCeiling> {
  const policy = await resolveAccessPolicy();
  if (policy.mode === 'full') {
    return { policy, ceiling: undefined, courses: [] };
  }

  try {
    const { userId, getToken } = await auth();
    if (!userId) return { policy, ceiling: undefined, courses: [] };

    const cookieStore = await cookies();
    const locale = cookieStore.get('NEXT_LOCALE')?.value || DEFAULT_LOCALE;

    const [rawCourses, progressMap] = await Promise.all([
      fetchCourses(locale).then((c) => c ?? []),
      fetchProgress(getToken).then((p) => p ?? {}),
    ]);
    if (rawCourses.length === 0) {
      return { policy, ceiling: undefined, courses: [] };
    }

    const sorted = [...rawCourses].sort(
      (a, b) => a.order_index - b.order_index,
    );
    const gating: GatingCourse[] = sorted.map((c) => ({
      id: c.id,
      order_index: c.order_index,
    }));
    const ceiling = resolveRestrictedCeiling(policy, gating, progressMap);

    const courses: CeilingCourse[] = sorted.map((c, i) => ({
      id: c.id,
      slug: c.slug || slugifyTitle(c.title),
      title: c.title,
      order_index: c.order_index,
      progress: progressMap[c.id]?.progress ?? 0,
      position: i + 1,
    }));

    return { policy, ceiling, courses };
  } catch (err) {
    console.error('[learn-ceiling] resolve failed', err);
    return { policy, ceiling: undefined, courses: [] };
  }
}

/**
 * The signed-in user's Learn progress as levels (courses = levels), for the
 * Online-branch Chess Empire home card. Throws when the course list or the
 * progress can't be read, so the caller can fall back to the CE card instead
 * of showing a wrong Level 1.
 */
export async function loadInAppProgress(): Promise<InAppProgress | null> {
  const { userId, getToken } = await auth();
  if (!userId) throw new Error('no Clerk session');

  const cookieStore = await cookies();
  const locale = cookieStore.get('NEXT_LOCALE')?.value || DEFAULT_LOCALE;

  const [rawCourses, progressMap] = await Promise.all([
    fetchCourses(locale),
    fetchProgress(getToken),
  ]);
  if (!rawCourses) throw new Error('course list unavailable');
  if (!progressMap) throw new Error('course progress unavailable');

  const sorted = [...rawCourses].sort((a, b) => a.order_index - b.order_index);
  return buildInAppProgress(sorted, progressMap);
}

/** null when the backend answers non-2xx or with a non-array body. */
async function fetchCourses(locale: string): Promise<BackendCourse[] | null> {
  const res = await fetch(`${BACKEND_URL}/api/courses?locale=${locale}`, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    next: { revalidate: COURSES_REVALIDATE_S },
  });
  if (!res.ok) return null;
  const data = await res.json();
  return Array.isArray(data) ? (data as BackendCourse[]) : null;
}

/** null without a token, or when the backend answers non-2xx / non-object. */
async function fetchProgress(
  getToken: () => Promise<string | null>,
): Promise<Record<string, InAppCourseProgress> | null> {
  const token = await getToken();
  if (!token) return null;
  const res = await fetch(`${BACKEND_URL}/api/courses/progress`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) return null;
  const data = await res.json();
  return data && typeof data === 'object'
    ? (data as Record<string, InAppCourseProgress>)
    : null;
}
