'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import Leaderboard from '@/components/ratings/Leaderboard';
import { leaderboardQuery } from '@/lib/cache/queries';
import { useQueryDef } from '@/lib/cache/useCachedQuery';

interface LeaderboardEntry {
  user_id: string;
  rating: number;
  league: string;
  games_played: number;
  is_provisional: boolean;
  peak_rating?: number;
  player_name?: string;
}

export default function LeaderboardPage() {
  const t = useTranslations('leaderboard');
  const [league, setLeague] = useState('');
  const [includeProvisional, setIncludeProvisional] = useState(false);
  const { data, isLoading: loading } = useQueryDef(
    leaderboardQuery<LeaderboardEntry>(league, includeProvisional),
    { public: true },
  );
  const entries = data ?? [];

  return (
    <div className="max-w-4xl mx-auto px-4 pt-2 pb-8">
      <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100 mb-6">{t('title')}</h1>

      {/* Filters */}
      <div className="flex items-center gap-4 mb-6">
        <select
          value={league}
          onChange={e => setLeague(e.target.value)}
          className="px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-sm"
        >
          <option value="">{t('allLeagues')}</option>
          <option value="C">{t('filterC')}</option>
          <option value="B">{t('filterB')}</option>
          <option value="A">{t('filterA')}</option>
          <option value="Master">{t('filterMaster')}</option>
        </select>

        <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
          <input
            type="checkbox"
            checked={includeProvisional}
            onChange={e => setIncludeProvisional(e.target.checked)}
            className="rounded border-gray-300 dark:border-gray-600"
          />
          {t('includeProvisional')}
        </label>
      </div>

      <Leaderboard entries={entries} loading={loading} />
    </div>
  );
}
