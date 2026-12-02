'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@clerk/nextjs';
import { useTranslations } from 'next-intl';
import { useSubscription } from '@/hooks/useSubscription';
import LoadingScreen from '@/components/LoadingScreen';
import PlansSheet from '@/components/access/PlansSheet';
import WheelGame from '@/components/wheel/WheelGame';

export default function WheelPage() {
  const { isSignedIn, isLoaded } = useAuth();
  const subscription = useSubscription();
  const router = useRouter();
  const t = useTranslations('wheel');

  // Redirect unauthenticated users to sign-in (same pattern as /coach).
  useEffect(() => {
    if (isLoaded && !isSignedIn) {
      router.push('/sign-in');
    }
  }, [isLoaded, isSignedIn, router]);

  if (!isLoaded || subscription.loading) {
    return <LoadingScreen isVisible={true} />;
  }

  if (!isSignedIn) {
    return null; // Will redirect via useEffect
  }

  if (!subscription.active) {
    const close = () => {
      if (window.history.length > 1) router.back();
      else router.push('/games');
    };
    return (
      <div className="relative min-h-[100dvh] overflow-hidden bg-gradient-to-b from-amber-100 to-amber-200">
        {/* Decorative wheel the sheet slides over — the real game is Pro-only. */}
        <div
          aria-hidden="true"
          className="absolute left-1/2 top-[12vh] h-64 w-64 -translate-x-1/2 rounded-full border-8 border-white shadow-xl"
          style={{
            background:
              'conic-gradient(#f87171 0 45deg,#fbbf24 0 90deg,#34d399 0 135deg,#60a5fa 0 180deg,#a78bfa 0 225deg,#f472b6 0 270deg,#fb923c 0 315deg,#2dd4bf 0 360deg)',
          }}
        />
        <PlansSheet
          title={t('plansTitle')}
          subtitle={t('plansSubtitle')}
          closeLabel={t('plansClose')}
          footnote={t('plansFootnote')}
          onClose={close}
        />
      </div>
    );
  }

  return <WheelGame />;
}
