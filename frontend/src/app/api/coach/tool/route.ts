import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@clerk/nextjs/server';
import { requireCoachAccess } from '@/lib/coach-access';

import { resolveUserTier } from '@/lib/subscription-tier';
import { coachLearnFloor, learnFloorHeader } from '@/lib/coach/learn-floor';
import { requestLocale } from '@/i18n/detect';
import { readScreenEcho } from '@/lib/coach/screen-echo';
import { hermesFetch } from '@/lib/coach/hermes-fetch';

const HERMES_URL = process.env.HERMES_URL || 'http://localhost:8642';

// Some tools run Stockfish or hit external APIs — allow a generous timeout.
const TOOL_TIMEOUT_MS = 90000;

/**
 * POST /api/coach/tool — proxy a single voice-coach tool call to Hermes.
 * Body: { name, args, session_id? }. Clerk-authenticated; the browser never
 * talks to Hermes directly and the user identity is set server-side.
 */
export async function POST(request: NextRequest) {
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const denied = await requireCoachAccess(userId);
  if (denied) return denied;

  let body: { name?: string; args?: Record<string, unknown>; session_id?: string; utterance?: string; caller?: string; shown_fen?: string; screen?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  if (!body.name || typeof body.name !== 'string') {
    return NextResponse.json({ error: 'Missing tool name' }, { status: 400 });
  }

  const [tier, learnFloor] = await Promise.all([resolveUserTier(userId), coachLearnFloor(userId)]);

  try {
    const response = await hermesFetch(
      `${HERMES_URL}/api/coach/tool/${encodeURIComponent(body.name)}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-User-Id': userId,
          'x-subscription-tier': tier,
          // The voice coach's lessons follow /learn's locks too (src/lib/coach/learn-floor.ts).
          ...learnFloorHeader(learnFloor),
        },
        body: JSON.stringify({
          args: body.args ?? {},
          session_id: body.session_id,
          // The student's last words: Hermes decides the board lock from them (src/board_lock.py).
          utterance: typeof body.utterance === 'string' ? body.utterance.slice(0, 600) : undefined,
          // The interface language: Hermes hands it to the tools that word lessons and topics (get_puzzle,
          // get_topic…), which fell back to Russian for voice calls (seam audit 28.10).
          locale: requestLocale(request),
          // The page's own call for the student's words (siteToolCall), not the model's: Hermes lets only it
          // restart a game for «давай заново» (29.10).
          caller: body.caller === 'site' ? 'site' : undefined,
          // The position the student's board shows: Hermes judges the voice coach's arrows on it (06.11).
          shown_fen: typeof body.shown_fen === 'string' ? body.shown_fen.slice(0, 100) : undefined,
          // What the page shows (lib/coach/screen-echo, 29.11): the known fields only.
          screen: readScreenEcho(body.screen),
        }),
      },
      { timeoutMs: TOOL_TIMEOUT_MS },
    );

    if (!response.ok) {
      // Surface a clear error field the voice hook can read back to the model
      // (so the coach says it's busy instead of the session stalling). Hermes'
      // 429 payload is { detail: { error, message, retry_after, tier } }.
      let payload: unknown = null;
      try {
        payload = await response.json();
      } catch {
        payload = null;
      }
      const detail =
        (payload as { detail?: Record<string, unknown> })?.detail ?? payload;
      const d = (detail ?? {}) as Record<string, unknown>;
      const message =
        (typeof d.message === 'string' && d.message) ||
        (typeof d.error === 'string' && d.error) ||
        `Hermes error: ${response.status}`;
      return NextResponse.json(
        {
          error: message,
          rate_limited: response.status === 429,
          retry_after: typeof d.retry_after === 'number' ? d.retry_after : undefined,
        },
        { status: response.status },
      );
    }

    const data = await response.json();
    return NextResponse.json(data);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
