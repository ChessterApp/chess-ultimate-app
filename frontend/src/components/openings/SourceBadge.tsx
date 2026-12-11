/**
 * SourceBadge — Small badge showing game source (TWIC/Lichess/Chess.com)
 */

'use client';

import React from 'react';
import { useTranslations } from 'next-intl';
import { Chip } from '@mui/material';

export type GameSource = 'twic' | 'lichess' | 'chesscom' | 'pgn' | 'user' | 'internal';

interface SourceBadgeProps {
  source: GameSource | string;
}

// Brand names stay as-is; other values are debut.explorer message keys.
const SOURCE_LABELS: Record<string, { brand: string } | { key: 'masterGames' | 'source.myGame' | 'source.internal' | 'source.saved' }> = {
  twic: { key: 'masterGames' },
  lichess: { brand: 'Lichess' },
  chesscom: { brand: 'Chess.com' },
  pgn: { brand: 'PGN' },
  user: { key: 'source.myGame' },
  internal: { key: 'source.internal' },
  pgn_import: { key: 'source.myGame' },
  board_entry: { key: 'source.myGame' },
  scoresheet: { key: 'source.myGame' },
  manual: { key: 'source.myGame' },
  database: { key: 'source.saved' },
};

const SOURCE_COLORS: Record<string, { bg: string; color: string }> = {
  twic: { bg: '#1f2937', color: '#fff' },
  lichess: { bg: '#1b7f79', color: '#fff' },
  chesscom: { bg: '#81b64c', color: '#fff' },
  pgn: { bg: '#6b7280', color: '#fff' },
  user: { bg: 'var(--brand-hex-600)', color: '#fff' },
  internal: { bg: '#6b7280', color: '#fff' },
  pgn_import: { bg: 'var(--brand-hex-600)', color: '#fff' },
  board_entry: { bg: 'var(--brand-hex-600)', color: '#fff' },
  scoresheet: { bg: 'var(--brand-hex-600)', color: '#fff' },
  manual: { bg: 'var(--brand-hex-600)', color: '#fff' },
  database: { bg: 'var(--brand-alt-600)', color: '#fff' },
};

export default function SourceBadge({ source }: SourceBadgeProps) {
  const normalizedSource = source.toLowerCase();
  const t = useTranslations('debut.explorer');
  const entry = SOURCE_LABELS[normalizedSource];
  const label = !entry ? source : 'brand' in entry ? entry.brand : t(entry.key);
  const colors = SOURCE_COLORS[normalizedSource] || { bg: '#6b7280', color: '#fff' };

  return (
    <Chip
      label={label}
      size="small"
      sx={{
        height: 18,
        fontSize: 10,
        fontWeight: 600,
        bgcolor: colors.bg,
        color: colors.color,
        textTransform: 'uppercase',
        letterSpacing: '0.5px',
      }}
    />
  );
}
