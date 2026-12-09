-- Migration 061: coach text time — a minimum for the first message after a break.
--
-- Under 060, the first coach text message of the month and the first message
-- after an idle gap (> p_idle_cap_seconds) added 0 s, so a student writing once
-- every 6 minutes was never metered. Alex 2026-12-09: those messages count.
--
-- record_coach_text_activity gains p_min_seconds: the first message of the
-- month and the first message after an idle gap now add p_min_seconds (Hermes
-- passes 60). Messages within the idle cap still add the real gap.
--
-- The 3-arg function is dropped and re-created with p_min_seconds DEFAULT 0,
-- so a Hermes still sending 3 args keeps 060 behaviour (no PostgREST overload
-- ambiguity). No stored data is touched.
--
-- Idempotent: safe to re-run.

DROP FUNCTION IF EXISTS public.record_coach_text_activity(text, text, integer);

CREATE OR REPLACE FUNCTION public.record_coach_text_activity(
  p_user_id text,
  p_month_key text,
  p_idle_cap_seconds integer,
  p_min_seconds integer DEFAULT 0
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_min integer := GREATEST(0, COALESCE(p_min_seconds, 0));
  v_seconds integer;
BEGIN
  INSERT INTO public.coach_text_usage AS u (user_id, month_key, seconds, last_message_at)
  VALUES (p_user_id, p_month_key, v_min, now())
  ON CONFLICT (user_id, month_key) DO UPDATE
    SET seconds = u.seconds + CASE
          WHEN u.last_message_at IS NOT NULL
           AND now() - u.last_message_at <= make_interval(secs => p_idle_cap_seconds)
          THEN GREATEST(0, floor(extract(epoch FROM now() - u.last_message_at))::integer)
          ELSE v_min
        END,
        last_message_at = now()
  RETURNING u.seconds INTO v_seconds;
  RETURN v_seconds;
END;
$$;

REVOKE ALL ON FUNCTION public.record_coach_text_activity(text, text, integer, integer) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_coach_text_activity(text, text, integer, integer) TO service_role;

NOTIFY pgrst, 'reload schema';
