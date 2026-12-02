import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { gatewayAlone, hermesFetch, notConnected, WAIT_CALL_MS } from '../hermes-fetch';

/**
 * A request that came while Hermes was being restarted waits for it (02.12): on 01.12 an update's restart cost a
 * tester a move («Ход не принят: Тренер сейчас не отвечает») and two chat messages.
 */

/** Node's fetch when nothing listens on the port. */
function refused(): TypeError {
  const err = new TypeError('fetch failed');
  (err as { cause?: unknown }).cause = Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:8642'), { code: 'ECONNREFUSED' });
  return err;
}
const ok = () => new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
const nginx502 = () => new Response('<html><h1>502 Bad Gateway</h1></html>', { status: 502, headers: { 'Content-Type': 'text/html' } });

describe('hermesFetch', () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => {
    fetchMock.mockReset();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('answers at once when Hermes listens: one request, the same body', async () => {
    fetchMock.mockResolvedValue(ok());
    const res = await hermesFetch('http://h/api', { method: 'POST', body: '{"m":1}' }, { timeoutMs: 1000 });
    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: 'POST', body: '{"m":1}' });
    expect(fetchMock.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
  });

  it('a restart: nobody listens for five seconds, the request is sent again and answered', async () => {
    const startedAt = Date.now();
    fetchMock.mockImplementation(async () => {
      if (Date.now() - startedAt < 5000) throw refused();
      return ok();
    });
    const pending = hermesFetch('http://h/api', { method: 'POST', body: '{"move":"e4"}' }, { timeoutMs: 1000 });
    await vi.advanceTimersByTimeAsync(7000);
    const res = await pending;
    expect(res.status).toBe(200);
    expect(fetchMock.mock.calls.length).toBeGreaterThan(2);
    // every try carried the student's move
    expect(fetchMock.mock.calls.every((c) => c[1].body === '{"move":"e4"}')).toBe(true);
  });

  it("a gateway's own 502 page is waited out too", async () => {
    fetchMock.mockResolvedValueOnce(nginx502()).mockResolvedValueOnce(nginx502()).mockResolvedValue(ok());
    const pending = hermesFetch('http://h/api', { method: 'GET' }, { timeoutMs: 1000 });
    await vi.advanceTimersByTimeAsync(2000);
    expect((await pending).status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('Hermes stays down: the failure comes back when the wait runs out, not later', async () => {
    fetchMock.mockImplementation(async () => {
      throw refused();
    });
    const pending = hermesFetch('http://h/api', { method: 'GET' }, { timeoutMs: 1000 });
    const failed = expect(pending).rejects.toThrow('fetch failed');
    await vi.advanceTimersByTimeAsync(WAIT_CALL_MS + 100);
    await failed;
    const tries = fetchMock.mock.calls.length;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(fetchMock.mock.calls.length).toBe(tries);
  });

  it('a down gateway past the wait: its 502 goes to the route, which words it as before', async () => {
    fetchMock.mockImplementation(async () => nginx502());
    const pending = hermesFetch('http://h/api', { method: 'GET' }, { timeoutMs: 1000, waitMs: 2000 });
    await vi.advanceTimersByTimeAsync(3000);
    expect((await pending).status).toBe(502);
  });

  it('is not sent twice when Hermes may have taken it: a timeout, a cut connection, its own answer', async () => {
    const cut = new TypeError('fetch failed');
    (cut as { cause?: unknown }).cause = Object.assign(new Error('other side closed'), { code: 'UND_ERR_SOCKET' });
    const cases: unknown[] = [
      new DOMException('The operation was aborted due to timeout', 'TimeoutError'),
      cut,
      new TypeError('fetch failed'),
    ];
    for (const err of cases) {
      fetchMock.mockReset();
      fetchMock.mockRejectedValue(err);
      await expect(hermesFetch('http://h/api', { method: 'POST', body: 'x' }, { timeoutMs: 1000 })).rejects.toBe(err);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    }
    // Hermes's own failures are JSON: 503 «engine is unavailable», 502 «could not reach the site», 429
    for (const status of [429, 500, 502, 503, 504]) {
      fetchMock.mockReset();
      fetchMock.mockResolvedValue(
        new Response(JSON.stringify({ detail: 'x' }), { status, headers: { 'Content-Type': 'application/json' } }),
      );
      const res = await hermesFetch('http://h/api', { method: 'POST', body: 'x' }, { timeoutMs: 1000 });
      expect(res.status).toBe(status);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    }
    // a gateway that waited for Hermes and gave up: Hermes has the request
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(new Response('<html>504</html>', { status: 504, headers: { 'Content-Type': 'text/html' } }));
    expect((await hermesFetch('http://h/api', { method: 'POST', body: 'x' }, { timeoutMs: 1000 })).status).toBe(504);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('waitMs 0 is one try', async () => {
    fetchMock.mockRejectedValue(refused());
    await expect(hermesFetch('http://h/api', { method: 'GET' }, { timeoutMs: 1000, waitMs: 0 })).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('what counts as nobody listening', () => {
  it('reads the reason through the causes, and both addresses of a name', () => {
    expect(notConnected(refused())).toBe(true);
    const both = new TypeError('fetch failed');
    (both as { cause?: unknown }).cause = Object.assign(new AggregateError([
      Object.assign(new Error('connect ECONNREFUSED ::1:8642'), { code: 'ECONNREFUSED' }),
      Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:8642'), { code: 'ECONNREFUSED' }),
    ]), {});
    expect(notConnected(both)).toBe(true);
    expect(notConnected(new TypeError('fetch failed'))).toBe(false);
    expect(notConnected(Object.assign(new Error('reset'), { code: 'ECONNRESET' }))).toBe(false);
    expect(notConnected(null)).toBe(false);
  });

  it("only a gateway's own 502", () => {
    expect(gatewayAlone(nginx502())).toBe(true);
    expect(gatewayAlone(new Response('{}', { status: 502, headers: { 'Content-Type': 'application/json' } }))).toBe(false);
    expect(gatewayAlone(new Response('x', { status: 503 }))).toBe(false);
  });
});
