import { auth } from '@clerk/nextjs/server';
import { redirect } from 'next/navigation';
import UpgradeContent from '@/components/access/UpgradeContent';
import { personalSubActiveOrFalse, resolveAccessPolicy } from '@/lib/access-membership';

export const dynamic = 'force-dynamic';

/**
 * Bare `/upgrade`: a user already on a personal plan goes home (a failed
 * lookup shows the page as usual); a paused member goes to the page written for their pause
 * (`/upgrade/continue` or `/upgrade/expired`); everyone else gets the same plan
 * picker with the generic upgrade copy.
 */
export default async function UpgradePage() {
  const { userId } = await auth();
  if (!userId) redirect('/sign-in?redirect_url=/upgrade');
  if (await personalSubActiveOrFalse(userId)) redirect('/dashboard');
  const policy = await resolveAccessPolicy();
  if (policy.mode === 'restricted') redirect(policy.upgradePath);
  return <UpgradeContent audience="plans" />;
}
