-- Migration 062: pattern cards deck (Chess Empire level-coloured deck, A1·1-style IDs).
--
-- One row per card. Holds only our own data: card ID, group code, level colour,
-- position (FEN) and our rewritten text per language. No Chess Wisdom wording,
-- tracker numbers or QR IDs are ever stored here.
--
-- Idempotent: safe to re-run.

CREATE TABLE IF NOT EXISTS public.pattern_cards (
  card_id      text PRIMARY KEY,                 -- e.g. 'A1·3'
  group_code   text NOT NULL,                    -- e.g. 'A1'
  seq          smallint NOT NULL,                -- the ·3 part
  level        text CHECK (level IN ('ivory', 'gold', 'royal', 'noir')),  -- basic -> master
  fen          text,                             -- piece placement; NULL = no board (Body & Mind cards)
  title        jsonb NOT NULL DEFAULT '{}'::jsonb,   -- {"en": "...", "ru": "...", "kk": "..."}
  body         jsonb NOT NULL DEFAULT '{}'::jsonb,   -- same shape, our rewritten text
  status       text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'review', 'published')),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (group_code, seq)
);

ALTER TABLE public.pattern_cards ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS pattern_cards_read_published ON public.pattern_cards;
CREATE POLICY pattern_cards_read_published ON public.pattern_cards
  FOR SELECT USING (status = 'published');

CREATE INDEX IF NOT EXISTS pattern_cards_level_idx ON public.pattern_cards (level, group_code, seq);
