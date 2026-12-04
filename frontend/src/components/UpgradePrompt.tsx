'use client';

import { useState } from 'react';
import { useSubscription } from '@/hooks/useSubscription';
import { useRouter } from 'next/navigation';
import { useAuth } from '@clerk/nextjs';
import { useTranslations } from 'next-intl';
import PlansSheet from '@/components/access/PlansSheet';

export default function UpgradePrompt({ feature }: { feature?: string }) {
  const { active, loading } = useSubscription();
  const { isSignedIn } = useAuth();
  const router = useRouter();
  const t = useTranslations('upgradePrompt');
  const [showPlans, setShowPlans] = useState(false);

  if (loading || active) return null;

  // Plans open in place, like the wheel — `/upgrade/continue` is the paused
  // school-member page and is wrong (and was reported blank) for everyone else.
  if (showPlans) {
    return (
      <PlansSheet
        title={t('title')}
        subtitle={t('plansSubtitle')}
        closeLabel={t('plansClose')}
        footnote={t('plansFootnote')}
        onClose={() => setShowPlans(false)}
      />
    );
  }

  try {
    return (
      <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
        <div className="bg-white dark:bg-gray-900 rounded-2xl p-8 max-w-md w-full text-center shadow-2xl">
          <div className="text-5xl mb-4">👑</div>
          <h2 className="text-2xl font-bold mb-2">{t('title')}</h2>
          <p className="text-gray-500 dark:text-gray-400 mb-6">
            {feature
              ? t('description', { feature })
              : t('descriptionGeneric')}
          </p>
          <button
            onClick={() => (isSignedIn ? setShowPlans(true) : router.push('/onboarding'))}
            className="w-full bg-purple-600 text-white font-bold py-3 rounded-full hover:bg-purple-700 transition-colors"
          >
            {t('viewPlans')}
          </button>
          <button
            onClick={() => window.history.back()}
            className="mt-3 text-gray-400 text-sm hover:text-gray-600"
          >
            {t('maybeLater')}
          </button>
        </div>
      </div>
    );
  } catch (err) {
    // If translations fail to load, silently hide the prompt instead of crashing
    return null;
  }
}
