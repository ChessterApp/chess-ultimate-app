import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@clerk/nextjs/server';
import { requireApiAccess } from '@/lib/require-api-access';
import { hermesFetch } from '@/lib/coach/hermes-fetch';

const HERMES_URL = process.env.HERMES_URL || 'http://localhost:8642';

/**
 * POST /api/coach/import-url — a game by its Lichess / Chess.com link.
 * Body: { url, username? }. Answers Hermes' { pgn, white, black, result, date, eco, … }.
 * The page loads the PGN on the board itself (like a pasted PGN); a bad link
 * comes back as 400 with a readable `detail`, an unreachable site as 502.
 */
export async function POST(request: NextRequest) {
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const denied = await requireApiAccess();
  if (denied) return denied;

  let body: { url?: string; username?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }
  if (!body.url || typeof body.url !== 'string') {
    return NextResponse.json({ error: 'Missing url' }, { status: 400 });
  }

  try {
    const response = await hermesFetch(`${HERMES_URL}/api/coach/import-url`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-User-Id': userId },
      // `username`: a Chess.com player of the game — Hermes then finds it among that player's games (30.11).
      body: JSON.stringify({
        url: body.url,
        username: typeof body.username === 'string' && /^@?[A-Za-z0-9_-]{3,25}$/.test(body.username.trim()) ? body.username.trim() : undefined,
      }),
    }, { timeoutMs: 30000 });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      return NextResponse.json(
        { error: typeof data.detail === 'string' ? data.detail : `Hermes error: ${response.status}` },
        { status: response.status },
      );
    }
    return NextResponse.json(data);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
