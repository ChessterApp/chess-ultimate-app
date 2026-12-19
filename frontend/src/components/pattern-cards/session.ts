import type { TugPuzzle } from '@/lib/tug-of-war/types';
import { PROVE_COUNT, PROVE_PASS } from './prove';

/**
 * Prove-it session: check question (if the card has one) → five puzzles → passed / failed.
 * The puzzle fetch runs alongside the check question, so `fetch` is its own axis.
 */
export type Phase = 'check' | 'play' | 'done';
export type FetchStatus = 'loading' | 'ok' | 'error';
export type Result = 'pass' | 'fail';

export interface SessionState {
  phase: Phase;
  fetch: FetchStatus;
  puzzles: TugPuzzle[];
  /** Every puzzle id dealt to this card so far, this session or earlier ones. */
  served: string[];
  index: number;
  results: Result[];
  /** Bumped on each wrong check tap (re-keys the shake). */
  checkMisses: number;
  /** The current puzzle is solved and waits for NEXT. */
  settled: boolean;
  /** The current puzzle had a wrong try: it scores as failed, but stays playable until solved or skipped. */
  missed: boolean;
  /** "Show example" is lit up as the hint after a wrong move. */
  hint: boolean;
  /** The board shows the card's diagram instead of the puzzle. */
  example: boolean;
}

export type SessionAction =
  | { type: 'CHECK_TAP'; square: string; answer: string }
  | { type: 'FETCH_START' }
  | { type: 'FETCH_OK'; puzzles: TugPuzzle[] }
  | { type: 'FETCH_ERROR' }
  | { type: 'SOLVED' }
  | { type: 'WRONG' }
  | { type: 'NEXT' }
  | { type: 'TOGGLE_EXAMPLE' };

export function initSession(served: string[] = [], check = true): SessionState {
  return {
    phase: check ? 'check' : 'play',
    fetch: 'loading',
    puzzles: [],
    served,
    index: 0,
    results: [],
    checkMisses: 0,
    settled: false,
    missed: false,
    hint: false,
    example: false,
  };
}

/** Ids the next fetch must skip. */
export const excludeFor = (s: SessionState) => s.served;

export const score = (s: Pick<SessionState, 'results'>) => s.results.filter((r) => r === 'pass').length;
export const passed = (s: Pick<SessionState, 'results'>) => score(s) >= PROVE_PASS;

const live = (s: SessionState) => s.phase === 'play' && !s.settled && s.fetch === 'ok';

/** Solved: scores only if this is the first try; either way the puzzle is over. */
const solve = (s: SessionState): SessionState =>
  !live(s)
    ? s
    : { ...s, results: s.missed ? s.results : [...s.results, 'pass'], settled: true, hint: false, example: false };

/** Wrong try: the first one scores the puzzle as failed; the board stays playable (unlimited tries). */
const miss = (s: SessionState): SessionState =>
  !live(s)
    ? s
    : { ...s, results: s.missed ? s.results : [...s.results, 'fail'], missed: true, hint: true, example: false };

export function sessionReducer(s: SessionState, a: SessionAction): SessionState {
  switch (a.type) {
    case 'CHECK_TAP':
      if (s.phase !== 'check') return s;
      return a.square === a.answer ? { ...s, phase: 'play' } : { ...s, checkMisses: s.checkMisses + 1 };
    case 'FETCH_START':
      return { ...s, fetch: 'loading' };
    case 'FETCH_OK':
      return {
        ...s,
        fetch: 'ok',
        puzzles: a.puzzles,
        index: 0,
        served: [...s.served, ...a.puzzles.map((p) => p.id).filter((id) => !s.served.includes(id))],
      };
    case 'FETCH_ERROR':
      return { ...s, fetch: 'error' };
    case 'SOLVED':
      return solve(s);
    case 'WRONG':
      return miss(s);
    case 'NEXT':
      // A solved puzzle, or a skip after a wrong try.
      if (!s.settled && !s.missed) return s;
      return s.results.length >= PROVE_COUNT
        ? { ...s, settled: false, missed: false, hint: false, example: false, phase: 'done' }
        : { ...s, settled: false, missed: false, hint: false, example: false, index: s.index + 1 };
    case 'TOGGLE_EXAMPLE':
      return s.phase === 'play' ? { ...s, example: !s.example } : s;
  }
}
