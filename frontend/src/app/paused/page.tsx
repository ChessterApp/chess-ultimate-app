import { auth } from '@clerk/nextjs/server';
import { redirect } from 'next/navigation';
import MembershipPaused from '@/components/access/MembershipPaused';
import { resolveAccessPolicy } from '@/lib/access-membership';

export const dynamic = 'force-dynamic';

/** The "membership paused" screen; anyone not paused goes back to the app. */
export default async function PausedPage() {
  const { userId } = await auth();
  if (!userId) redirect('/sign-in?redirect_url=/paused');
  const policy = await resolveAccessPolicy();
  if (policy.mode !== 'restricted') redirect('/dashboard');
  return <MembershipPaused />;
}
