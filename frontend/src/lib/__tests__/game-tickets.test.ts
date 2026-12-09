import { describe, it, expect, vi, afterEach } from 'vitest';
import { requestStartTicket } from '../game-tickets';

const token = async () => 'clerk-jwt';

function stubFetch(status: number, body: unknown) {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('requestStartTicket', () => {
  it('posts the game with the bearer token and grants on 200', async () => {
    const fetchMock = stubFetch(200, { allowed: true, plan: 'school', used: 1, limit: 3 });
    expect(await requestStartTicket('puzzle_rush', token)).toEqual({ ok: true });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/puzzles/start-ticket');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ game: 'puzzle_rush' });
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer clerk-jwt');
  });

  it('reads the daily limit (3/3 today)', async () => {
    stubFetch(429, { error: 'daily_limit_reached', game: 'tug_of_war', used: 3, limit: 3, resets_at: '2026-12-09T19:00:00Z' });
    expect(await requestStartTicket('tug_of_war', token)).toEqual({
      ok: false, reason: 'daily_limit', used: 3, limit: 3, resetsAt: '2026-12-09T19:00:00Z',
    });
  });

  it('reads a paused membership', async () => {
    stubFetch(403, { error: 'MEMBERSHIP_RESTRICTED', reason: 'frozen' });
    expect(await requestStartTicket('tug_of_war', token)).toEqual({ ok: false, reason: 'paused' });
  });

  it('guests skip the request (the server always grants them)', async () => {
    const fetchMock = stubFetch(500, {});
    expect(await requestStartTicket('puzzle_rush', async () => null)).toEqual({ ok: true });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('fails open on a server error or a network failure', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    stubFetch(503, { error: 'unavailable' });
    expect(await requestStartTicket('puzzle_rush', token)).toEqual({ ok: true });
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    expect(await requestStartTicket('puzzle_rush', token)).toEqual({ ok: true });
  });
});
