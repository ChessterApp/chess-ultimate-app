/**
 * POST /api/beta-feedback — public Android beta feedback.
 *   - valid post stores one row (+ screenshots in the private bucket).
 *   - missing / too-long message, bad type and bad file type → 400, nothing stored.
 *   - honeypot hit → 200 with nothing stored.
 *   - 6th post from one IP within the hour → 429.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const state: { userId: string | null } = { userId: null };
const inserts: Array<Record<string, unknown>> = [];
const uploads: Array<{ bucket: string; path: string; contentType?: string }> = [];
const insertResult = vi.fn();

vi.mock('@clerk/nextjs/server', () => ({
  auth: async () => ({ userId: state.userId }),
}));

vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from: (table: string) => {
      if (table !== 'beta_feedback') throw new Error(`unexpected table ${table}`);
      return {
        insert: async (row: Record<string, unknown>) => {
          inserts.push(row);
          return insertResult();
        },
      };
    },
    storage: {
      from: (bucket: string) => ({
        upload: async (path: string, _file: File, opts: { contentType?: string }) => {
          uploads.push({ bucket, path, contentType: opts.contentType });
          return { data: { path }, error: null };
        },
        remove: async () => ({ data: [], error: null }),
      }),
    },
  },
}));

import { POST } from '../route';
import { _resetRateLimitForTests } from '@/lib/in-memory-rate-limit';

function post(fields: Record<string, string | File | File[]>, ip = '10.0.0.1'): NextRequest {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    for (const v of Array.isArray(value) ? value : [value]) form.append(key, v);
  }
  return new NextRequest('http://localhost/api/beta-feedback', {
    method: 'POST',
    body: form,
    headers: { 'x-forwarded-for': ip, 'user-agent': 'Mozilla/5.0 (Linux; Android 14; Pixel 8)' },
  });
}

const valid = { type: 'bug', message: 'The board froze after castling.' };

beforeEach(() => {
  _resetRateLimitForTests();
  state.userId = null;
  inserts.length = 0;
  uploads.length = 0;
  insertResult.mockReset();
  insertResult.mockReturnValue({ error: null });
});

describe('POST /api/beta-feedback', () => {
  it('stores a valid post with rating, email, device info and screenshots', async () => {
    state.userId = 'user_tester';
    const shot = new File(['png-bytes'], 'shot.png', { type: 'image/png' });
    const res = await POST(
      post({
        ...valid,
        rating: '4',
        email: 'tester@example.com',
        device_info: JSON.stringify({ androidVersion: '14', deviceModel: 'Pixel 8', evil: 'x' }),
        screenshots: [shot],
      }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(inserts).toHaveLength(1);
    const row = inserts[0];
    expect(row).toMatchObject({
      type: 'bug',
      rating: 4,
      message: 'The board froze after castling.',
      email: 'tester@example.com',
      clerk_id: 'user_tester',
    });
    expect(row.device_info).toEqual({
      androidVersion: '14',
      deviceModel: 'Pixel 8',
      userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8)',
    });
    expect(uploads).toEqual([{ bucket: 'beta-feedback', path: `${row.id}/1.png`, contentType: 'image/png' }]);
    expect(row.screenshot_paths).toEqual([`${row.id}/1.png`]);
  });

  it('accepts a signed-out post with no optional fields', async () => {
    const res = await POST(post({ type: 'general', message: 'Nice app' }));
    expect(res.status).toBe(200);
    expect(inserts[0]).toMatchObject({ clerk_id: null, rating: null, email: null, screenshot_paths: [] });
  });

  it('rejects a missing message', async () => {
    const res = await POST(post({ type: 'idea', message: '   ' }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'message_required' });
    expect(inserts).toHaveLength(0);
  });

  it('rejects a message over 2000 characters', async () => {
    const res = await POST(post({ type: 'idea', message: 'a'.repeat(2001) }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'message_too_long' });
    expect(inserts).toHaveLength(0);
  });

  it('rejects an unknown type', async () => {
    const res = await POST(post({ type: 'praise', message: 'hi' }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'invalid_type' });
  });

  it('rejects a bad rating and a bad email', async () => {
    expect((await POST(post({ ...valid, rating: '9' }))).status).toBe(400);
    expect((await POST(post({ ...valid, email: 'not-an-email' }))).status).toBe(400);
    expect(inserts).toHaveLength(0);
  });

  it('rejects a non-image screenshot', async () => {
    const pdf = new File(['%PDF'], 'doc.pdf', { type: 'application/pdf' });
    const res = await POST(post({ ...valid, screenshots: [pdf] }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'invalid_file_type' });
    expect(uploads).toHaveLength(0);
    expect(inserts).toHaveLength(0);
  });

  it('rejects a screenshot over 5 MB and more than 3 screenshots', async () => {
    const big = new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'big.png', { type: 'image/png' });
    expect((await POST(post({ ...valid, screenshots: [big] }))).status).toBe(400);
    const small = () => new File(['x'], 's.png', { type: 'image/png' });
    const res = await POST(post({ ...valid, screenshots: [small(), small(), small(), small()] }));
    expect(await res.json()).toEqual({ error: 'too_many_screenshots' });
    expect(uploads).toHaveLength(0);
  });

  it('answers a honeypot hit with 200 and stores nothing', async () => {
    const shot = new File(['png'], 'shot.png', { type: 'image/png' });
    const res = await POST(post({ ...valid, website: 'http://spam.example', screenshots: [shot] }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(inserts).toHaveLength(0);
    expect(uploads).toHaveLength(0);
  });

  it('limits each IP to 5 posts per hour (6th → 429)', async () => {
    for (let i = 0; i < 5; i++) {
      expect((await POST(post(valid, '10.0.0.9'))).status).toBe(200);
    }
    const sixth = await POST(post(valid, '10.0.0.9'));
    expect(sixth.status).toBe(429);
    expect(sixth.headers.get('Retry-After')).toBeTruthy();
    expect(inserts).toHaveLength(5);
    // Another IP is unaffected.
    expect((await POST(post(valid, '10.0.0.10'))).status).toBe(200);
  });

  it('returns 500 when the insert fails', async () => {
    insertResult.mockReturnValue({ error: { message: 'relation does not exist' } });
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await POST(post(valid));
    expect(res.status).toBe(500);
    err.mockRestore();
  });
});
