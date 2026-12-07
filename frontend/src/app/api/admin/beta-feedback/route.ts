import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { superAdminDenied } from '@/lib/super-admin-auth';
import {
  FEEDBACK_BUCKET,
  isFeedbackStatus,
  isFeedbackType,
  type BetaFeedbackRow,
} from '@/lib/beta-feedback';

export const dynamic = 'force-dynamic';

/**
 * Beta-tester feedback for /super-admin/feedback (super-admins with 2FA only).
 *   GET   ?status=&type=  newest 200 rows, screenshots as 10-minute signed URLs.
 *   PATCH { id, status }  move a row through new → seen → done.
 * Not under /api/super-admin: that path is rewritten to the Flask backend.
 */

const LIST_LIMIT = 200;
const SIGNED_URL_SECONDS = 600;

function jsonError(error: string, status: number) {
  return NextResponse.json({ error }, { status });
}

export async function GET(req: NextRequest) {
  const denied = await superAdminDenied();
  if (denied) return denied;

  const status = req.nextUrl.searchParams.get('status');
  const type = req.nextUrl.searchParams.get('type');
  if (status && !isFeedbackStatus(status)) return jsonError('invalid_status', 400);
  if (type && !isFeedbackType(type)) return jsonError('invalid_type', 400);

  let query = supabaseAdmin
    .from('beta_feedback')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(LIST_LIMIT);
  if (status) query = query.eq('status', status);
  if (type) query = query.eq('type', type);

  const { data, error } = await query;
  if (error) {
    console.error('[admin/beta-feedback] list failed:', error);
    return jsonError('list_failed', 502);
  }
  const rows = (data ?? []) as BetaFeedbackRow[];

  const paths = rows.flatMap((r) => r.screenshot_paths ?? []);
  const urls = new Map<string, string>();
  if (paths.length > 0) {
    const { data: signed, error: signError } = await supabaseAdmin.storage
      .from(FEEDBACK_BUCKET)
      .createSignedUrls(paths, SIGNED_URL_SECONDS);
    if (signError) console.warn('[admin/beta-feedback] signing screenshots failed:', signError);
    for (const s of signed ?? []) if (s.path && s.signedUrl) urls.set(s.path, s.signedUrl);
  }

  return NextResponse.json({
    feedback: rows.map((r) => ({
      ...r,
      screenshot_urls: (r.screenshot_paths ?? []).map((p) => urls.get(p)).filter(Boolean),
    })),
  });
}

export async function PATCH(req: NextRequest) {
  const denied = await superAdminDenied();
  if (denied) return denied;

  const body = (await req.json().catch(() => null)) as { id?: unknown; status?: unknown } | null;
  if (!body || typeof body.id !== 'string' || !body.id) return jsonError('invalid_id', 400);
  if (!isFeedbackStatus(body.status)) return jsonError('invalid_status', 400);

  const { error } = await supabaseAdmin.from('beta_feedback').update({ status: body.status }).eq('id', body.id);
  if (error) {
    console.error('[admin/beta-feedback] status update failed:', error);
    return jsonError('update_failed', 502);
  }
  return NextResponse.json({ ok: true });
}
