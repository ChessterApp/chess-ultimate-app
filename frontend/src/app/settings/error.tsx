'use client';

import { useEffect } from 'react';
import { useTranslations } from 'next-intl';
import { Settings } from 'lucide-react';
import { reportError } from '@/lib/errorReporter';

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useTranslations('routeError');

  useEffect(() => {
    console.error('Settings error:', error);
    reportError(error, 'component', { page: 'settings', digest: error.digest });
  }, [error]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 p-4">
      <div className="text-center max-w-md">
        <Settings className="h-14 w-14 mx-auto mb-4 text-gray-400" aria-hidden />
        <h2 className="text-2xl font-bold text-gray-800 mb-2">{t('settingsTitle')}</h2>
        <p className="text-gray-500 mb-6">
          {t('settingsBody')}
        </p>
        <div className="space-y-3">
          <button
            onClick={reset}
            className="w-full px-6 py-3 bg-purple-600 text-white rounded-full font-semibold hover:bg-purple-700 transition-colors"
          >
            {t('tryAgain')}
          </button>
          <a
            href="/profile"
            className="block w-full px-6 py-3 bg-gray-100 text-gray-700 rounded-xl font-semibold hover:bg-gray-200 transition-colors"
          >
            {t('backToProfile')}
          </a>
        </div>
      </div>
    </div>
  );
}
