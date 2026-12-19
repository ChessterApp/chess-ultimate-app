import { fetchPackUrl, PACK_URL } from '@/lib/tug-of-war/prefetch';
import type { TugPuzzle } from '@/lib/tug-of-war/types';
import { POSITIONAL_SPECS } from './positional-exercises';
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

/** A static exercise mined from a master game (positional cards have no Lichess theme). */
export interface PositionalExercise {
  id: string;
  fen: string;
  /** tap: `answer` is a square, or a file letter (any square on it counts); move: `answer` is one UCI move. */
  type: 'tap' | 'move';
  answer: string;
  source: { white: string; black: string; event: string; year: number };
  /** Stockfish: pawns the move beats the best non-idea move by (move exercises only). */
  gap: number | null;
}

/** How a positional card proves itself: a static set of tap-the-square and find-the-move exercises. */
export interface ExerciseSpec {
  prompts: { tap: Record<CardLang, string>; move: Record<CardLang, string> };
  exercises: PositionalExercise[];
}

export type CardProveSpec = ProveSpec | ExerciseSpec;

export const isExerciseSpec = (spec: CardProveSpec): spec is ExerciseSpec => 'exercises' in spec;

/** A session item: a puzzle line to play, or (when `tap` is set, `moves` empty) a square to tap. */
export interface ProveItem extends TugPuzzle {
  /** Square, or file letter, that answers the tap prompt. */
  tap?: string;
  /** Source game, e.g. "Karpov – Kasparov, 1985". */
  source?: string;
}

/** Puzzles per session, and how many must be solved to earn the card. */
export const PROVE_COUNT = 5;
export const PROVE_PASS = 4;
/** An exercise session: tap, move, tap, move, move. */
const EXERCISE_ORDER = ['tap', 'move', 'tap', 'move', 'move'] as const;

export { PROVE_SPECS };

export function proveSpec(cardId: string): CardProveSpec | null {
  if (Object.hasOwn(PROVE_SPECS, cardId)) return PROVE_SPECS[cardId];
  return Object.hasOwn(POSITIONAL_SPECS, cardId) ? POSITIONAL_SPECS[cardId] : null;
}

/** Does tapping `square` answer `tap` (a square, or a file letter)? */
export const tapMatches = (tap: string, square: string) => (tap.length === 1 ? square[0] === tap : square === tap);

const surname = (name: string) => name.split(',')[0].trim();

export const sourceLine = ({ white, black, year }: PositionalExercise['source']) =>
  `${surname(white)} – ${surname(black)}, ${year}`;

function toItem(ex: PositionalExercise): ProveItem {
  const base = { id: ex.id, fen: ex.fen, rating: 0, themes: [], source: sourceLine(ex.source) };
  return ex.type === 'tap' ? { ...base, moves: [], tap: ex.answer } : { ...base, moves: [ex.answer] };
}

/** Five exercises (2 tap + 3 move), never-served first; once all are served, the longest-ago ones come back. */
export function dealExercises(spec: ExerciseSpec, served: string[], random = Math.random): ProveItem[] | null {
  const take = (type: PositionalExercise['type'], n: number) => {
    const pool = spec.exercises.filter((e) => e.type === type);
    const fresh = pool.filter((e) => !served.includes(e.id));
    for (let i = fresh.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [fresh[i], fresh[j]] = [fresh[j], fresh[i]];
    }
    const old = pool.filter((e) => served.includes(e.id)).sort((a, b) => served.indexOf(a.id) - served.indexOf(b.id));
    return [...fresh, ...old].slice(0, n);
  };
  const taps = take('tap', EXERCISE_ORDER.filter((t) => t === 'tap').length);
  const moves = take('move', EXERCISE_ORDER.filter((t) => t === 'move').length);
  const items = EXERCISE_ORDER.map((t) => (t === 'tap' ? taps : moves).shift()).filter((e) => !!e);
  return items.length === PROVE_COUNT ? items.map(toItem) : null;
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

/** One session's items, or null when the set can't be filled. */
export async function fetchProveItems(
  spec: CardProveSpec,
  exclude: string[],
  fetchImpl: typeof fetch = fetch,
): Promise<ProveItem[] | null> {
  return isExerciseSpec(spec) ? dealExercises(spec, exclude) : fetchProvePuzzles(spec, exclude, fetchImpl);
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
