'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@clerk/nextjs';
import { useTranslations } from 'next-intl';
import { useSubscription } from '@/hooks/useSubscription';
import { useOrganization } from '@/contexts/OrganizationContext';
import LoadingScreen from '@/components/LoadingScreen';
import PlansSheet from '@/components/access/PlansSheet';
import SubscriptionCheckFailed from '@/components/access/SubscriptionCheckFailed';
import WheelGame from '@/components/wheel/WheelGame';

export default function WheelPage() {
  const { isSignedIn, isLoaded } = useAuth();
  const subscription = useSubscription();
  const { org } = useOrganization();
  // The wheel is free on chess-empire.chesster.io — no subscription check, no plans sheet.
  const isFree = org?.slug === 'chess-empire';
  const router = useRouter();
  const t = useTranslations('wheel');

  // Redirect unauthenticated users to sign-in (same pattern as /coach).
  useEffect(() => {
    if (isLoaded && !isSignedIn) {
      router.push('/sign-in');
    }
  }, [isLoaded, isSignedIn, router]);

  if (!isLoaded || (!isFree && subscription.loading)) {
    return <LoadingScreen isVisible={true} />;
  }

  if (!isSignedIn) {
    return null; // Will redirect via useEffect
  }

  if (!isFree && subscription.error) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <SubscriptionCheckFailed onRetry={subscription.retry} />
      </div>
    );
  }

  if (!isFree && !subscription.active) {
    const close = () => {
      if (window.history.length > 1) router.back();
      else router.push('/games');
    };
    return (
      <>
        {/* The real wheel page stays behind the sheet, inert — the game is Pro-only. */}
        <div inert aria-hidden="true" data-testid="wheel-behind-sheet">
          <WheelGame />
        </div>
        <PlansSheet
          title={t('plansTitle')}
          subtitle={t('plansSubtitle')}
          closeLabel={t('plansClose')}
          footnote={t('plansFootnote')}
          onClose={close}
        />
      </>
    );
  }

  return <WheelGame />;
}
