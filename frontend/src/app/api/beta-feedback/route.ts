import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@clerk/nextjs/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { rateLimit } from '@/lib/in-memory-rate-limit';
import {
  FEEDBACK_BUCKET,
  HONEYPOT_FIELD,
  MAX_MESSAGE_LENGTH,
  MAX_SCREENSHOTS,
  MAX_SCREENSHOT_BYTES,
  SCREENSHOT_TYPES,
  isFeedbackType,
  isValidEmail,
  sanitizeDeviceInfo,
} from '@/lib/beta-feedback';

export const dynamic = 'force-dynamic';

/**
 * POST /api/beta-feedback — public feedback from Android beta testers
 * (multipart form from /beta-feedback). Signed-out posts are allowed; a
 * signed-in tester's clerk_id is attached. Rows and screenshots are written
 * with the service role (table and bucket have no public policies).
 */

const FEEDBACK_RATE_LIMIT = 5;
const FEEDBACK_WINDOW_MS = 60 * 60 * 1000;

function clientIp(req: NextRequest): string {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0]!.trim();
  return req.headers.get('x-real-ip') ?? 'unknown';
}

function jsonError(error: string, status: number) {
  return NextResponse.json({ error }, { status });
}

async function signedInUserId(): Promise<string | null> {
  try {
    return (await auth()).userId ?? null;
  } catch {
    return null;
  }
}

export async function POST(req: NextRequest) {
  const limit = rateLimit(`beta-feedback:${clientIp(req)}`, FEEDBACK_RATE_LIMIT, FEEDBACK_WINDOW_MS);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: 'rate_limited' },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSeconds) } },
    );
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return jsonError('invalid_form', 400);
  }

  // Bots fill every field; answer as if it worked and store nothing.
  if (String(form.get(HONEYPOT_FIELD) ?? '').trim()) {
    return NextResponse.json({ ok: true });
  }

  const type = form.get('type');
  if (!isFeedbackType(type)) return jsonError('invalid_type', 400);

  const message = String(form.get('message') ?? '').trim();
  if (!message) return jsonError('message_required', 400);
  if (message.length > MAX_MESSAGE_LENGTH) return jsonError('message_too_long', 400);

  const ratingRaw = String(form.get('rating') ?? '').trim();
  const rating = ratingRaw ? Number(ratingRaw) : null;
  if (rating !== null && !(Number.isInteger(rating) && rating >= 1 && rating <= 5)) {
    return jsonError('invalid_rating', 400);
  }

  const email = String(form.get('email') ?? '').trim();
  if (email && !isValidEmail(email)) return jsonError('invalid_email', 400);

  const files = form.getAll('screenshots').filter((f): f is File => f instanceof File && f.size > 0);
  if (files.length > MAX_SCREENSHOTS) return jsonError('too_many_screenshots', 400);
  for (const file of files) {
    if (!SCREENSHOT_TYPES[file.type]) return jsonError('invalid_file_type', 400);
    if (file.size > MAX_SCREENSHOT_BYTES) return jsonError('file_too_large', 400);
  }

  let deviceInfo = {};
  try {
    deviceInfo = sanitizeDeviceInfo(JSON.parse(String(form.get('device_info') ?? '{}')));
  } catch {
    // Malformed device info is not worth rejecting the feedback over.
  }

  const id = crypto.randomUUID();
  const paths: string[] = [];
  try {
    for (const [i, file] of files.entries()) {
      const path = `${id}/${i + 1}.${SCREENSHOT_TYPES[file.type]}`;
      const { error } = await supabaseAdmin.storage
        .from(FEEDBACK_BUCKET)
        .upload(path, file, { contentType: file.type, upsert: false });
      if (error) throw error;
      paths.push(path);
    }

    const { error } = await supabaseAdmin.from('beta_feedback').insert({
      id,
      type,
      rating,
      message,
      email: email || null,
      clerk_id: await signedInUserId(),
      device_info: {
        ...deviceInfo,
        userAgent: (req.headers.get('user-agent') ?? '').slice(0, 300) || undefined,
      },
      screenshot_paths: paths,
    });
    if (error) throw error;
  } catch (err) {
    console.error('[beta-feedback] save failed:', err);
    if (paths.length > 0) await supabaseAdmin.storage.from(FEEDBACK_BUCKET).remove(paths);
    return jsonError('save_failed', 500);
  }

  return NextResponse.json({ ok: true });
}
