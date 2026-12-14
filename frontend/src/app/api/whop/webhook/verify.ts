import crypto from 'crypto';

/**
 * Verify a Whop v1 webhook (Standard Webhooks spec).
 *
 * Whop sends `webhook-id`, `webhook-timestamp` (unix seconds) and
 * `webhook-signature` — a space-separated list of `v1,<base64>` entries. Each
 * is an HMAC SHA-256 of `${id}.${timestamp}.${rawBody}`. The key is the
 * base64-decoded remainder of a `whsec_…` secret, or the whole `ws_…` secret
 * as UTF-8 bytes (Whop's own secrets).
 *
 * Returns a discriminated result so the caller can map to the right HTTP
 * status (401 on bad/missing sig, 500 on missing env var = fail closed).
 */

export const TIMESTAMP_TOLERANCE_SECONDS = 5 * 60;

export type WebhookHeaders = {
  id: string | null | undefined;
  timestamp: string | null | undefined;
  signature: string | null | undefined;
};

export type VerifyResult =
  | { ok: true }
  | {
      ok: false;
      reason: 'no_secret' | 'no_signature' | 'stale_timestamp' | 'bad_signature';
    };

function signingKey(secret: string): Buffer {
  if (secret.startsWith('whsec_')) {
    return Buffer.from(secret.slice('whsec_'.length), 'base64');
  }
  return Buffer.from(secret, 'utf8');
}

export function signWebhook(
  secret: string,
  id: string,
  timestamp: string,
  rawBody: string,
): string {
  return crypto
    .createHmac('sha256', signingKey(secret))
    .update(`${id}.${timestamp}.${rawBody}`, 'utf8')
    .digest('base64');
}

export function verifyWhopSignature(
  rawBody: string,
  headers: WebhookHeaders,
  secret: string | undefined,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): VerifyResult {
  if (!secret) return { ok: false, reason: 'no_secret' };
  const { id, timestamp, signature } = headers;
  if (!id || !timestamp || !signature) {
    return { ok: false, reason: 'no_signature' };
  }

  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(nowSeconds - ts) > TIMESTAMP_TOLERANCE_SECONDS) {
    return { ok: false, reason: 'stale_timestamp' };
  }

  const expected = Buffer.from(signWebhook(secret, id, timestamp, rawBody), 'base64');
  const matched = signature.split(' ').some((entry) => {
    const [version, sig] = entry.split(',', 2);
    if (version !== 'v1' || !sig) return false;
    const provided = Buffer.from(sig, 'base64');
    return (
      provided.length === expected.length &&
      crypto.timingSafeEqual(provided, expected)
    );
  });

  return matched ? { ok: true } : { ok: false, reason: 'bad_signature' };
}
