/**
 * The coach proxies' request to Hermes, which waits out a restart (02.12).
 *
 * Hermes is restarted at every update (`pm2 restart hermes-chess`, the runbook's step 8), and for some seconds nothing
 * listens on its port. A request that came in those seconds was answered at once with «Тренер сейчас не отвечает» —
 * a move not taken and two chat messages lost on a tester's phone during the update of 01.12. A request that found
 * nobody listening has not reached Hermes, so it is safe to send again: it is sent again until Hermes listens or the
 * wait runs out, and only then does the student read that the coach does not answer.
 *
 * Waited out: the connection was not made (refused, no route, no name), or a gateway in front of Hermes answered 502
 * with a page of its own. Not waited out: a timeout, a connection cut after it was made, Hermes's own answer of any
 * status (its bodies are JSON) — there the request may have been taken, and a second one would repeat the student's
 * message or move.
 *
 * Every request of the site and of the app passes here (the page's direct path falls back to the site when Hermes does
 * not answer — lib/coach/direct-client.ts), so builds of the app already installed wait too.
 */

/** A plain call: the app gives one 15 s in all (mobile `fetch-timeout.ts`, NETWORK_TIMEOUT_MS), a restart takes 3–7 s. */
export const WAIT_CALL_MS = 9_000;
/** A stream whose headers wait for Hermes's: the app gives the first byte 20 s (CONNECT_TIMEOUT_MS). */
export const WAIT_STREAM_MS = 12_000;
/** The chat: its own stream is open to the page before Hermes is asked, so the wait is the function's to give. */
export const WAIT_CHAT_MS = 30_000;

const STEPS_MS = [300, 600, 1000, 1500];

/** The connection was never made: the request did not leave. */
const NOT_CONNECTED = new Set([
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'UND_ERR_CONNECT_TIMEOUT',
]);

/** `fetch` threw before a connection was made (Node's «fetch failed» carries the reason in `cause`). */
export function notConnected(err: unknown): boolean {
  const seen = new Set<unknown>();
  const queue: unknown[] = [err];
  while (queue.length && seen.size < 12) {
    const e = queue.shift();
    if (!e || typeof e !== 'object' || seen.has(e)) continue;
    seen.add(e);
    const o = e as { code?: unknown; cause?: unknown; errors?: unknown };
    if (typeof o.code === 'string' && NOT_CONNECTED.has(o.code)) return true;
    queue.push(o.cause);
    // a name with two addresses: the failures of both come as one AggregateError
    if (Array.isArray(o.errors)) queue.push(...o.errors);
  }
  return false;
}

/** A gateway's own 502: Hermes behind it does not listen. Hermes's own failures are JSON and are never this. */
export function gatewayAlone(response: Response): boolean {
  return response.status === 502 && !/json/i.test(response.headers.get('content-type') || '');
}

export type HermesFetchOptions = {
  /** One try's deadline, as the route's `AbortSignal.timeout` was. */
  timeoutMs: number;
  /** How long to wait for Hermes to listen; 0 — one try. */
  waitMs?: number;
};

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * `fetch(url, init)` to Hermes with a deadline per try; while nobody listens there, the request is sent again for
 * `waitMs`. The answer — or the last failure — comes back as `fetch`'s own would. `init.body` has to be one that can
 * be sent twice (a string, a buffer), not a stream.
 */
export async function hermesFetch(
  url: string,
  init: Omit<RequestInit, 'signal'>,
  { timeoutMs, waitMs = WAIT_CALL_MS }: HermesFetchOptions,
): Promise<Response> {
  const started = Date.now();
  for (let attempt = 0; ; attempt++) {
    const step = STEPS_MS[Math.min(attempt, STEPS_MS.length - 1)];
    const more = Date.now() - started + step <= waitMs;
    let response: Response;
    try {
      response = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    } catch (err) {
      if (!more || !notConnected(err)) throw err;
      await sleep(step);
      continue;
    }
    if (more && gatewayAlone(response)) {
      await response.body?.cancel().catch(() => undefined);
      await sleep(step);
      continue;
    }
    if (attempt > 0) {
      console.warn(`[hermes] nobody listened: answered on try ${attempt + 1}, after ${Date.now() - started} ms`);
    }
    return response;
  }
}
