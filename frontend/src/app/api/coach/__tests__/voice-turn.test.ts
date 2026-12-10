/**
 * A spoken question asked by its phrase's token (Hermes src/voice_turns.py, 10.12): the site's proxies pass the
 * token on — the audio's `X-Voice-Turn`, the chat's `voice_turn` with no message — and the mode route says so.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('server-only', () => ({}));
vi.mock('@clerk/nextjs/server', () => ({ auth: vi.fn(async () => ({ userId: 'user_1' })) }));
vi.mock('@/lib/coach-access', () => ({ requireCoachAccess: vi.fn(async () => null) }));
vi.mock('@/lib/require-api-access', () => ({ requireApiAccess: vi.fn(async () => null) }));
vi.mock('@/lib/subscription-tier', () => ({ resolveUserTier: vi.fn(async () => 'free') }));
vi.mock('@/lib/coach/learn-floor', () => ({ coachLearnFloor: vi.fn(async () => null), learnFloorHeader: () => ({}) }));
vi.mock('@/lib/analytics/server', () => ({ captureServer: vi.fn() }));
vi.mock('next/server', async (orig) => ({ ...(await orig<typeof import('next/server')>()), after: (fn: () => void) => fn() }));

const calls: { url: string; headers: Record<string, string>; body: unknown }[] = [];
let hermesAnswer: () => Response = () => new Response('{}', { status: 200 });
vi.mock('@/lib/coach/hermes-fetch', () => ({
  WAIT_CHAT_MS: 1,
  hermesFetch: vi.fn(async (url: string, init: RequestInit) => {
    const headers = Object.fromEntries(Object.entries((init.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]));
    let body: unknown = init.body;
    if (typeof init.body === 'string') {
      try { body = JSON.parse(init.body); } catch { /* as it is */ }
    }
    calls.push({ url, headers, body });
    return hermesAnswer();
  }),
}));

const TOKEN = 'v1mz3k9a0b1c2d3';

beforeEach(() => {
  calls.length = 0;
  hermesAnswer = () => new Response('{}', { status: 200 });
});

describe('a spoken question by its phrase\'s token', () => {
  it('the audio carries the token to the coach server', async () => {
    hermesAnswer = () => Response.json({ text: 'конь эф три', model: 'm', ms: 700 });
    const { POST } = await import('../voice/stt/route');
    const audio = new Uint8Array(4000);
    const res = await POST(new Request('http://x/api/coach/voice/stt', { method: 'POST', headers: { 'Content-Type': 'audio/wav', 'X-Voice-Locale': 'ru', 'X-Voice-Turn': TOKEN }, body: audio }));
    expect((await res.json()).text).toBe('конь эф три');
    expect(calls[0].headers['x-voice-turn']).toBe(TOKEN);
    await POST(new Request('http://x/api/coach/voice/stt', { method: 'POST', headers: { 'X-Voice-Turn': 'not a token!' }, body: audio }));
    expect(calls[1].headers['x-voice-turn']).toBeUndefined();
  });

  it('the chat goes with the token and no message; without either it is refused as before', async () => {
    hermesAnswer = () => new Response('data: {"heard": "конь эф три"}\n\ndata: {"done": true}\n\n', { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
    const { POST } = await import('../chat/route');
    const ask = (body: unknown) => POST(new NextRequest('http://x/api/coach/chat', { method: 'POST', body: JSON.stringify(body) }));
    const res = await ask({ message: '', voice_turn: TOKEN, fen: 'startpos', session_id: 's1' });
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('"heard":"конь эф три"');
    expect(calls[0].body).toMatchObject({ message: '', voice_turn: TOKEN, session_id: 's1' });
    expect((await ask({ message: '' })).status).toBe(400);
    expect((await ask({ message: '', voice_turn: 'bad token' })).status).toBe(400);
    // a question with its words never carries a token to the server by accident
    await ask({ message: 'привет', fen: 'startpos' });
    expect((calls.at(-1)!.body as { voice_turn?: string }).voice_turn).toBeUndefined();
  });

  it('the mode route adds the site\'s own mark only to a server that takes tokens', async () => {
    const { GET } = await import('../voice/mode/route');
    hermesAnswer = () => Response.json({ mode: 'pipeline', stt: 'server', turn: 'token' });
    vi.stubGlobal('fetch', vi.fn(async () => hermesAnswer()));
    const withTokens = await (await GET()).json();
    hermesAnswer = () => Response.json({ mode: 'pipeline', stt: 'server' });
    const older = await (await GET()).json();
    vi.unstubAllGlobals();
    expect(withTokens).toMatchObject({ turn: 'token', turn_via: 'site' });
    expect(older.turn_via).toBeUndefined();
  });
});

describe('a ticket for the streaming recogniser (Hermes src/voice_stream.py, 10.12)', () => {
  const ask = async (body: unknown = { locale: 'kk' }) => {
    const { POST } = await import('../voice/stt-stream/route');
    return POST(new Request('http://x/api/coach/voice/stt-stream', { method: 'POST', body: JSON.stringify(body) }));
  };

  it('is passed on whole, for the student the site knows', async () => {
    hermesAnswer = () => Response.json({ provider: 'soniox', url: 'wss://stt-rt.soniox.com/transcribe-websocket', config: { api_key: 'temp', model: 'stt-rt-v6' }, expires_in: 60 });
    const res = await ask();
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ provider: 'soniox', url: 'wss://stt-rt.soniox.com/transcribe-websocket', config: { api_key: 'temp', model: 'stt-rt-v6' }, expires_in: 60 });
    expect(calls[0].url).toMatch(/\/api\/coach\/voice\/stt-stream$/);
    expect(calls[0].headers['x-user-id']).toBe('user_1');
    expect(calls[0].body).toEqual({ locale: 'kk' });
  });

  it('«no stream» stays «no stream»: off, an older coach server, a limit, no credit — and anything else is a failure', async () => {
    for (const [from, to] of [[503, 503], [404, 404], [429, 429], [402, 402], [500, 502], [401, 502]] as const) {
      hermesAnswer = () => Response.json({ error: 'x' }, { status: from });
      expect((await ask()).status).toBe(to);
    }
    hermesAnswer = () => Response.json({ provider: 'soniox' });      // not a ticket
    expect((await ask()).status).toBe(502);
  });
});
