import { Chess } from 'chess.js';
import { fetchPackUrl, PACK_URL } from '@/lib/tug-of-war/prefetch';
import type { TugPuzzle } from '@/lib/tug-of-war/types';
import { POOL_BANDS } from './prove-pools';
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
  /** Draw from this card's fixed mined pool (prove-pools-data.ts) instead of the themed pack. */
  pool?: string;
}

/** A static exercise mined from a master game (positional cards have no Lichess theme). */
export interface PositionalExercise {
  id: string;
  fen: string;
  /** tap: `answer` is a square, or a file letter (any square on it counts); move: `answer` is one UCI move. */
  type: 'tap' | 'move';
  answer: string;
  source: { white: string; black: string; event: string; year: number };
  /** Stockfish: pawns the move beats the best non-idea move by (move exercises only; null on sound-idea cards). */
  gap: number | null;
  /** Sound-idea cards: other idea moves that are accepted too. */
  accept?: string[];
  /** Sound-idea cards: pawns `answer` loses against Stockfish's best move. */
  loss?: number;
}

/** How a positional card proves itself: a static set of tap-the-square and find-the-move exercises (or move-only). */
export interface ExerciseSpec {
  /** No `tap` prompt: a move-only card (its idea has no single square to tap). */
  prompts: { tap?: Record<CardLang, string>; move: Record<CardLang, string> };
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
/** An exercise session: tap, move, tap, move, move — or five moves for a move-only card. */
const EXERCISE_ORDER = ['tap', 'move', 'tap', 'move', 'move'] as const;
const MOVE_ONLY_ORDER = Array<PositionalExercise['type']>(PROVE_COUNT).fill('move');

export { PROVE_SPECS };

/**
 * Tactics and mates are proved in ONE move. Tactic cards keep the key first move
 * (the fork, the pin, the deflection); mate cards jump to the final move, so the
 * named mating pattern itself is on the board. Endgame-technique and concept cards
 * (A4, F1, G1, H1, I1 groups, Windmill, Greek Gift) keep their full line: the
 * idea there IS the sequence.
 */
export type OneMoveMode = 'first' | 'last';
const MULTI_MOVE_GROUPS = ['A4', 'F1', 'G1', 'H1', 'I1'];
const MULTI_MOVE_CARDS = new Set(['E1·10', 'E3·8']);

export function oneMoveMode(cardId: string): OneMoveMode | null {
  const group = cardId.split('·')[0];
  if (MULTI_MOVE_CARDS.has(cardId) || MULTI_MOVE_GROUPS.includes(group)) return null;
  if (group.startsWith('J')) return 'last';
  return 'first';
}

/** A one-move version of a puzzle: its first solver move, or (mate cards) the position before the mating move. */
export function toOneMove(puzzle: TugPuzzle, mode: OneMoveMode): TugPuzzle {
  const { moves } = puzzle;
  if (moves.length <= 1) return puzzle;
  if (mode === 'last' && moves.length % 2 === 1) {
    try {
      const chess = new Chess(puzzle.fen);
      for (const uci of moves.slice(0, -1)) {
        chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
      }
      const fen = chess.fen();
      const last = moves[moves.length - 1];
      chess.move({ from: last.slice(0, 2), to: last.slice(2, 4), promotion: last[4] });
      if (chess.isCheckmate()) return { ...puzzle, fen, moves: [last] };
    } catch {
      // Unplayable line: fall through.
    }
    // Not a mating line: the key first move it is.
  }
  return { ...puzzle, moves: moves.slice(0, 1) };
}

const poolSpecs = new Map<string, ProveSpec>();

export function proveSpec(cardId: string): CardProveSpec | null {
  if (Object.hasOwn(PROVE_SPECS, cardId)) return PROVE_SPECS[cardId];
  if (Object.hasOwn(POSITIONAL_SPECS, cardId)) return POSITIONAL_SPECS[cardId];
  if (!Object.hasOwn(POOL_BANDS, cardId)) return null;
  // Cached so the deck and the session see the same object.
  if (!poolSpecs.has(cardId)) poolSpecs.set(cardId, { themes: [], rating: POOL_BANDS[cardId], pool: cardId });
  return poolSpecs.get(cardId)!;
}

/** Five unserved puzzles from a pool; once fewer than five remain, the whole pool is fair game again. */
export function pickFromPool(pool: TugPuzzle[], exclude: string[], random: () => number = Math.random): TugPuzzle[] | null {
  const served = new Set(exclude);
  const fresh = pool.filter((p) => !served.has(p.id));
  const from = [...(fresh.length >= PROVE_COUNT ? fresh : pool)];
  if (from.length < PROVE_COUNT) return null;
  for (let i = from.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [from[i], from[j]] = [from[j], from[i]];
  }
  return from.slice(0, PROVE_COUNT);
}

/** Does tapping `square` answer `tap` (a square, or a file letter)? */
export const tapMatches = (tap: string, square: string) => (tap.length === 1 ? square[0] === tap : square === tap);

const surname = (name: string) => name.split(',')[0].trim();

export const sourceLine = ({ white, black, year }: PositionalExercise['source']) =>
  `${surname(white)} – ${surname(black)}, ${year}`;

function toItem(ex: PositionalExercise): ProveItem {
  const base = { id: ex.id, fen: ex.fen, rating: 0, themes: [], source: sourceLine(ex.source) };
  if (ex.type === 'tap') return { ...base, moves: [], tap: ex.answer };
  return ex.accept ? { ...base, moves: [ex.answer], alternatives: ex.accept } : { ...base, moves: [ex.answer] };
}

/** Five exercises (2 tap + 3 move, or 5 move), never-served first; once all are served, the longest-ago ones come back. */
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
  const order = spec.prompts.tap ? EXERCISE_ORDER : MOVE_ONLY_ORDER;
  const taps = take('tap', order.filter((t) => t === 'tap').length);
  const moves = take('move', order.filter((t) => t === 'move').length);
  const items = order.map((t) => (t === 'tap' ? taps : moves).shift()).filter((e) => !!e);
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
  mode: OneMoveMode | null = null,
): Promise<ProveItem[] | null> {
  return isExerciseSpec(spec) ? dealExercises(spec, exclude) : fetchProvePuzzles(spec, exclude, fetchImpl, mode);
}

/** One session's puzzles, or null when the backend fails or can't fill the set. */
export async function fetchProvePuzzles(
  spec: ProveSpec,
  exclude: string[],
  fetchImpl: typeof fetch = fetch,
  mode: OneMoveMode | null = null,
): Promise<TugPuzzle[] | null> {
  const puzzles = await fetchFullPuzzles(spec, exclude, fetchImpl);
  return puzzles && mode ? puzzles.map((p) => toOneMove(p, mode)) : puzzles;
}

async function fetchFullPuzzles(
  spec: ProveSpec,
  exclude: string[],
  fetchImpl: typeof fetch,
): Promise<TugPuzzle[] | null> {
  if (spec.pool) {
    try {
      const { PROVE_POOLS } = await import('./prove-pools-data');
      return Object.hasOwn(PROVE_POOLS, spec.pool) ? pickFromPool(PROVE_POOLS[spec.pool], exclude) : null;
    } catch {
      return null;
    }
  }
  // Ask for a few spares: the client drops malformed rows.
  const puzzles = await fetchPackUrl(buildProveUrl(spec, PROVE_COUNT + 3, exclude), { exclude, fetchImpl });
  return puzzles && puzzles.length >= PROVE_COUNT ? puzzles.slice(0, PROVE_COUNT) : null;
}
