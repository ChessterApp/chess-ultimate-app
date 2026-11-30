/**
 * EmptyState — Contextual empty state component for explorer tabs
 */

'use client';

import React from 'react';
import { useTranslations } from 'next-intl';
import { Box, Typography } from '@mui/material';
import { Search, Info, SportsEsports } from '@mui/icons-material';

export type EmptyStateType = 'no-games' | 'no-search' | 'no-results' | 'position-search-unavailable';

interface EmptyStateProps {
  type: EmptyStateType;
  message?: string;
  hint?: string;
}

const EMPTY_STATE_CONFIG: Record<EmptyStateType, { icon: React.ReactNode; defaultMessage: string; defaultHint: string }> = {
  'no-games': {
    icon: <SportsEsports sx={{ fontSize: 40, color: 'text.secondary', opacity: 0.4 }} />,
    defaultMessage: 'empty.noGames',
    defaultHint: 'empty.noGamesHint',
  },
  'no-search': {
    icon: <Search sx={{ fontSize: 40, color: 'text.secondary', opacity: 0.4 }} />,
    defaultMessage: 'empty.noSearch',
    defaultHint: 'empty.noSearchHint',
  },
  'no-results': {
    icon: <Search sx={{ fontSize: 40, color: 'text.secondary', opacity: 0.4 }} />,
    defaultMessage: 'empty.noResults',
    defaultHint: 'empty.noResultsHint',
  },
  'position-search-unavailable': {
    icon: <Info sx={{ fontSize: 40, color: 'text.secondary', opacity: 0.4 }} />,
    defaultMessage: 'empty.unavailable',
    defaultHint: 'empty.unavailableHint',
  },
};

export default function EmptyState({ type, message, hint }: EmptyStateProps) {
  const t = useTranslations('debut.explorer');
  const config = EMPTY_STATE_CONFIG[type];

  return (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        py: 4,
        px: 2,
        textAlign: 'center',
      }}
    >
      {config.icon}
      <Typography
        variant="body2"
        sx={{
          color: 'text.secondary',
          fontSize: 13,
          fontWeight: 500,
          mt: 1.5,
          mb: 0.5,
        }}
      >
        {message || t(config.defaultMessage)}
      </Typography>
      <Typography
        variant="caption"
        sx={{
          color: 'text.secondary',
          fontSize: 11,
          opacity: 0.7,
          maxWidth: 300,
        }}
      >
        {hint || t(config.defaultHint)}
      </Typography>
    </Box>
  );
}
