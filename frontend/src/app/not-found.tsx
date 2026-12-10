import Link from 'next/link';
import { Puzzle } from 'lucide-react';
import { getTranslations } from 'next-intl/server';

import { loadOrgFromHeaders } from '@/lib/org-from-headers';

export default async function NotFound() {
  const org = await loadOrgFromHeaders();
  const t = await getTranslations('notFound');
  const tAction = await getTranslations('actions');
  const logoSrc = org?.logoUrl || '/static/images/chesster-logo-v3.png';
  const brandName = org?.name || 'Chesster';
  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50">
      <div className="text-center px-4 max-w-lg">
        <div className="mb-8 flex justify-center">
          <div className="relative">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={logoSrc}
              alt={brandName}
              className="w-32 h-32 md:w-40 md:h-40 drop-shadow-lg"
            />
            <div className="absolute -bottom-2 -right-2 bg-purple-600 text-white text-sm font-bold px-3 py-1 rounded-full shadow-lg">
              404
            </div>
          </div>
        </div>

        {/* Message */}
        <h1 className="text-4xl md:text-5xl font-bold text-gray-800 mb-4">
          {t('title')}
        </h1>
        <p className="text-gray-500 text-lg mb-10">
          {t('body')}
        </p>

        {/* Navigation links */}
        <div className="flex flex-col sm:flex-row gap-4 justify-center">
          <Link
            href="/dashboard"
            className="inline-flex items-center justify-center px-8 py-3 bg-purple-600 hover:bg-purple-700 text-white font-semibold rounded-full shadow-lg hover:shadow-xl transition-all duration-200 transform hover:scale-105 active:scale-95"
          >
            {tAction('home')}
          </Link>
          <Link
            href="/puzzle"
            className="inline-flex items-center justify-center px-8 py-3 bg-white border-2 border-purple-200 hover:border-purple-400 text-purple-600 font-semibold rounded-2xl shadow-sm hover:shadow-md transition-all duration-200 transform hover:scale-105 active:scale-95"
          >
            <Puzzle className="h-5 w-5 mr-2" aria-hidden />
            {t('puzzles')}
          </Link>
          <Link
            href="/"
            className="inline-flex items-center justify-center px-8 py-3 text-gray-600 hover:text-purple-600 font-medium rounded-2xl transition-colors duration-200"
          >
            {t('home')}
          </Link>
        </div>
      </div>
    </div>
  );
}
