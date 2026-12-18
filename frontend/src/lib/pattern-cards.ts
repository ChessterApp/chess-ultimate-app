/**
 * The Chess Empire pattern-card deck (/cards), read from `public.pattern_cards`.
 * Same for every viewer and changes rarely (cards are published by hand), so it
 * goes through the shared cross-request cache.
 */
import 'server-only';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { cachedShared } from '@/lib/shared-cache';
import { toDeck, type PatternCard, type PatternCardRow } from '@/components/pattern-cards/types';

export const PATTERN_CARDS_TAG = 'pattern-cards';
const TTL_S = 3600;

export async function fetchPatternCards(): Promise<PatternCard[]> {
  // The service role bypasses RLS, so filter on status here as well as in toDeck.
  const { data, error } = await supabaseAdmin
    .from('pattern_cards')
    .select('card_id, group_code, seq, level, fen, status, title, body')
    .eq('status', 'published');
  if (error || !data) throw new Error(error?.message ?? 'pattern_cards read failed');
  return toDeck(data as PatternCardRow[]);
}

export const getPatternCards = cachedShared('pattern-cards', fetchPatternCards, {
  ttlS: TTL_S,
  tags: () => [PATTERN_CARDS_TAG],
});
