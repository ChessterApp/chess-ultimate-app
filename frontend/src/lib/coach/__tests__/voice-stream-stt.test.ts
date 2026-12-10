/**
 * The student's words while they are being said (voice-stream-stt.ts, 10.12): one connection to the streaming
 * recogniser, a phrase's words at «finalize», and null — «send the recording» — whenever the stream does not
 * have them whole and in time.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { FIN_WAIT_MS, KEEPALIVE_MS, MISSES_MAX, RECONNECT_MS, REST_MS, SEND_SAMPLES, StreamEar, type StreamSocket, type StreamTicket } from '../voice-stream-stt';

class FakeSocket implements StreamSocket {
  sent: (string | ArrayBuffer)[] = [];
  closed = false;
  onopen: ((ev?: unknown) => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onclose: ((ev?: unknown) => void) | null = null;
  onerror: ((ev?: unknown) => void) | null = null;
  send(data: string | ArrayBuffer) { if (this.closed) throw new Error('closed'); this.sent.push(data); }
  close() { this.closed = true; }
  texts() { return this.sent.filter((s): s is string => typeof s === 'string').map((s) => JSON.parse(s)); }
  samples() { return this.sent.filter((s): s is ArrayBuffer => typeof s !== 'string').reduce((n, b) => n + b.byteLength / 2, 0); }
  say(...tokens: (string | [string, boolean])[]) {
    this.onmessage?.({ data: JSON.stringify({ tokens: tokens.map((t) => (typeof t === 'string' ? { text: t, is_final: true } : { text: t[0], is_final: t[1] })) }) });
  }
}

const TICKET: StreamTicket = { provider: 'soniox', url: 'wss://stt.example/ws', config: { api_key: 'temp', model: 'stt-rt-v6' } };

function world(ticket: () => Promise<StreamTicket | null> = async () => TICKET) {
  let now = 0;
  let seq = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const sockets: FakeSocket[] = [];
  const tickets = { asked: 0 };
  const ear = new StreamEar({
    ticket: () => { tickets.asked += 1; return ticket(); },
    socket: () => { const s = new FakeSocket(); sockets.push(s); return s; },
    now: () => now,
    setTimer: (fn, ms) => { timers.set(++seq, { at: now + ms, fn }); return seq; },
    clearTimer: (id) => { timers.delete(id as number); },
  });
  const pass = async (ms: number) => {
    const end = now + ms;
    for (;;) {
      const due = [...timers.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      timers.delete(due[0]);
      now = due[1].at;
      due[1].fn();
      await Promise.resolve();
    }
    now = end;
    await Promise.resolve(); await Promise.resolve();
  };
  const connect = async () => {
    ear.open();
    await pass(0);
    const s = sockets.at(-1)!;
    s.onopen?.();
    return s;
  };
  return { ear, sockets, tickets, pass, connect };
}

const pcm = (n: number) => new Int16Array(n).fill(7);

describe('the stream that hears a phrase while it is said', () => {
  let w: ReturnType<typeof world>;
  beforeEach(() => { w = world(); });

  it('opens with the ticket\'s first message and takes utterances only once open', async () => {
    w.ear.open();
    expect(w.ear.ready).toBe(false);
    w.ear.begin(pcm(4800));
    expect(w.ear.finalize()).toBeNull();                  // not connected: the recording goes at once, no waiting
    await w.pass(0);
    const s = w.sockets[0];
    s.onopen?.();
    expect(w.ear.ready).toBe(true);
    expect(s.texts()[0]).toEqual(TICKET.config);
    // the utterance that began before the connection opened is not in the stream whole
    w.ear.feed(pcm(1600));
    expect(w.ear.finalize()).toBeNull();
    expect(s.samples()).toBe(0);
  });

  it('sends the opening at once, the rest in pieces, and gives the words at «<fin>»', async () => {
    const s = await w.connect();
    w.ear.begin(pcm(7200));
    expect(s.samples()).toBe(7200);
    for (let i = 0; i < 4; i++) w.ear.feed(pcm(128));     // 512 samples: under a piece
    expect(s.samples()).toBe(7200);
    w.ear.feed(pcm(128));
    expect(s.samples()).toBe(7200 + SEND_SAMPLES);
    w.ear.feed(pcm(128));
    const words = w.ear.finalize()!;
    expect(s.samples()).toBe(7200 + SEND_SAMPLES + 128);  // what was waiting went before «finalize»
    expect(s.texts().at(-1)).toEqual({ type: 'finalize' });
    s.say(['Ка', false]);                                  // not final: not words yet
    s.say(' Ка', 'кой', ' здесь', ' лучший', ' ход', '?', '<fin>');
    expect(await words).toBe('Какой здесь лучший ход?');
  });

  it('a phrase the student went on with is given whole at the next quiet', async () => {
    const s = await w.connect();
    w.ear.begin(pcm(4800));
    const first = w.ear.finalize()!;
    s.say('Покажи', ' мне', '<fin>');
    expect(await first).toBe('Покажи мне');
    w.ear.feed(pcm(6400));
    const whole = w.ear.finalize()!;
    s.say(' французскую', ' защиту.', '<fin>');
    expect(await whole).toBe('Покажи мне французскую защиту.');
  });

  it('forgets an utterance at its end, in the stream\'s own order', async () => {
    const s = await w.connect();
    w.ear.begin(pcm(4800));
    const one = w.ear.finalize()!;
    w.ear.end();                                           // 0.7 s of quiet: the utterance is over
    expect(s.texts().filter((m) => m.type === 'finalize')).toHaveLength(2);
    w.ear.begin(pcm(4800));                                // the next phrase begins before the answers came
    const two = w.ear.finalize()!;
    s.say('Конь', ' f3.', '<fin>', '<fin>', ' Ферзь', ' h7.', '<fin>');
    expect(await one).toBe('Конь f3.');
    expect(await two).toBe('Ферзь h7.');
  });

  it('a knock too short to be a phrase leaves nothing behind', async () => {
    const s = await w.connect();
    w.ear.begin(pcm(4800));
    w.ear.end();                                           // dropped by the cutter: no early quiet was reached
    w.ear.begin(pcm(4800));
    const words = w.ear.finalize()!;
    s.say(' тук', '<fin>', ' Сделай', ' рокировку.', '<fin>');
    expect(await words).toBe('Сделай рокировку.');
  });

  it('a noise is «», not null: nothing is asked and no recording is sent', async () => {
    const s = await w.connect();
    w.ear.begin(pcm(4800));
    const words = w.ear.finalize()!;
    s.say('<fin>');
    expect(await words).toBe('');
  });

  it('words that do not come in time are null, and the late answer does not shift the next phrase', async () => {
    const s = await w.connect();
    w.ear.begin(pcm(4800));
    const late = w.ear.finalize()!;
    await w.pass(FIN_WAIT_MS);
    expect(await late).toBeNull();
    expect(w.ear.ready).toBe(true);                        // one miss: the stream goes on
    w.ear.end();
    w.ear.begin(pcm(4800));
    const next = w.ear.finalize()!;
    s.say(' Поздно.', '<fin>', '<fin>', ' Верни', ' ход.', '<fin>');
    expect(await next).toBe('Верни ход.');
  });

  it('rests after misses in a row and comes back by itself', async () => {
    const s = await w.connect();
    for (let i = 0; i < MISSES_MAX; i++) {
      w.ear.begin(pcm(4800));
      const words = w.ear.finalize()!;
      await w.pass(FIN_WAIT_MS);
      expect(await words).toBeNull();
      w.ear.end();
    }
    expect(w.ear.status).toBe('resting');
    expect(s.closed).toBe(true);
    w.ear.begin(pcm(4800));
    expect(w.ear.finalize()).toBeNull();
    expect(w.sockets).toHaveLength(1);                     // left alone while it rests
    await w.pass(REST_MS);
    w.ear.begin(pcm(4800));                                // the next utterance after the rest opens it again
    await w.pass(0);
    expect(w.sockets).toHaveLength(2);
    w.sockets[1].onopen?.();
    expect(w.ear.ready).toBe(true);
  });

  it('a connection that drops answers everyone null and opens again; an utterance cut by the drop is not the stream\'s', async () => {
    const s = await w.connect();
    w.ear.begin(pcm(4800));
    const words = w.ear.finalize()!;
    s.onclose?.();
    expect(await words).toBeNull();
    expect(w.ear.ready).toBe(false);
    await w.pass(RECONNECT_MS);
    expect(w.sockets).toHaveLength(2);
    w.sockets[1].onopen?.();
    w.ear.feed(pcm(1600));                                 // the same utterance goes on: it is not whole here
    expect(w.ear.finalize()).toBeNull();
    expect(w.sockets[1].samples()).toBe(0);
    w.ear.end();
    w.ear.begin(pcm(4800));                                // the next one is
    expect(w.ear.finalize()).not.toBeNull();
    s.say(' из', ' старого', '<fin>');                     // the old connection is not heard any more
  });

  it('a recogniser that refuses (the key, the balance) is left alone at once', async () => {
    const s = await w.connect();
    w.ear.begin(pcm(4800));
    const words = w.ear.finalize()!;
    s.onmessage?.({ data: JSON.stringify({ error_code: 402, error_message: 'Organization balance exhausted' }) });
    expect(await words).toBeNull();
    expect(w.ear.status).toBe('resting');
  });

  it('holds an idle connection with a keepalive, and not while audio is going', async () => {
    const s = await w.connect();
    await w.pass(KEEPALIVE_MS * 2);
    expect(s.texts().filter((m) => m.type === 'keepalive')).toHaveLength(2);
    const before = s.texts().length;
    for (let t = 0; t < KEEPALIVE_MS; t += 1000) { w.ear.begin(pcm(4800)); w.ear.end(); await w.pass(1000); }
    expect(s.texts().slice(before).filter((m) => m.type === 'keepalive')).toHaveLength(0);
  });

  it('a server that gives no ticket turns the stream off for the conversation', async () => {
    w = world(async () => null);
    w.ear.open();
    await w.pass(0);
    expect(w.ear.status).toBe('off');
    w.ear.begin(pcm(4800));
    w.ear.open();
    await w.pass(REST_MS);
    expect(w.tickets.asked).toBe(1);
    expect(w.sockets).toHaveLength(0);
  });

  it('a ticket that fails is tried again, then left for a rest', async () => {
    w = world(async () => { throw new Error('stt-stream 502'); });
    w.ear.open();
    await w.pass(0);
    expect(w.ear.status).toBe('idle');
    await w.pass(RECONNECT_MS);
    expect(w.tickets.asked).toBe(2);
    expect(w.ear.status).toBe('resting');
  });

  it('closed, it sends nothing and waits for nothing', async () => {
    const s = await w.connect();
    w.ear.begin(pcm(4800));
    const words = w.ear.finalize()!;
    w.ear.close();
    expect(await words).toBeNull();
    expect(s.closed).toBe(true);
    w.ear.open();
    w.ear.begin(pcm(4800));
    await w.pass(REST_MS);
    expect(w.sockets).toHaveLength(1);
  });
});
