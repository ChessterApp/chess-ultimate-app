import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@clerk/nextjs/server';
import { requireApiAccess } from '@/lib/require-api-access';
import { hermesFetch } from '@/lib/coach/hermes-fetch';

const HERMES_URL = process.env.HERMES_URL || 'http://localhost:8642';

/**
 * GET /api/coach/profile — Fetch chess profile for the current user
 */
export async function GET() {
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const denied = await requireApiAccess();
  if (denied) return denied;

  try {
    const response = await hermesFetch(`${HERMES_URL}/api/coach/profile`, {
      headers: { 'X-User-Id': userId },
    }, { timeoutMs: 10000 });

    if (!response.ok) {
      return NextResponse.json(
        { error: `Hermes error: ${response.status}` },
        { status: response.status }
      );
    }

    const data = await response.json();
    return NextResponse.json(data);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    return NextResponse.json({ error: message }, { status: 502 });
  }
}

/**
 * PUT /api/coach/profile — Update chess profile for the current user
 */
export async function PUT(request: NextRequest) {
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const denied = await requireApiAccess();
  if (denied) return denied;

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  try {
    const response = await hermesFetch(`${HERMES_URL}/api/coach/profile`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'X-User-Id': userId,
      },
      body: JSON.stringify(body),
    }, { timeoutMs: 10000 });

    if (!response.ok) {
      return NextResponse.json(
        { error: `Hermes error: ${response.status}` },
        { status: response.status }
      );
    }

    const data = await response.json();
    return NextResponse.json(data);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
