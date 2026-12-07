import 'server-only';
import { NextResponse } from 'next/server';
import { auth, currentUser } from '@clerk/nextjs/server';

/**
 * Guard for Next-side super-admin API routes: platform super-admins with 2FA
 * only (the same rule as the /super-admin layout). Returns the error response
 * to send, or null when the caller is allowed.
 */
export async function superAdminDenied(): Promise<NextResponse | null> {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const user = await currentUser();
  const role = (user?.publicMetadata as Record<string, unknown> | null)?.platform_role;
  if (role !== 'super_admin') return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  if (user?.twoFactorEnabled !== true) return NextResponse.json({ error: '2FA required' }, { status: 403 });
  return null;
}
