-- Migration 059: beta-tester feedback for the Android closed test.
--
-- Testers post from the public /beta-feedback page (signed in or not) through
-- POST /api/beta-feedback, which writes with the service role. The table is
-- RLS-enabled with NO policies, so anon/authenticated can neither read nor
-- write it; /super-admin/feedback reads it through the service role too.
--
-- Screenshots live in the PRIVATE `beta-feedback` bucket under
-- `{feedback_id}/{n}.{ext}` and are only shown through short-lived signed URLs.
--
-- Account deletion: the Clerk `user.deleted` webhook removes the user's rows
-- (matched on clerk_id) and their screenshots before delete_user_data runs.
--
-- Idempotent: safe to re-run.

-- ============================================================================
-- A. Private storage bucket (5 MB per image)
-- ============================================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('beta-feedback', 'beta-feedback', false, 5242880, ARRAY['image/*'])
ON CONFLICT (id) DO NOTHING;

-- ============================================================================
-- B. beta_feedback
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.beta_feedback (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  type text NOT NULL CHECK (type IN ('bug', 'idea', 'general')),
  rating smallint CHECK (rating BETWEEN 1 AND 5),
  message text NOT NULL CHECK (char_length(message) BETWEEN 1 AND 2000),
  email text,
  clerk_id text,
  device_info jsonb NOT NULL DEFAULT '{}'::jsonb,
  screenshot_paths text[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'seen', 'done'))
);

CREATE INDEX IF NOT EXISTS idx_beta_feedback_created_at ON public.beta_feedback(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_beta_feedback_clerk_id ON public.beta_feedback(clerk_id);

ALTER TABLE public.beta_feedback ENABLE ROW LEVEL SECURITY;
