import { fetchPackUrl, PACK_URL } from '@/lib/tug-of-war/prefetch';
import type { TugPuzzle } from '@/lib/tug-of-war/types';
import { PROVE_SPECS } from './prove-specs';
import type { CardLang } from './types';

/** How a card proves itself: a themed puzzle set, optionally after one tap-a-square question. */
export interface ProveSpec {
  /** Lichess puzzle themes for the set. */
  themes: string[];
  /** Puzzle rating band, [min, max]. */
  rating: [number, number];
  /** Only where the card's own diagram makes the answer unambiguous. */
  check?: { prompt: Record<CardLang, string>; answer: string };
}

/** Puzzles per session, and how many must be solved to earn the card. */
export const PROVE_COUNT = 5;
export const PROVE_PASS = 4;

export { PROVE_SPECS };

export function proveSpec(cardId: string): ProveSpec | null {
  return Object.hasOwn(PROVE_SPECS, cardId) ? PROVE_SPECS[cardId] : null;
}

/** Pack query for a spec: the band's centre ± half its width, never an already-served id. */
export function buildProveUrl(spec: ProveSpec, count: number, exclude: string[] = []): string {
  const [lo, hi] = spec.rating;
  const params = new URLSearchParams({
    rating: String(Math.round((lo + hi) / 2)),
    spread: String(Math.round((hi - lo) / 2)),
    themes: spec.themes.join(','),
    count: String(count),
  });
  if (exclude.length > 0) params.append('exclude', exclude.join(','));
  return `${PACK_URL}?${params.toString()}`;
}

/** One session's puzzles, or null when the backend fails or can't fill the set. */
export async function fetchProvePuzzles(
  spec: ProveSpec,
  exclude: string[],
  fetchImpl: typeof fetch = fetch,
): Promise<TugPuzzle[] | null> {
  // Ask for a few spares: the client drops malformed rows.
  const puzzles = await fetchPackUrl(buildProveUrl(spec, PROVE_COUNT + 3, exclude), { exclude, fetchImpl });
  return puzzles && puzzles.length >= PROVE_COUNT ? puzzles.slice(0, PROVE_COUNT) : null;
}
