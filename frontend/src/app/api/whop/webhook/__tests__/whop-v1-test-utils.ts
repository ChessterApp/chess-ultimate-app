import { signWebhook } from '../verify';

export const TEST_SECRET = 'ws_test_webhook_secret';

/** A Request signed the way Whop v1 (Standard Webhooks) signs deliveries. */
export function signedRequest(
  body: Record<string, unknown> | string,
  opts: { secret?: string; timestamp?: number; id?: string; tamper?: boolean } = {},
): Request {
  const raw = typeof body === 'string' ? body : JSON.stringify(body);
  const id = opts.id ?? 'msg_test_1';
  const ts = String(opts.timestamp ?? Math.floor(Date.now() / 1000));
  const sig = signWebhook(opts.secret ?? TEST_SECRET, id, ts, raw);
  return new Request('http://localhost/api/whop/webhook', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'webhook-id': id,
      'webhook-timestamp': ts,
      'webhook-signature': `v1,${sig}`,
    },
    body: opts.tamper ? raw.replace('mem_', 'mem_evil_') : raw,
  });
}

type Row = Record<string, unknown>;

/**
 * Minimal in-memory stand-in for the supabase-admin query builder: supports
 * select/insert/update + eq + maybeSingle, and awaiting insert/update/upsert.
 */
export function createFakeSupabase() {
  const tables: Record<string, Row[]> = {};
  const failInserts = new Set<string>();
  let seq = 0;

  function from(name: string) {
    const rows = (tables[name] ??= []);
    let op: 'select' | 'insert' | 'update' | 'upsert' = 'select';
    let payload: Row = {};
    const filters: [string, unknown][] = [];

    const run = (): { data: Row | null; error: unknown } => {
      if (op === 'insert' || op === 'upsert') {
        if (failInserts.has(name)) throw new Error(`insert into ${name} failed`);
        const row = { id: `${name}_${++seq}`, ...payload };
        rows.push(row);
        return { data: row, error: null };
      }
      const match = rows.find((r) => filters.every(([c, v]) => r[c] === v)) ?? null;
      if (op === 'update' && match) Object.assign(match, payload);
      return { data: match, error: null };
    };

    const chain = {
      select: () => chain,
      insert: (p: Row) => ((op = 'insert'), (payload = p), chain),
      upsert: (p: Row) => ((op = 'upsert'), (payload = p), chain),
      update: (p: Row) => ((op = 'update'), (payload = p), chain),
      eq: (c: string, v: unknown) => (filters.push([c, v]), chain),
      maybeSingle: async () => run(),
      then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) =>
        Promise.resolve().then(run).then(res, rej),
    };
    return chain;
  }

  return { tables, failInserts, client: { from } };
}
