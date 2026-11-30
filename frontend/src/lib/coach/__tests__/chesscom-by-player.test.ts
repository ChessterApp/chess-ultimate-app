import { describe, expect, it } from 'vitest';

import { goesToCoach, urlFailure } from '../url-failure';

const CHESSCOM = 'https://www.chess.com/game/live/97872578329';

describe('a Chess.com link the site did not give by itself (30.11)', () => {
  it('goes to the coach, who asks for a player’s name', () => {
    expect(goesToCoach(urlFailure('unreachable:Chess.com', 502, CHESSCOM))).toBe(true);
  });

  it('every other failure is said as before', () => {
    expect(goesToCoach(urlFailure('unreachable:Lichess', 502, 'https://lichess.org/aaaaaaaa'))).toBe(false);
    expect(goesToCoach(urlFailure('not_found:Chess.com', 400, CHESSCOM))).toBe(false);
    expect(goesToCoach(urlFailure('variant:Chess960', 400, CHESSCOM))).toBe(false);
    expect(goesToCoach(urlFailure('not_game', 400, 'https://chesster.io'))).toBe(false);
    // the site's own proxy failing to reach the coach server is not Chess.com refusing
    expect(goesToCoach(urlFailure('fetch failed', 502, CHESSCOM))).toBe(false);
  });
});
