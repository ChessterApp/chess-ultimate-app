import { describe, it, expect } from 'vitest';
import type { TugPuzzle } from '@/lib/tug-of-war/types';
import { excludeFor, initSession, passed, score, sessionReducer, type SessionAction, type SessionState } from '../session';

const puzzle = (id: string): TugPuzzle => ({ id, fen: '8/8/8/8/8/8/8/K6k w - - 0 1', moves: ['a1a2'], rating: 800, themes: ['pin'] });
const SET = ['p1', 'p2', 'p3', 'p4', 'p5'].map(puzzle);
const run = (s: SessionState, ...actions: SessionAction[]) => actions.reduce(sessionReducer, s);
const tap = (square: string): SessionAction => ({ type: 'CHECK_TAP', square, answer: 'f6' });
const solve: SessionAction[] = [{ type: 'SOLVED' }, { type: 'NEXT' }];
const miss: SessionAction[] = [{ type: 'WRONG' }, { type: 'NEXT' }];

/** Check passed, puzzles loaded. */
const ready = (served: string[] = []) => run(initSession(served), tap('f6'), { type: 'FETCH_OK', puzzles: SET });

describe('prove session', () => {
  it('gates the puzzles behind the check question', () => {
    let s = run(initSession(), { type: 'FETCH_OK', puzzles: SET }, { type: 'SOLVED' });
    expect(s.phase).toBe('check');
    expect(s.results).toEqual([]);
    s = run(s, tap('h8'), tap('e1'));
    expect(s.phase).toBe('check');
    expect(s.checkMisses).toBe(2);
    s = run(s, tap('f6'));
    expect(s.phase).toBe('play');
  });

  it('starts on the puzzles when the card has no check question', () => {
    const s = run(initSession([], false), { type: 'FETCH_OK', puzzles: SET }, tap('a1'), { type: 'SOLVED' });
    expect(s.phase).toBe('play');
    expect(s.checkMisses).toBe(0);
    expect(s.results).toEqual(['pass']);
  });

  it('passes on 4/5', () => {
    const s = run(ready(), ...solve, ...miss, ...solve, ...solve, ...solve);
    expect(s.phase).toBe('done');
    expect(s.results).toEqual(['pass', 'fail', 'pass', 'pass', 'pass']);
    expect(score(s)).toBe(4);
    expect(passed(s)).toBe(true);
  });

  it('fails on 3/5', () => {
    const s = run(ready(), ...solve, ...miss, ...solve, ...miss, ...solve);
    expect(s.phase).toBe('done');
    expect(score(s)).toBe(3);
    expect(passed(s)).toBe(false);
  });

  it('a wrong move scores the puzzle as failed but keeps it playable (unlimited tries)', () => {
    let s = run(ready(), { type: 'WRONG' });
    expect(s).toMatchObject({ results: ['fail'], settled: false, missed: true, hint: true, index: 0 });
    // More wrong tries never add another result.
    s = run(s, { type: 'WRONG' }, { type: 'WRONG' });
    expect(s.results).toEqual(['fail']);
    s = run(s, { type: 'TOGGLE_EXAMPLE' });
    expect(s.example).toBe(true);
    // Solving after a miss ends the puzzle without turning it into a pass.
    s = run(s, { type: 'SOLVED' });
    expect(s).toMatchObject({ results: ['fail'], settled: true, example: false });
    s = run(s, { type: 'NEXT' });
    expect(s).toMatchObject({ index: 1, settled: false, missed: false, hint: false, example: false });
  });

  it('after a wrong move the student can skip with NEXT', () => {
    const s = run(ready(), { type: 'WRONG' }, { type: 'NEXT' });
    expect(s).toMatchObject({ results: ['fail'], index: 1, missed: false });
  });

  it('NEXT does nothing while the puzzle is untouched', () => {
    expect(run(ready(), { type: 'NEXT' }).index).toBe(0);
  });

  it('a new set excludes every id already served', () => {
    const first = ready(['old']);
    expect(first.served).toEqual(['old', 'p1', 'p2', 'p3', 'p4', 'p5']);
    const next = initSession(first.served);
    expect(excludeFor(next)).toEqual(['old', 'p1', 'p2', 'p3', 'p4', 'p5']);
    expect(next).toMatchObject({ phase: 'check', results: [], index: 0, fetch: 'loading' });
  });

  it('fetch error → retry → ok', () => {
    let s = run(initSession(), tap('f6'), { type: 'FETCH_ERROR' });
    expect(s).toMatchObject({ phase: 'play', fetch: 'error' });
    s = run(s, { type: 'SOLVED' });
    expect(s.results).toEqual([]);
    s = run(s, { type: 'FETCH_START' });
    expect(s.fetch).toBe('loading');
    s = run(s, { type: 'FETCH_OK', puzzles: SET });
    expect(s).toMatchObject({ fetch: 'ok', index: 0 });
  });
});
