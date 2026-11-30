-- Nav speed P3: one-round-trip Learn stats for the Flask API.
--
-- Used by backend/api/lessons.py only when LEARN_STATS_RPC=1. Without this
-- migration (or with the flag off) the API answers from the cached course
-- tree + one user_progress query, with byte-identical responses.
--
-- Both functions take an arbitrary user id, so they are callable by the
-- service role only (SECURITY INVOKER; anon/authenticated cannot execute).
--
-- Numbered 058: 057 is already used by two unmerged branches
-- (wip/avatar-evolution-p1, feat/phone-telegram-auth).

-- GET /api/courses/progress: per-course lesson total + the user's completed
-- count, for every course (courses with no lessons report 0/0). The API turns
-- the counts into the 0..100 percentage, so rounding stays in one place.
CREATE OR REPLACE FUNCTION public.learn_course_progress_counts(p_user_id TEXT)
RETURNS TABLE (course_id UUID, total_lessons INT, completed_lessons INT)
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT c.id,
         count(l.id)::INT,
         count(up.lesson_id)::INT
  FROM courses c
  LEFT JOIN modules m ON m.course_id = c.id
  LEFT JOIN lessons l ON l.module_id = m.id
  LEFT JOIN user_progress up
         ON up.lesson_id = l.id
        AND up.user_id = p_user_id
        AND up.status = 'completed'
  GROUP BY c.id;
$$;

-- GET /api/gamification/derived-profile: completion count, UTC completion
-- days (same unspecified order as the plain user_progress read) and completed
-- lessons grouped by (lesson_type, course level) so the API can apply its XP
-- table (api/lesson_xp.py). Lessons outside any course earn no XP but still
-- count as completions, as in the Python path.
CREATE OR REPLACE FUNCTION public.learn_derived_profile_stats(p_user_id TEXT)
RETURNS JSONB
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  WITH done AS (
    SELECT lesson_id, completed_at
    FROM user_progress
    WHERE user_id = p_user_id AND status = 'completed'
  )
  SELECT jsonb_build_object(
    'total_completions', (SELECT count(*) FROM done),
    'completion_dates', COALESCE(
      (SELECT jsonb_agg(to_char(completed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD'))
       FROM done WHERE completed_at IS NOT NULL),
      '[]'::JSONB),
    'xp_counts', COALESCE(
      (SELECT jsonb_agg(jsonb_build_object('lesson_type', t.lesson_type, 'level', t.level, 'n', t.n))
       FROM (
         SELECT l.lesson_type, c.level, count(*)::INT AS n
         FROM done d
         JOIN lessons l ON l.id = d.lesson_id
         JOIN modules m ON m.id = l.module_id
         JOIN courses c ON c.id = m.course_id
         GROUP BY l.lesson_type, c.level
       ) t),
      '[]'::JSONB)
  );
$$;

REVOKE ALL ON FUNCTION public.learn_course_progress_counts(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.learn_derived_profile_stats(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.learn_course_progress_counts(TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.learn_derived_profile_stats(TEXT) TO service_role;

-- Rollback:
-- DROP FUNCTION IF EXISTS public.learn_course_progress_counts(TEXT);
-- DROP FUNCTION IF EXISTS public.learn_derived_profile_stats(TEXT);
