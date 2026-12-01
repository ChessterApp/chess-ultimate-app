/**
 * @vitest-environment jsdom
 */
import { describe, it, expect } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { usePuzzleEngineLock } from '../usePuzzleEngineLock';

type Props = { puzzle: object | null; solved: boolean };

function setup(initial: Props) {
  return renderHook(({ puzzle, solved }: Props) => usePuzzleEngineLock(puzzle, solved), {
    initialProps: initial,
  });
}

describe('usePuzzleEngineLock', () => {
  it('is locked on load', () => {
    const { result } = setup({ puzzle: { id: 'p1' }, solved: false });
    expect(result.current.locked).toBe(true);
  });

  it('is locked while no puzzle is loaded', () => {
    const { result } = setup({ puzzle: null, solved: false });
    expect(result.current.locked).toBe(true);
  });

  it('unlocks when the puzzle is solved and stays unlocked after a reset', () => {
    const puzzle = { id: 'p1' };
    const { result, rerender } = setup({ puzzle, solved: false });
    rerender({ puzzle, solved: true });
    expect(result.current.locked).toBe(false);
    rerender({ puzzle, solved: false });
    expect(result.current.locked).toBe(false);
  });

  it('unlocks when the solution is shown', () => {
    const { result } = setup({ puzzle: { id: 'p1' }, solved: false });
    act(() => result.current.unlock());
    expect(result.current.locked).toBe(false);
  });

  it('re-locks on the next puzzle', () => {
    const first = { id: 'p1' };
    const { result, rerender } = setup({ puzzle: first, solved: false });
    act(() => result.current.unlock());
    expect(result.current.locked).toBe(false);
    rerender({ puzzle: { id: 'p2' }, solved: false });
    expect(result.current.locked).toBe(true);

    rerender({ puzzle: { id: 'p2' }, solved: true });
    expect(result.current.locked).toBe(false);
    rerender({ puzzle: { id: 'p3' }, solved: false });
    expect(result.current.locked).toBe(true);
  });
});
