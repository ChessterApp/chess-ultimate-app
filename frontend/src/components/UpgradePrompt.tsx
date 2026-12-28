'use client';

import { useState, type ReactNode } from 'react';
import { useSubscription } from '@/hooks/useSubscription';
import { useRouter } from 'next/navigation';
import { useAuth } from '@clerk/nextjs';
import { useTranslations } from 'next-intl';
import { Crown } from 'lucide-react';
import PlansSheet from '@/components/access/PlansSheet';
import SubscriptionCheckFailed from '@/components/access/SubscriptionCheckFailed';

/**
 * The premium paywall. With `children` (the feature, or a preview of it) the
 * paywall sits over that feature, dimmed, and "Maybe later" closes back onto
 * it — an "unlock" button reopens it. The overlay is scoped to the feature's
 * box, not the viewport, so the desktop sidebar beside it stays usable.
 * Without children it is a full-screen prompt and "Maybe later" goes back.
 */
export default function UpgradePrompt({ feature, children }: { feature?: string; children?: ReactNode }) {
  const { active, loading, error, retry } = useSubscription();
  const { isSignedIn } = useAuth();
  const router = useRouter();
  const t = useTranslations('upgradePrompt');
  const tAction = useTranslations('actions');
  const [showPlans, setShowPlans] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  if (loading || active) return null;

  // The check failed: we don't know the plan, so never ask to pay — offer to
  // check again where the paywall would have been.
  if (error) {
    return (
      <div className={children ? 'relative' : undefined}>
        {children && <div inert>{children}</div>}
        <div
          className={`${children ? 'absolute z-10' : 'fixed z-50'} inset-0 bg-black/60 flex items-center justify-center p-4`}
        >
          <SubscriptionCheckFailed onRetry={retry} />
        </div>
      </div>
    );
  }

  // Plans open in place, like the wheel — `/upgrade/continue` is the paused
  // school-member page and is wrong (and was reported blank) for everyone else.
  const plans = showPlans && (
    <PlansSheet
      title={t('title')}
      subtitle={t('plansSubtitle')}
      closeLabel={t('plansClose')}
      footnote={t('plansFootnote')}
      onClose={() => setShowPlans(false)}
    />
  );

  const prompt = (
    <div
      className={`${children ? 'absolute z-10 backdrop-blur-[2px]' : 'fixed z-50 backdrop-blur-sm'} inset-0 bg-black/60 flex items-center justify-center p-4`}
      data-testid="upgrade-prompt-overlay"
    >
      <div className="bg-white dark:bg-gray-900 text-gray-900 dark:text-white rounded-2xl p-8 max-w-md w-full text-center shadow-2xl">
        <Crown className="h-12 w-12 mx-auto mb-4 text-brand-600" aria-hidden />
        <h2 className="text-2xl font-bold mb-2">{t('title')}</h2>
        <p className="text-gray-500 dark:text-gray-400 mb-6">
          {feature
            ? t('description', { feature })
            : t('descriptionGeneric')}
        </p>
        <button
          onClick={() => (isSignedIn ? setShowPlans(true) : router.push('/onboarding'))}
          className="w-full bg-brand-600 text-white font-bold py-3 rounded-full hover:bg-brand-700 transition-colors"
        >
          {tAction('upgrade')}
        </button>
        <button
          onClick={() => (children ? setDismissed(true) : window.history.back())}
          className="mt-3 min-h-11 px-4 text-gray-500 text-sm hover:text-gray-700 dark:hover:text-gray-300"
        >
          {t('maybeLater')}
        </button>
      </div>
    </div>
  );

  if (!children) return plans || prompt;

  return (
    <div className="relative" data-testid="upgrade-prompt-feature">
      {/* The feature stays visible but out of reach while the prompt is up. */}
      <div inert={!dismissed || showPlans}>{children}</div>
      {plans || (dismissed ? (
        <button
          onClick={() => setDismissed(false)}
          className="absolute inset-x-0 bottom-6 mx-auto flex w-max min-h-11 items-center gap-2 px-6 rounded-full bg-brand-600 text-white font-bold shadow-lg hover:bg-brand-700 transition-colors"
        >
          <Crown className="h-5 w-5" aria-hidden />
          {t('title')}
        </button>
      ) : prompt)}
    </div>
  );
}
