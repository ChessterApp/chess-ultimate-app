/**
 * Start tickets for Puzzle Rush and Tug of War (backend/api/game_tickets.py).
 *
 * Both games run client-side from public packs, so the server caps them at the
 * start: before every game the client asks `POST /api/puzzles/start-ticket`,
 * which books the start for the Almaty day. On the Chess Empire school plan
 * the 4th start of a game in a day is refused ("3/3 today"); a paused
 * membership is refused too. Everyone else always gets a ticket.
 *
 * Fail-open, like the server: a ticket request that cannot be made (network,
 * 5xx) lets the game start, so an outage never locks students out.
 *
 * Framework-free: only `fetch`.
 */

export type TicketGame = 'puzzle_rush' | 'tug_of_war';

export type TicketRefusal =
  | { reason: 'daily_limit'; used: number; limit: number; resetsAt: string | null }
  | { reason: 'paused' };

export type TicketResult = { ok: true } | ({ ok: false } & TicketRefusal);

const ENDPOINT = '/api/puzzles/start-ticket';

export async function requestStartTicket(
  game: TicketGame,
  getToken: () => Promise<string | null>,
  endpoint = ENDPOINT,
): Promise<TicketResult> {
  try {
    const token = await getToken();
    // A guest cannot be identified, so the server always grants them: skip the round trip.
    if (!token) return { ok: true };
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ game }),
    });
    if (res.ok) return { ok: true };
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (res.status === 429 && body.error === 'daily_limit_reached') {
      return {
        ok: false,
        reason: 'daily_limit',
        used: typeof body.used === 'number' ? body.used : 0,
        limit: typeof body.limit === 'number' ? body.limit : 0,
        resetsAt: typeof body.resets_at === 'string' ? body.resets_at : null,
      };
    }
    if (res.status === 403 && body.error === 'MEMBERSHIP_RESTRICTED') {
      return { ok: false, reason: 'paused' };
    }
    console.warn('[game-tickets] ticket refused unexpectedly; starting anyway', res.status, body);
    return { ok: true };
  } catch (err) {
    console.warn('[game-tickets] ticket request failed; starting anyway', err);
    return { ok: true };
  }
}
