'use client';

import { useTranslations } from 'next-intl';
import { RefreshCw } from 'lucide-react';

/**
 * Shown in place of a paywall when the subscription check failed and its
 * automatic retries ran out: we don't know the user's plan, so we must not
 * ask a subscriber to pay. Same card as UpgradePrompt.
 */
export default function SubscriptionCheckFailed({ onRetry }: { onRetry?: () => void }) {
  const t = useTranslations('subscriptionCheck');
  return (
    <div
      className="bg-white dark:bg-gray-900 text-gray-900 dark:text-white rounded-2xl p-8 max-w-md w-full text-center shadow-2xl"
      role="alert"
      data-testid="subscription-check-failed"
    >
      <RefreshCw className="h-12 w-12 mx-auto mb-4 text-brand-600" aria-hidden />
      <h2 className="text-2xl font-bold mb-2">{t('title')}</h2>
      <p className="text-gray-500 dark:text-gray-400 mb-6">{t('description')}</p>
      <button
        onClick={onRetry}
        className="w-full bg-brand-600 text-white font-bold py-3 rounded-full hover:bg-brand-700 transition-colors"
      >
        {t('tryAgain')}
      </button>
    </div>
  );
}
