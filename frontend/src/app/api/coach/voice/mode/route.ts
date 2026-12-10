import { proxyToHermes } from '@/lib/coach/hermes-proxy';

/** GET /api/coach/voice/mode — the voice a student who has not chosen one gets: `live` or `pipeline`
 *  (Hermes COACH_VOICE_MODE). An older Hermes answers 404 and the page stays on Gemini Live. */
export async function GET() {
  const response = await proxyToHermes(null, '/api/coach/voice/mode', 'GET');
  if (!response.ok) return response;
  // `turn_via: 'site'`: this site's proxies pass a phrase's token on (voice/stt's X-Voice-Turn, chat's voice_turn —
  // Hermes src/voice_turns.py, 10.12). A page or an app asks a question by token only when both the coach server
  // (`turn: 'token'`) and the site in front of it say so: an older site would answer it «Missing message».
  try {
    const body = (await response.clone().json()) as Record<string, unknown>;
    if (body && typeof body === 'object' && body.turn === 'token') {
      return Response.json({ ...body, turn_via: 'site' }, { status: response.status, headers: { 'Cache-Control': 'no-store' } });
    }
  } catch {
    // not JSON: as it came
  }
  return response;
}
