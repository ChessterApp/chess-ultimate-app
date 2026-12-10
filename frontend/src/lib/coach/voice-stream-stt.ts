/**
 * The student's words while they are being said: one connection to a streaming recogniser (10.12).
 *
 * The page's own hearing sends a finished recording to the coach server and waits for its text — about 1.3 s
 * between «the phrase was sent» and «the words are known» (0.4 s for the recording to cross, 0.9 s to transcribe
 * it). Here the frames of an utterance go to the recogniser as they are captured, and at the cutter's early quiet
 * (EARLY_SILENCE_MS) the page says «finalize»: the finished words are back 0.2–0.3 s later — before the cutter is
 * sure the student has finished. The question then goes with its words.
 *
 * The connection is opened when the voice starts (0.8 s from Almaty — too long to open at a phrase's end) with a
 * ticket of the coach server (POST /api/coach/voice/stt-stream, Hermes src/voice_stream.py: a one-minute key and
 * the whole first message), and kept: only utterances are sent, a keepalive in the quiet between them.
 *
 * Nothing depends on it. An utterance the stream did not hear whole (not connected yet, dropped half-way), a
 * «finalize» not answered in FIN_WAIT_MS, a ticket refused — `finalize()` gives null and the caller sends the
 * recording as before. Two misses in a row and the stream rests for REST_MS.
 *
 * The protocol is Soniox's real-time one: the first message is the ticket's config; audio is raw 16-bit PCM in
 * binary frames; `{"type":"finalize"}` makes everything heard so far final and is answered by a final token
 * «<fin>» — one for each, in order; `{"type":"keepalive"}` holds an idle connection. Pure of the browser: the
 * socket, the ticket and the clock are handed in (the app's src/lib/voice/voice-stream-stt.ts is the same file).
 */

/**
 * The finished words must be back this long after «finalize», or the phrase goes as a recording. Measured 10.12
 * from Almaty: 0.27 s (p90 0.32, the longest of 50 — 0.40), on another hour 0.3 s with some at 0.45–0.5. Waiting
 * is cheap and giving up is not: the recording's road needs 1.3 s more from the moment it starts, so words that
 * come at 0.8 s are still far ahead of it. A second is where a stream is taken for dead.
 */
export const FIN_WAIT_MS = 1000;
/** An idle connection is held with a keepalive this often (the recogniser drops one silent for 20 s). */
export const KEEPALIVE_MS = 8000;
/** After MISSES_MAX misses in a row the stream is left alone for this long. */
export const REST_MS = 120000;
export const MISSES_MAX = 2;
/** A dropped connection is opened again after this long. */
export const RECONNECT_MS = 1500;
/** The connection must open within this, ticket and all. */
export const CONNECT_WAIT_MS = 8000;
/** Captured frames (2.7 ms each in a browser) go out in pieces of at least this many samples — 40 ms at 16 kHz. */
export const SEND_SAMPLES = 640;

export interface StreamTicket {
  provider: string;
  url: string;
  config: Record<string, unknown>;
}

/** The part of a WebSocket the ear uses. */
export interface StreamSocket {
  send(data: string | ArrayBuffer): void;
  close(): void;
  onopen: ((ev?: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: ((ev?: unknown) => void) | null;
  onerror: ((ev?: unknown) => void) | null;
}

export interface StreamEarDeps {
  /** A ticket for one connection. Null: the server gives none (switched off, not set up) — not asked again.
   *  A throw: a failure that may pass. */
  ticket: () => Promise<StreamTicket | null>;
  socket: (url: string) => StreamSocket;
  now: () => number;
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (id: unknown) => void;
  log?: (msg: string, detail?: unknown) => void;
}

type State = 'idle' | 'connecting' | 'ready' | 'resting' | 'off' | 'closed';

interface Fin {
  /** early: the caller waits for the words; end: the utterance is over — what was heard is forgotten at it. */
  kind: 'early' | 'end';
  settle?: (text: string | null) => void;
  timer?: unknown;
}

export const PROVIDER = 'soniox';

function bytesOf(parts: Int16Array[], samples: number): ArrayBuffer {
  const out = new Int16Array(samples);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out.buffer;
}

export class StreamEar {
  private state: State = 'idle';
  private ws: StreamSocket | null = null;
  /** Each connection has a number: what an older one still says is not heard. */
  private epoch = 0;
  private fins: Fin[] = [];
  /** The final words of the utterance being said. */
  private said = '';
  /** The utterance being said has gone to this connection whole so far. */
  private covered = false;
  private queue: Int16Array[] = [];
  private queued = 0;
  private misses = 0;
  private restUntil = 0;
  private lastSentAt = 0;
  private keepalive: unknown = null;
  private retry: unknown = null;
  private connectTimer: unknown = null;

  private readonly deps: StreamEarDeps;

  constructor(deps: StreamEarDeps) {
    this.deps = deps;
  }

  /** The connection is open and takes utterances. */
  get ready(): boolean {
    return this.state === 'ready';
  }

  /** For the page's log and its tests. */
  get status(): State {
    return this.state;
  }

  /** Start connecting (the voice starts; a rest is over). Does nothing while connected, connecting or off. */
  open(): void {
    if (this.state === 'resting' && this.deps.now() >= this.restUntil) this.state = 'idle';
    if (this.state !== 'idle') return;
    this.state = 'connecting';
    const epoch = ++this.epoch;
    this.connectTimer = this.deps.setTimer(() => {
      if (epoch === this.epoch && this.state === 'connecting') this.dropped('the connection did not open in time');
    }, CONNECT_WAIT_MS);
    void this.connect(epoch);
  }

  private async connect(epoch: number): Promise<void> {
    let ticket: StreamTicket | null;
    try {
      ticket = await this.deps.ticket();
    } catch (err) {
      if (epoch === this.epoch && this.state === 'connecting') this.dropped('no ticket', err);
      return;
    }
    if (epoch !== this.epoch || this.state !== 'connecting') return;
    if (!ticket || ticket.provider !== PROVIDER || !ticket.url || !ticket.config) {
      // The server gives none: this conversation hears by recordings.
      this.clearConnectTimer();
      this.state = 'off';
      return;
    }
    let ws: StreamSocket;
    try {
      ws = this.deps.socket(ticket.url);
    } catch (err) {
      this.dropped('the socket could not be made', err);
      return;
    }
    this.ws = ws;
    ws.onopen = () => {
      if (epoch !== this.epoch) return;
      try {
        ws.send(JSON.stringify(ticket.config));
      } catch (err) {
        this.dropped('the first message was not sent', err);
        return;
      }
      this.clearConnectTimer();
      this.state = 'ready';
      this.lastSentAt = this.deps.now();
      this.keepalive = this.deps.setTimer(() => this.holdOpen(epoch), KEEPALIVE_MS);
    };
    ws.onmessage = (ev) => {
      if (epoch === this.epoch) this.heard(ev.data);
    };
    ws.onclose = () => {
      if (epoch === this.epoch) this.dropped('the connection closed');
    };
    ws.onerror = (ev) => {
      if (epoch === this.epoch) this.dropped('the connection failed', ev);
    };
  }

  private clearConnectTimer(): void {
    if (this.connectTimer !== null) this.deps.clearTimer(this.connectTimer);
    this.connectTimer = null;
  }

  private holdOpen(epoch: number): void {
    if (epoch !== this.epoch || this.state !== 'ready') return;
    if (this.deps.now() - this.lastSentAt >= KEEPALIVE_MS - 50) this.sendText({ type: 'keepalive' });
    this.keepalive = this.deps.setTimer(() => this.holdOpen(epoch), KEEPALIVE_MS);
  }

  private sendText(message: Record<string, unknown>): boolean {
    try {
      this.ws?.send(JSON.stringify(message));
      this.lastSentAt = this.deps.now();
      return true;
    } catch (err) {
      this.dropped('a message was not sent', err);
      return false;
    }
  }

  private flush(): void {
    if (!this.queued || this.state !== 'ready') return;
    const data = bytesOf(this.queue, this.queued);
    this.queue = [];
    this.queued = 0;
    try {
      this.ws?.send(data);
      this.lastSentAt = this.deps.now();
    } catch (err) {
      this.dropped('the audio was not sent', err);
    }
  }

  /** An utterance has begun; *opening* is what the cutter kept of it so far (its pre-roll and first sounds). */
  begin(opening: Int16Array): void {
    this.open(); // a rest that is over, a connection that never began
    this.queue = [];
    this.queued = 0;
    this.covered = this.state === 'ready';
    if (!this.covered) return;
    this.queue.push(opening);
    this.queued = opening.length;
    this.flush();
  }

  /** More of the utterance being said. */
  feed(pcm: Int16Array): void {
    if (!this.covered) return;
    this.queue.push(pcm);
    this.queued += pcm.length;
    if (this.queued >= SEND_SAMPLES) this.flush();
  }

  /**
   * The cutter's early quiet: everything said so far is made final. The words of the utterance — «» when nothing
   * was said in it — or null when the stream does not have them in time. Null at once (no promise) when this
   * utterance never went to the stream whole: the caller sends its recording without waiting.
   */
  finalize(): Promise<string | null> | null {
    if (!this.covered || this.state !== 'ready') return null;
    this.flush();
    if (!this.covered || !this.sendText({ type: 'finalize' })) return null;
    return new Promise<string | null>((resolve) => {
      const fin: Fin = { kind: 'early' };
      fin.settle = (text) => {
        if (!fin.settle) return;
        fin.settle = undefined;
        if (fin.timer !== undefined) this.deps.clearTimer(fin.timer);
        resolve(text);
      };
      fin.timer = this.deps.setTimer(() => {
        if (!fin.settle) return;
        fin.settle(null);
        this.missed('the words did not come in time');
      }, FIN_WAIT_MS);
      this.fins.push(fin);
    });
  }

  /** The utterance is over (sent, or dropped as too short): what the stream heard of it is forgotten in order. */
  end(): void {
    const was = this.covered;
    this.covered = false;
    this.queue = [];
    this.queued = 0;
    if (!was || this.state !== 'ready') return;
    if (this.sendText({ type: 'finalize' })) this.fins.push({ kind: 'end' });
  }

  private heard(data: unknown): void {
    if (typeof data !== 'string') return;
    let message: { tokens?: { text?: unknown; is_final?: unknown }[]; error_code?: unknown; error_message?: unknown; finished?: unknown };
    try {
      message = JSON.parse(data);
    } catch {
      return;
    }
    if (message.error_code) {
      // The recogniser refused (the key, the balance, a limit): not a passing failure.
      this.misses = MISSES_MAX;
      this.dropped(`the recogniser said ${String(message.error_code)}`, message.error_message);
      return;
    }
    for (const token of message.tokens ?? []) {
      if (token.is_final !== true || typeof token.text !== 'string') continue;
      if (token.text === '<end>') continue;
      if (token.text !== '<fin>') {
        this.said += token.text;
        continue;
      }
      const fin = this.fins.shift();
      if (!fin) continue;
      if (fin.kind === 'end') {
        this.said = '';
      } else if (fin.settle) {
        this.misses = 0;
        fin.settle(this.said.replace(/\s+/g, ' ').trim());
      }
    }
    if (message.finished) this.dropped('the recogniser ended the stream');
  }

  /** A phrase the stream did not hear in time. */
  private missed(why: string): void {
    this.misses += 1;
    this.deps.log?.(`[stream-stt] ${why} (${this.misses} in a row)`);
    if (this.misses >= MISSES_MAX) this.dropped('too many misses');
  }

  /** The connection is gone, or is not to be trusted: everyone waiting is answered null; it opens again later. */
  private dropped(why: string, detail?: unknown): void {
    if (this.state === 'closed' || this.state === 'off') return;
    this.deps.log?.(`[stream-stt] ${why}`, detail);
    this.teardown();
    if (why !== 'too many misses') this.misses += 1;
    if (this.misses >= MISSES_MAX) {
      this.misses = 0;
      this.state = 'resting';
      this.restUntil = this.deps.now() + REST_MS;
      return;
    }
    this.state = 'idle';
    this.retry = this.deps.setTimer(() => {
      this.retry = null;
      this.open();
    }, RECONNECT_MS);
  }

  private teardown(): void {
    this.epoch += 1;
    this.clearConnectTimer();
    if (this.keepalive !== null) this.deps.clearTimer(this.keepalive);
    if (this.retry !== null) this.deps.clearTimer(this.retry);
    this.keepalive = null;
    this.retry = null;
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null;
      try {
        ws.close();
      } catch {
        // already closed
      }
    }
    const waiting = this.fins;
    this.fins = [];
    this.said = '';
    this.covered = false;
    this.queue = [];
    this.queued = 0;
    for (const fin of waiting) fin.settle?.(null);
  }

  /** The voice stops. */
  close(): void {
    if (this.state === 'closed') return;
    this.teardown();
    this.state = 'closed';
  }
}
