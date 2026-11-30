import { describe, it, expect } from 'vitest';
import { gameFetchErrorKey } from '../gameFetcher';

describe('gameFetchErrorKey', () => {
  it('maps the fetcher errors to gameFetch message keys', () => {
    expect(gameFetchErrorKey('No games found for this user')).toBe('noGames');
    expect(gameFetchErrorKey('No games found for this Chess.com user')).toBe('noGames');
    expect(gameFetchErrorKey('User not found on Lichess')).toBe('userNotFound');
    expect(gameFetchErrorKey('User not found on Chess.com')).toBe('userNotFound');
    expect(gameFetchErrorKey('Lichess API error: 500')).toBe('fetchFailed');
    expect(gameFetchErrorKey(undefined)).toBe('fetchFailed');
  });
});
