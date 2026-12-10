'use client';

import { useEffect } from 'react';
import { useTranslations } from 'next-intl';
import { reportError } from '@/lib/errorReporter';

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const tAction = useTranslations('actions');

  useEffect(() => {
    console.error('Position error:', error);
    reportError(error, 'component', { page: 'position', digest: error.digest });
  }, [error]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 p-4">
      <div className="text-center max-w-md">
        <div className="text-6xl mb-4">♞</div>
        <h2 className="text-2xl font-bold text-gray-800 mb-2">Couldn&apos;t load the analysis board</h2>
        <p className="text-gray-500 mb-6">
          Something went wrong loading the analysis board. Let&apos;s try again.
        </p>
        <div className="space-y-3">
          <button
            onClick={reset}
            className="w-full px-6 py-3 bg-purple-600 text-white rounded-full font-semibold hover:bg-purple-700 transition-colors"
          >
            Try Again
          </button>
          <a
            href="/dashboard"
            className="block w-full px-6 py-3 bg-gray-100 text-gray-700 rounded-xl font-semibold hover:bg-gray-200 transition-colors"
          >
            {tAction('home')}
          </a>
        </div>
      </div>
    </div>
  );
}
