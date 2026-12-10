import { auth } from '@clerk/nextjs/server';
import { requireCoachAccess } from '@/lib/coach-access';
import { resolveUserTier } from '@/lib/subscription-tier';
import { hermesFetch } from '@/lib/coach/hermes-fetch';

export const runtime = 'nodejs';
export const preferredRegion = 'iad1';

const HERMES_URL = process.env.HERMES_URL || 'http://localhost:8642';
const TIMEOUT_MS = 10000;

/**
 * POST /api/coach/voice/stt-stream — a ticket for one connection of the page to the streaming recogniser that
 * hears a phrase while it is said (10.12; Hermes src/voice_stream.py). Body: { locale }.
 * Answers { provider, url, config, expires_in }: a one-minute key and the connection's first message. The
 * provider's own key is on the coach server; the site holds none.
 *
 * Whatever is not a ticket means «no stream now» to the page, which then sends each phrase as a recording to
 * /api/coach/voice/stt, as before: 503 — switched off or not set up (an older Hermes answers 404), 429 and 402
 * kept apart from a failure (502).
 */
export async function POST(request: Request) {
  const { userId } = await auth();
  if (!userId) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  const denied = await requireCoachAccess(userId);
  if (denied) return denied;

  const body = (await request.json().catch(() => null)) as { locale?: unknown } | null;
  const locale = typeof body?.locale === 'string' ? body.locale.slice(0, 8) : '';

  let upstream: Response;
  try {
    const tier = await resolveUserTier(userId);
    upstream = await hermesFetch(`${HERMES_URL}/api/coach/voice/stt-stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-User-Id': userId, 'x-subscription-tier': tier },
      body: JSON.stringify({ locale }),
    }, { timeoutMs: TIMEOUT_MS });
  } catch (err) {
    console.warn('[voice/stt-stream] hermes unreachable', err instanceof Error ? err.message : err);
    return Response.json({ error: 'Streaming STT unreachable' }, { status: 502 });
  }
  if (!upstream.ok) {
    const code = [404, 503, 429, 402].includes(upstream.status) ? upstream.status : 502;
    if (code === 502) console.warn('[voice/stt-stream] hermes', upstream.status);
    return Response.json({ error: `Streaming STT failed: ${upstream.status}` }, { status: code });
  }
  const data = (await upstream.json().catch(() => null)) as { provider?: unknown; url?: unknown; config?: unknown; expires_in?: unknown } | null;
  if (!data || typeof data.url !== 'string' || typeof data.provider !== 'string' || !data.config || typeof data.config !== 'object') {
    return Response.json({ error: 'Streaming STT failed: bad answer' }, { status: 502 });
  }
  return Response.json(
    { provider: data.provider, url: data.url, config: data.config, expires_in: data.expires_in ?? null },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
