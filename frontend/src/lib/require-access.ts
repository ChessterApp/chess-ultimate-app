/**
 * Server-side route guard for gated features. Call at the top of a gated
 * route's server layout: it resolves the signed-in user's membership and, if
 * they're restricted (frozen/expired) and the route isn't in their allowlist,
 * redirects to the "membership paused" screen before the page's own data
 * loads. Full-access users pass straight through. (Pages without a guard are
 * covered by the root layout's `MembershipGate`.)
 */
import 'server-only';
import { redirect } from 'next/navigation';
import { isRouteAllowed, PAUSED_PATH } from '@/lib/access-policy';
import { resolveAccessPolicy } from '@/lib/access-membership';

export async function requireAccess(pathname: string): Promise<void> {
  const policy = await resolveAccessPolicy();
  if (isRouteAllowed(policy, pathname)) return;
  redirect(PAUSED_PATH);
}
