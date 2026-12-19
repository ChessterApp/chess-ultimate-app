import { Chess } from 'chess.js';
import { fetchPackUrl, PACK_URL } from '@/lib/tug-of-war/prefetch';
import type { TugPuzzle } from '@/lib/tug-of-war/types';
import { POOL_BANDS } from './prove-pools';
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

/** Puzzles per session, and how many must be solved to earn the card. */
export const PROVE_COUNT = 5;
export const PROVE_PASS = 4;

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

export function proveSpec(cardId: string): ProveSpec | null {
  if (Object.hasOwn(PROVE_SPECS, cardId)) return PROVE_SPECS[cardId];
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
