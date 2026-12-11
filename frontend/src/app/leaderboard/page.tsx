'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import Leaderboard from '@/components/ratings/Leaderboard';
import SegmentedControl from '@/components/ui/SegmentedControl';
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
    <div className="max-w-[1080px] mx-auto px-4 pt-2 pb-8">
      <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100 mb-6">{t('title')}</h1>

      {/* Filters — league segments (full name with rating range as the accessible label) + provisional switch */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-6 mb-6">
        <SegmentedControl
          options={[
            { value: '', label: t('allLeagues') },
            { value: 'C', label: 'C', ariaLabel: t('filterC') },
            { value: 'B', label: 'B', ariaLabel: t('filterB') },
            { value: 'A', label: 'A', ariaLabel: t('filterA') },
            { value: 'Master', label: t('leagueMaster'), ariaLabel: t('filterMaster') },
          ]}
          value={league}
          onChange={setLeague}
          ariaLabel={t('league')}
          className="sm:w-auto sm:min-w-[360px]"
          data-testid="leaderboard-league"
        />

        <button
          type="button"
          role="switch"
          aria-checked={includeProvisional}
          onClick={() => setIncludeProvisional(v => !v)}
          className="flex min-h-[44px] items-center gap-3 text-left text-sm text-gray-700 dark:text-gray-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 rounded-control"
        >
          <span
            aria-hidden
            className={`relative h-6 w-10 shrink-0 rounded-full transition-colors ${includeProvisional ? 'bg-purple-600' : 'bg-gray-300 dark:bg-gray-600'}`}
          >
            <span
              className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${includeProvisional ? 'translate-x-4' : ''}`}
            />
          </span>
          {t('includeProvisional')}
        </button>
      </div>

      <Leaderboard entries={entries} loading={loading} />
    </div>
  );
}
