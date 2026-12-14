/**
 * In-app Learn progress for the Chess Empire home card (Online-branch students).
 *
 * Online students have no coach advancing their level in the Chess Empire DB,
 * so their home card reads Chesster's own Learn progress instead: the courses,
 * sorted by `order_index`, ARE the levels (position 1..N = Level 1..N).
 */

export interface InAppLevel {
  level: number;
  title: string;
  completed: number;
  total: number;
}

export interface InAppProgress {
  /** First level not fully complete; the last level when all are complete. */
  currentLevel: number;
  levels: InAppLevel[];
  completedLessons: number;
  totalLessons: number;
}

export interface InAppCourseProgress {
  completedLessons: number;
  totalLessons: number;
  progress: number;
}

/** CE `branch_name` of the online track (cf. EXCLUDED_BRANCHES in ce-tournaments-data). */
export function isOnlineBranch(branchName: string | null | undefined): boolean {
  return branchName?.trim().toLowerCase() === 'online';
}

/**
 * Map courses (already sorted by `order_index`) plus the per-course progress
 * map from `GET /api/courses/progress` to levels. Returns null when there are
 * no courses — the caller falls back to the CE card.
 */
export function buildInAppProgress(
  sortedCourses: { id: string; title: string }[],
  progressById: Record<string, InAppCourseProgress | undefined>,
): InAppProgress | null {
  if (sortedCourses.length === 0) return null;

  const levels: InAppLevel[] = sortedCourses.map((c, i) => {
    const p = progressById[c.id];
    return {
      level: i + 1,
      title: c.title,
      completed: p?.completedLessons ?? 0,
      total: p?.totalLessons ?? 0,
    };
  });

  // Same completion rule as the Learn ceiling: exactly 100 iff all lessons done.
  const firstIncomplete = sortedCourses.findIndex(
    (c) => (progressById[c.id]?.progress ?? 0) < 100,
  );
  const currentLevel = firstIncomplete === -1 ? levels.length : firstIncomplete + 1;

  return {
    currentLevel,
    levels,
    completedLessons: levels.reduce((sum, l) => sum + l.completed, 0),
    totalLessons: levels.reduce((sum, l) => sum + l.total, 0),
  };
}
