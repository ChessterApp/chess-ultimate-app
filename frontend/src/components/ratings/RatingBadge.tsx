'use client';

import { getLeague } from '@/lib/league';

interface RatingBadgeProps {
  rating: number;
  league?: string;
  provisional?: boolean;
  className?: string;
}

const LEAGUE_COLORS: Record<string, { bg: string; text: string }> = {
  C: { bg: 'bg-gray-100 dark:bg-gray-700', text: 'text-gray-700 dark:text-gray-300' },
  B: { bg: 'bg-identity-purple-50 dark:bg-identity-purple-900/20', text: 'text-identity-purple-700 dark:text-identity-purple-300' },
  A: { bg: 'bg-identity-purple-200 dark:bg-identity-purple-800/50', text: 'text-identity-purple-800 dark:text-identity-purple-200' },
  Master: { bg: 'bg-identity-purple-600', text: 'text-white' },
};

const LEAGUE_ICONS: Record<string, string> = {
  C: '\u2659',    // White pawn
  B: '\u2658',    // White knight
  A: '\u2657',    // White bishop
  Master: '\u2655', // White queen
};

export default function RatingBadge({ rating, league, provisional, className = '' }: RatingBadgeProps) {
  const resolvedLeague = league || getLeague(rating);
  const colors = LEAGUE_COLORS[resolvedLeague] || LEAGUE_COLORS.C;
  const icon = LEAGUE_ICONS[resolvedLeague] || '';

  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium ${colors.bg} ${colors.text} ${className}`}>
      <span>{icon}</span>
      <span>{rating}{provisional ? '?' : ''}</span>
    </span>
  );
}
