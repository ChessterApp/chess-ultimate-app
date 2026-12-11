'use client';

import { useTranslations } from 'next-intl';

interface LeagueBadgeProps {
  league: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const LEAGUE_CONFIG: Record<string, { labelKey: string; color: string; bg: string; icon: string }> = {
  C: {
    labelKey: 'leagueC',
    color: 'text-gray-700 dark:text-gray-300',
    bg: 'bg-gray-100 dark:bg-gray-700',
    icon: '\u2659',
  },
  B: {
    labelKey: 'leagueB',
    color: 'text-identity-purple-700 dark:text-identity-purple-300',
    bg: 'bg-identity-purple-50 dark:bg-identity-purple-900/20',
    icon: '\u2658',
  },
  A: {
    labelKey: 'leagueA',
    color: 'text-identity-purple-800 dark:text-identity-purple-200',
    bg: 'bg-identity-purple-200 dark:bg-identity-purple-800/50',
    icon: '\u2657',
  },
  Master: {
    labelKey: 'leagueMaster',
    color: 'text-white',
    bg: 'bg-identity-purple-600',
    icon: '\u2655',
  },
};

const SIZES = {
  sm: 'px-2 py-0.5 text-xs',
  md: 'px-3 py-1 text-sm',
  lg: 'px-4 py-1.5 text-base',
};

export default function LeagueBadge({ league, size = 'sm', className = '' }: LeagueBadgeProps) {
  const t = useTranslations('leaderboard');
  const config = LEAGUE_CONFIG[league] || LEAGUE_CONFIG.C;
  const sizeClass = SIZES[size];

  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full font-medium ${config.bg} ${config.color} ${sizeClass} ${className}`}>
      <span>{config.icon}</span>
      <span>{t(config.labelKey)}</span>
    </span>
  );
}
