import { auth } from '@clerk/nextjs/server';
import { redirect } from 'next/navigation';
import UpgradeContent from '@/components/access/UpgradeContent';
import { personalSubActiveOrFalse } from '@/lib/access-membership';

export const dynamic = 'force-dynamic';

export default async function UpgradeContinuePage() {
  const { userId } = await auth();
  if (!userId) redirect('/sign-in?redirect_url=/upgrade/continue');
  // Already on a plan: nothing to pick. A failed lookup shows the page as usual.
  if (await personalSubActiveOrFalse(userId)) redirect('/dashboard');
  return <UpgradeContent audience="continue" />;
}
