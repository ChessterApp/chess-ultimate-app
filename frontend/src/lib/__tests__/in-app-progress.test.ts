import { describe, it, expect } from 'vitest';
import { buildInAppProgress, isOnlineBranch } from '../in-app-progress';

const courses = [
  { id: 'c1', title: 'Chess Basics' },
  { id: 'c2', title: 'Checkmate Patterns' },
  { id: 'c3', title: 'Chess Tactics' },
  { id: 'c4', title: 'Advanced Tactics' },
  { id: 'c5', title: 'Mate in 3 Moves' },
  { id: 'c6', title: 'Winning the Queen' },
  { id: 'c7', title: 'Pins & Endgames' },
  { id: 'c8', title: 'Deflection & Luring' },
];

const done = (n: number) => ({ completedLessons: n, totalLessons: n, progress: 100 });
const partial = (c: number, t: number) => ({
  completedLessons: c,
  totalLessons: t,
  progress: Math.min(Math.round((c / t) * 100), 99),
});

describe('buildInAppProgress', () => {
  it('Aizhan: courses 1-4 done, Mate in 3 at 6/37 → Level 5', () => {
    const result = buildInAppProgress(courses, {
      c1: done(30),
      c2: done(25),
      c3: done(30),
      c4: done(24),
      c5: partial(6, 37),
      c6: partial(0, 20),
      c7: partial(0, 20),
      c8: partial(0, 20),
    })!;
    expect(result.currentLevel).toBe(5);
    expect(result.levels).toHaveLength(8);
    expect(result.levels[4]).toEqual({ level: 5, title: 'Mate in 3 Moves', completed: 6, total: 37 });
    expect(result.completedLessons).toBe(115);
    expect(result.totalLessons).toBe(30 + 25 + 30 + 24 + 37 + 60);
  });

  it('all complete → last level', () => {
    const result = buildInAppProgress(courses.slice(0, 3), {
      c1: done(5),
      c2: done(6),
      c3: done(7),
    })!;
    expect(result.currentLevel).toBe(3);
    expect(result.completedLessons).toBe(18);
    expect(result.totalLessons).toBe(18);
  });

  it('none started → Level 1, missing entries count as 0/0', () => {
    const result = buildInAppProgress(courses.slice(0, 2), { c1: partial(0, 10) })!;
    expect(result.currentLevel).toBe(1);
    expect(result.levels[1]).toEqual({ level: 2, title: 'Checkmate Patterns', completed: 0, total: 0 });
    expect(result.completedLessons).toBe(0);
  });

  it('no courses → null', () => {
    expect(buildInAppProgress([], {})).toBeNull();
  });
});

describe('isOnlineBranch', () => {
  it.each([
    ['Online', true],
    [' online ', true],
    ['ONLINE', true],
    ['Gagarin Park', false],
    ['', false],
    [null, false],
    [undefined, false],
  ])('%j → %s', (name, expected) => {
    expect(isOnlineBranch(name)).toBe(expected);
  });
});
