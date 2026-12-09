-- Migration 060: Chess Empire "school" plan limits.
--
-- Active Chess Empire branch-link students get the `school` plan: Puzzle Rush
-- and Tug of War are capped at 3 starts per game per Almaty day, and the coach's
-- text chat at 300 active minutes per month (voice stays in voice_usage).
--
--  • game_daily_starts — one row per (user, game, Almaty date) counting the
--    game starts the Flask start-ticket endpoint handed out. Rows are never
--    reset on freeze/thaw: a thawed student continues where they were.
--    claim_game_start() checks the cap and books a start atomically, so two
--    tabs racing for the 3rd start cannot both get it.
--  • coach_text_usage — one row per (user, UTC month) that Hermes books active
--    text-chat seconds into: the gap since the student's previous message,
--    counted only when it is at most p_idle_cap_seconds (a longer pause is idle
--    time). record_coach_text_activity() does the read-modify-write atomically.
--
-- Security model: RLS on with no policies, functions EXECUTE for service_role
-- only — Flask and Hermes reach them with the service key.
--
-- delete_user_data is re-created from 056 with both tables added; the
-- user-data manifest test now reads this file.
--
-- Idempotent: safe to re-run. NOT applied to prod (apply at deploy, before the
-- backend/Hermes/frontend that use it; until then the ticket endpoint and the
-- text ledger log and fail open).

-- ============================================================================
-- A. game_daily_starts + claim_game_start
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.game_daily_starts (
  user_id text NOT NULL,
  game text NOT NULL CHECK (game IN ('puzzle_rush','tug_of_war')),
  almaty_date date NOT NULL,
  starts integer NOT NULL DEFAULT 0 CHECK (starts >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, game, almaty_date)
);

ALTER TABLE public.game_daily_starts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.game_daily_starts FROM anon, authenticated;

-- Book one start unless the day's cap is reached. p_limit NULL = unlimited.
-- Returns whether the start was booked and the day's count after the call.
CREATE OR REPLACE FUNCTION public.claim_game_start(
  p_user_id text,
  p_game text,
  p_almaty_date date,
  p_limit integer
)
RETURNS TABLE (allowed boolean, starts integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_starts integer;
BEGIN
  INSERT INTO public.game_daily_starts (user_id, game, almaty_date, starts)
  VALUES (p_user_id, p_game, p_almaty_date, 0)
  ON CONFLICT (user_id, game, almaty_date) DO NOTHING;

  UPDATE public.game_daily_starts g
     SET starts = g.starts + 1, updated_at = now()
   WHERE g.user_id = p_user_id AND g.game = p_game AND g.almaty_date = p_almaty_date
     AND (p_limit IS NULL OR g.starts < p_limit)
  RETURNING g.starts INTO v_starts;

  IF v_starts IS NOT NULL THEN
    RETURN QUERY SELECT true, v_starts;
    RETURN;
  END IF;

  SELECT g.starts INTO v_starts FROM public.game_daily_starts g
   WHERE g.user_id = p_user_id AND g.game = p_game AND g.almaty_date = p_almaty_date;
  RETURN QUERY SELECT false, v_starts;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_game_start(text, text, date, integer) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_game_start(text, text, date, integer) TO service_role;

-- ============================================================================
-- B. coach_text_usage + record_coach_text_activity
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.coach_text_usage (
  user_id text NOT NULL,
  month_key text NOT NULL,
  seconds integer NOT NULL DEFAULT 0 CHECK (seconds >= 0),
  last_message_at timestamptz,
  PRIMARY KEY (user_id, month_key)
);

ALTER TABLE public.coach_text_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.coach_text_usage FROM anon, authenticated;

-- Book one user text message: adds the gap since the previous message when it
-- is at most p_idle_cap_seconds, then stamps the message time. Returns the
-- month's active seconds after the call.
CREATE OR REPLACE FUNCTION public.record_coach_text_activity(
  p_user_id text,
  p_month_key text,
  p_idle_cap_seconds integer
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_seconds integer;
BEGIN
  INSERT INTO public.coach_text_usage AS u (user_id, month_key, seconds, last_message_at)
  VALUES (p_user_id, p_month_key, 0, now())
  ON CONFLICT (user_id, month_key) DO UPDATE
    SET seconds = u.seconds + CASE
          WHEN u.last_message_at IS NOT NULL
           AND now() - u.last_message_at <= make_interval(secs => p_idle_cap_seconds)
          THEN GREATEST(0, floor(extract(epoch FROM now() - u.last_message_at))::integer)
          ELSE 0
        END,
        last_message_at = now()
  RETURNING u.seconds INTO v_seconds;
  RETURN v_seconds;
END;
$$;

REVOKE ALL ON FUNCTION public.record_coach_text_activity(text, text, integer) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_coach_text_activity(text, text, integer) TO service_role;

-- ============================================================================
-- C. delete_user_data (re-created from 056 + game_daily_starts, coach_text_usage)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.delete_user_data(p_clerk_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  result jsonb := '{}'::jsonb;
  n bigint;
  g record;
BEGIN
  IF p_clerk_id IS NULL OR p_clerk_id = '' THEN
    RAISE EXCEPTION 'delete_user_data: p_clerk_id is required';
  END IF;

  -- ---- DELETE: guarded tables (not created by supabase/migrations) --------
  IF to_regclass('public.coach_messages') IS NOT NULL
     AND to_regclass('public.coach_sessions') IS NOT NULL THEN
    EXECUTE 'delete from public.coach_messages where session_id in '
         || '(select id from public.coach_sessions where user_id = $1)'
      USING p_clerk_id;
    GET DIAGNOSTICS n = ROW_COUNT;
    result := result || jsonb_build_object('coach_messages', n);
  END IF;

  -- Move voice notes (056) are children of user_games (the FK cascades too).
  -- Their storage objects are removed by the Clerk webhook before this runs.
  delete from public.move_voice_notes where owner_user_id = p_clerk_id;
  GET DIAGNOSTICS n = ROW_COUNT; result := result || jsonb_build_object('move_voice_notes', n);

  -- Order matters: children before parents.
  FOR g IN
    SELECT * FROM (VALUES
      (1, 'coach_sessions', 'user_id'),
      (2, 'analysis_chat_messages', 'user_id'),
      (3, 'analysis_conversations', 'user_id'),
      (4, 'user_games', 'user_id'),
      (5, 'user_game_collection_shares', 'user_id'),
      (6, 'user_shared_databases', 'subscriber_id'),
      (7, 'user_databases', 'user_id'),
      (8, 'api_usage', 'user_id'),
      (9, 'coach_bestofn_audit', 'user_id'),
      (10, 'coach_corrections', 'user_id'),
      (11, 'coach_curriculum', 'user_id'),
      (12, 'coach_curriculum_audit', 'user_id'),
      (13, 'coach_events', 'user_id'),
      (14, 'coach_feedback', 'user_id'),
      (15, 'coach_game_insights', 'user_id'),
      (16, 'coach_memory_audit', 'user_id'),
      (17, 'token_usage', 'user_id'),
      (18, 'voice_usage', 'user_id'),
      (19, 'lesson_chat_history', 'user_id'),
      (20, 'opening_repertoires', 'user_id'),
      (21, 'player_fide_ratings', 'user_id'),
      (22, 'user_progress', 'user_id'),
      (23, 'user_puzzle_progress', 'user_id'),
      (24, 'subscriptions', 'clerk_user_id'),
      (25, 'user_onboarding', 'clerk_user_id'),
      (26, 'user_profiles', 'user_id')
    ) AS t(ord, tbl, col)
    ORDER BY ord
  LOOP
    IF to_regclass('public.' || g.tbl) IS NOT NULL THEN
      EXECUTE format('delete from public.%I where %I = $1', g.tbl, g.col) USING p_clerk_id;
      GET DIAGNOSTICS n = ROW_COUNT;
      result := result || jsonb_build_object(g.tbl, n);
    END IF;
  END LOOP;

  -- ---- DELETE: tables created by supabase/migrations ----------------------
  -- Companion (task_attempt before task_assignment).
  delete from public.task_attempt where owner_user_id = p_clerk_id;
  GET DIAGNOSTICS n = ROW_COUNT; result := result || jsonb_build_object('task_attempt', n);
  delete from public.task_assignment where owner_user_id = p_clerk_id;
  GET DIAGNOSTICS n = ROW_COUNT; result := result || jsonb_build_object('task_assignment', n);
  delete from public.competency_evidence where owner_user_id = p_clerk_id;
  GET DIAGNOSTICS n = ROW_COUNT; result := result || jsonb_build_object('competency_evidence', n);
  delete from public.mastery_state where owner_user_id = p_clerk_id;
  GET DIAGNOSTICS n = ROW_COUNT; result := result || jsonb_build_object('mastery_state', n);
  delete from public.quest_progress where owner_user_id = p_clerk_id;
  GET DIAGNOSTICS n = ROW_COUNT; result := result || jsonb_build_object('quest_progress', n);
  delete from public.companion_weekly_goal where owner_user_id = p_clerk_id;
  GET DIAGNOSTICS n = ROW_COUNT; result := result || jsonb_build_object('companion_weekly_goal', n);
  delete from public.domain_event where owner_user_id = p_clerk_id;
  GET DIAGNOSTICS n = ROW_COUNT; result := result || jsonb_build_object('domain_event', n);
  delete from public.companion where owner_user_id = p_clerk_id;
  GET DIAGNOSTICS n = ROW_COUNT; result := result || jsonb_build_object('companion', n);

  -- Gameplay / learning (puzzle_rush_attempts cascade from puzzle_rush_runs).
  delete from public.live_game_logs where user_id = p_clerk_id;
  GET DIAGNOSTICS n = ROW_COUNT; result := result || jsonb_build_object('live_game_logs', n);
  delete from public.player_ratings where user_id = p_clerk_id;
  GET DIAGNOSTICS n = ROW_COUNT; result := result || jsonb_build_object('player_ratings', n);
  delete from public.rating_history where user_id = p_clerk_id;
  GET DIAGNOSTICS n = ROW_COUNT; result := result || jsonb_build_object('rating_history', n);
  delete from public.puzzle_rush_bests where user_id = p_clerk_id;
  GET DIAGNOSTICS n = ROW_COUNT; result := result || jsonb_build_object('puzzle_rush_bests', n);
  delete from public.puzzle_rush_runs where user_id = p_clerk_id;
  GET DIAGNOSTICS n = ROW_COUNT; result := result || jsonb_build_object('puzzle_rush_runs', n);
  delete from public.puzzle_rush_school_pick where user_id = p_clerk_id;
  GET DIAGNOSTICS n = ROW_COUNT; result := result || jsonb_build_object('puzzle_rush_school_pick', n);
  delete from public.game_daily_starts where user_id = p_clerk_id;
  GET DIAGNOSTICS n = ROW_COUNT; result := result || jsonb_build_object('game_daily_starts', n);
  delete from public.coach_text_usage where user_id = p_clerk_id;
  GET DIAGNOSTICS n = ROW_COUNT; result := result || jsonb_build_object('coach_text_usage', n);
  delete from public.tournament_registrations where user_id = p_clerk_id;
  GET DIAGNOSTICS n = ROW_COUNT; result := result || jsonb_build_object('tournament_registrations', n);
  delete from public.tournament_standings where user_id = p_clerk_id;
  GET DIAGNOSTICS n = ROW_COUNT; result := result || jsonb_build_object('tournament_standings', n);

  -- Identity / membership / linking.
  delete from public.family_link_invites
    where inviter_user_id = p_clerk_id or accepted_by_user_id = p_clerk_id;
  GET DIAGNOSTICS n = ROW_COUNT; result := result || jsonb_build_object('family_link_invites', n);
  delete from public.organization_ownership_transfers
    where current_owner_user_id = p_clerk_id or invitee_user_id = p_clerk_id;
  GET DIAGNOSTICS n = ROW_COUNT; result := result || jsonb_build_object('organization_ownership_transfers', n);
  delete from public.organization_members where user_id = p_clerk_id;
  GET DIAGNOSTICS n = ROW_COUNT; result := result || jsonb_build_object('organization_members', n);
  delete from public.link_attempts where user_id = p_clerk_id;
  GET DIAGNOSTICS n = ROW_COUNT; result := result || jsonb_build_object('link_attempts', n);
  delete from public.pending_onboarding where clerk_user_id = p_clerk_id;
  GET DIAGNOSTICS n = ROW_COUNT; result := result || jsonb_build_object('pending_onboarding', n);
  delete from public.platform_user_cache where clerk_id = p_clerk_id;
  GET DIAGNOSTICS n = ROW_COUNT; result := result || jsonb_build_object('platform_user_cache', n);
  delete from public.platform_user_status where clerk_id = p_clerk_id;
  GET DIAGNOSTICS n = ROW_COUNT; result := result || jsonb_build_object('platform_user_status', n);

  -- Welcome drip (055).
  delete from public.welcome_emails where user_id = p_clerk_id;
  GET DIAGNOSTICS n = ROW_COUNT; result := result || jsonb_build_object('welcome_emails', n);
  delete from public.email_opt_outs where user_id = p_clerk_id;
  GET DIAGNOSTICS n = ROW_COUNT; result := result || jsonb_build_object('email_opt_outs', n);

  -- ---- NULLIFY: keep the shared row, drop the link to the person ----------
  update public.tournaments set created_by = null where created_by = p_clerk_id;
  GET DIAGNOSTICS n = ROW_COUNT; result := result || jsonb_build_object('tournaments.created_by', n);
  update public.tournament_games set white_player_id = null where white_player_id = p_clerk_id;
  GET DIAGNOSTICS n = ROW_COUNT; result := result || jsonb_build_object('tournament_games.white_player_id', n);
  update public.tournament_games set black_player_id = null where black_player_id = p_clerk_id;
  GET DIAGNOSTICS n = ROW_COUNT; result := result || jsonb_build_object('tournament_games.black_player_id', n);
  update public.branch_invite_tokens set created_by = null where created_by = p_clerk_id;
  GET DIAGNOSTICS n = ROW_COUNT; result := result || jsonb_build_object('branch_invite_tokens.created_by', n);
  update public.wheel_presets set created_by = null where created_by = p_clerk_id;
  GET DIAGNOSTICS n = ROW_COUNT; result := result || jsonb_build_object('wheel_presets.created_by', n);
  update public.organization_members set invited_by = null where invited_by = p_clerk_id;
  GET DIAGNOSTICS n = ROW_COUNT; result := result || jsonb_build_object('organization_members.invited_by', n);
  update public.pending_registrations set claimed_by_clerk_user_id = null where claimed_by_clerk_user_id = p_clerk_id;
  GET DIAGNOSTICS n = ROW_COUNT; result := result || jsonb_build_object('pending_registrations.claimed_by_clerk_user_id', n);
  -- Row stays: its jti_hash is the JWT replay guard.
  update public.invite_jwts_consumed set clerk_user_id = null where clerk_user_id = p_clerk_id;
  GET DIAGNOSTICS n = ROW_COUNT; result := result || jsonb_build_object('invite_jwts_consumed.clerk_user_id', n);

  RETURN result;
END;
$$;

REVOKE ALL ON FUNCTION public.delete_user_data(text) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_user_data(text) TO service_role;
