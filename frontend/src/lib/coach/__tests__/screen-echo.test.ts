import { describe, expect, it } from 'vitest';

import { readScreenEcho, screenEcho } from '../screen-echo';

const FEN = '7k/8/6K1/8/8/8/B6B/8 w - - 0 1';

describe('what the page tells the coach server it shows (29.11)', () => {
  it('a puzzle on the panel goes with its start, its step and whether it is solved', () => {
    expect(screenEcho('puzzle', { fen: FEN, solved: false, currentMoveIndex: 0 })).toEqual({
      mode: 'puzzle',
      puzzle: { fen: FEN, solved: false, step: 0 },
    });
    expect(screenEcho('puzzle', { fen: FEN, solved: true, currentMoveIndex: 1 }).puzzle).toEqual({ fen: FEN, solved: true, step: 1 });
  });

  it('a closed panel is not a puzzle, whatever the board still holds (tester 28.11: ✕, a question, «дальше»)', () => {
    expect(screenEcho('explore', { fen: FEN, solved: false, currentMoveIndex: 0 })).toEqual({ mode: 'explore' });
    expect(screenEcho('play', null)).toEqual({ mode: 'play' });
    expect(screenEcho('moments', undefined)).toEqual({ mode: 'moments' });
  });

  it('the puzzle mode with no puzzle to show is the plain board', () => {
    expect(screenEcho('puzzle', null)).toEqual({ mode: 'explore' });
  });

  it('the proxy passes on the known fields only, within bounds', () => {
    expect(readScreenEcho({ mode: 'puzzle', puzzle: { fen: FEN, solved: true, step: 3, extra: 1 }, more: 'x' })).toEqual({
      mode: 'puzzle',
      puzzle: { fen: FEN, solved: true, step: 3 },
    });
    expect(readScreenEcho({ mode: 'explore', puzzle: { fen: FEN } })).toEqual({ mode: 'explore' });
    expect(readScreenEcho({ mode: 'puzzle', puzzle: { fen: 'x'.repeat(200) } })).toEqual({ mode: 'puzzle' });
    expect(readScreenEcho({ mode: 'puzzle', puzzle: { fen: FEN, step: -4.5 } })?.puzzle?.step).toBe(0);
    expect(readScreenEcho({ mode: 'admin' })).toBeUndefined();
    expect(readScreenEcho('puzzle')).toBeUndefined();
    expect(readScreenEcho(null)).toBeUndefined();
  });
});
