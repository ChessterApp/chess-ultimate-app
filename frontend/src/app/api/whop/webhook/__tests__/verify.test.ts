import crypto from 'crypto';
import { describe, it, expect } from 'vitest';
import { signWebhook, verifyWhopSignature } from '../verify';

// Standard Webhooks published test vector.
const SPEC_SECRET = 'whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw';
const SPEC_ID = 'msg_p5jXN8AQM9LWM0D4loKWxJek';
const SPEC_TS = '1614265330';
const SPEC_BODY = '{"test": 2432232314}';
const SPEC_SIG = 'g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=';

// Whop-style `ws_…` secret: the whole string is the key (UTF-8 bytes).
const WS_SECRET = 'ws_test_secret_123';
const WS_SIG = '6Hcr+rMYnGWPWvXBAvXF/y4vsR01QyRTPlwvuBjJAtc=';

const NOW = Number(SPEC_TS);

function headers(signature: string | null, id: string | null = SPEC_ID, timestamp: string | null = SPEC_TS) {
  return { id, timestamp, signature };
}

describe('signWebhook', () => {
  it('matches the Standard Webhooks test vector (whsec_ key is base64)', () => {
    expect(signWebhook(SPEC_SECRET, SPEC_ID, SPEC_TS, SPEC_BODY)).toBe(SPEC_SIG);
  });

  it('uses a ws_ secret as raw UTF-8 key bytes', () => {
    const computed = crypto
      .createHmac('sha256', Buffer.from(WS_SECRET, 'utf8'))
      .update(`${SPEC_ID}.${SPEC_TS}.${SPEC_BODY}`)
      .digest('base64');
    expect(computed).toBe(WS_SIG);
    expect(signWebhook(WS_SECRET, SPEC_ID, SPEC_TS, SPEC_BODY)).toBe(WS_SIG);
  });
});

describe('verifyWhopSignature', () => {
  it('accepts the known-good vector', () => {
    expect(verifyWhopSignature(SPEC_BODY, headers(`v1,${SPEC_SIG}`), SPEC_SECRET, NOW)).toEqual({ ok: true });
  });

  it('accepts a ws_ secret signature', () => {
    expect(verifyWhopSignature(SPEC_BODY, headers(`v1,${WS_SIG}`), WS_SECRET, NOW)).toEqual({ ok: true });
  });

  it('accepts when any of several space-separated signatures matches', () => {
    const sig = `v1,bm90LXRoZS1zaWc= v2,${SPEC_SIG} v1,${SPEC_SIG}`;
    expect(verifyWhopSignature(SPEC_BODY, headers(sig), SPEC_SECRET, NOW).ok).toBe(true);
  });

  it('rejects a non-v1 version prefix', () => {
    const res = verifyWhopSignature(SPEC_BODY, headers(`v2,${SPEC_SIG}`), SPEC_SECRET, NOW);
    expect(res).toEqual({ ok: false, reason: 'bad_signature' });
  });

  it('rejects a tampered body', () => {
    const res = verifyWhopSignature('{"test": 1}', headers(`v1,${SPEC_SIG}`), SPEC_SECRET, NOW);
    expect(res).toEqual({ ok: false, reason: 'bad_signature' });
  });

  it('rejects a tampered webhook-id', () => {
    const res = verifyWhopSignature(SPEC_BODY, headers(`v1,${SPEC_SIG}`, 'msg_other'), SPEC_SECRET, NOW);
    expect(res).toEqual({ ok: false, reason: 'bad_signature' });
  });

  it('rejects a timestamp more than 5 minutes off (either direction)', () => {
    const sig = headers(`v1,${SPEC_SIG}`);
    expect(verifyWhopSignature(SPEC_BODY, sig, SPEC_SECRET, NOW + 301)).toEqual({ ok: false, reason: 'stale_timestamp' });
    expect(verifyWhopSignature(SPEC_BODY, sig, SPEC_SECRET, NOW - 301)).toEqual({ ok: false, reason: 'stale_timestamp' });
    expect(verifyWhopSignature(SPEC_BODY, sig, SPEC_SECRET, NOW + 299).ok).toBe(true);
  });

  it('rejects a non-numeric timestamp', () => {
    const res = verifyWhopSignature(SPEC_BODY, headers(`v1,${SPEC_SIG}`, SPEC_ID, 'yesterday'), SPEC_SECRET, NOW);
    expect(res).toEqual({ ok: false, reason: 'stale_timestamp' });
  });

  it('rejects when any of the three headers is missing', () => {
    expect(verifyWhopSignature(SPEC_BODY, headers(null), SPEC_SECRET, NOW)).toEqual({ ok: false, reason: 'no_signature' });
    expect(verifyWhopSignature(SPEC_BODY, headers(`v1,${SPEC_SIG}`, null), SPEC_SECRET, NOW)).toEqual({ ok: false, reason: 'no_signature' });
    expect(verifyWhopSignature(SPEC_BODY, headers(`v1,${SPEC_SIG}`, SPEC_ID, null), SPEC_SECRET, NOW)).toEqual({ ok: false, reason: 'no_signature' });
  });

  it('fails closed when the secret is missing or empty', () => {
    expect(verifyWhopSignature(SPEC_BODY, headers(`v1,${SPEC_SIG}`), undefined, NOW)).toEqual({ ok: false, reason: 'no_secret' });
    expect(verifyWhopSignature(SPEC_BODY, headers(`v1,${SPEC_SIG}`), '', NOW)).toEqual({ ok: false, reason: 'no_secret' });
  });

  it('handles garbage signature entries without throwing', () => {
    const res = verifyWhopSignature(SPEC_BODY, headers('~~not-base64~~ v1 ,,'), SPEC_SECRET, NOW);
    expect(res).toEqual({ ok: false, reason: 'bad_signature' });
  });
});
