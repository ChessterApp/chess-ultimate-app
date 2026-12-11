/**
 * ChessComExplorerTab — Chess.com player search with progressive loading
 */

'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useTranslations } from 'next-intl';
import {
  Box,
  Typography,
  LinearProgress,
  Button,
  TextField,
  Chip,
  IconButton,
  Select,
  MenuItem,
  FormControl,
  InputLabel,
  Collapse,
  useMediaQuery,
  useTheme,
  Slider,
} from '@mui/material';
import { useChessComExplorer, STARTING_FEN, fenKey } from '@/hooks/useChessComExplorer';
import type { GameSearchResult } from '@/hooks/useMasterGames';
import GameTable from './GameTable';
import EmptyState from './EmptyState';
import { ChevronLeft, ChevronRight, RefreshCw, Search, ListFilter, LocateFixed } from 'lucide-react';

interface ChessComExplorerTabProps {
  fen: string;
  onOpenGame?: (game: GameSearchResult) => void;
}

const GAMES_PER_PAGE = 10;

export default function ChessComExplorerTab({
  fen,
  onOpenGame,
}: ChessComExplorerTabProps) {
  const t = useTranslations('debut');
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('sm'));
  const [username, setUsername] = useState('');
  const [searchUsername, setSearchUsername] = useState('');
  const [gamesPage, setGamesPage] = useState(0);
  const [filtersOpen, setFiltersOpen] = useState(!isMobile); // Collapsed by default on mobile

  // Filters
  const [timeControl, setTimeControl] = useState<string>('all');
  const [minRating, setMinRating] = useState<number>(0);
  const [archiveMonths, setArchiveMonths] = useState<number>(6); // Default 6 months
  const [playerColor, setPlayerColor] = useState<string>(''); // white/black/both
  const [resultFilter, setResultFilter] = useState<string>(''); // win/draw/loss/all

  const { games, loading, error, retry, progress, reachedFensMap } = useChessComExplorer({
    username: searchUsername,
    enabled: !!searchUsername,
    maxMonths: archiveMonths >= 999 ? undefined : archiveMonths,
    fen,
  });

  const positionFilterActive = fen !== STARTING_FEN;
  const targetFenKey = useMemo(() => fenKey(fen), [fen]);

  // Reset page when username or filters change (including position)
  useEffect(() => {
    setGamesPage(0);
  }, [searchUsername, timeControl, minRating, playerColor, resultFilter, targetFenKey]);

  // Client-side filtering
  const filteredGames = useMemo(() => {
    let filtered = games;

    // Filter by time control
    if (timeControl !== 'all') {
      filtered = filtered.filter((g) => {
        const event = g.event?.toLowerCase() || '';
        return event === timeControl;
      });
    }

    // Filter by min rating
    if (minRating > 0) {
      filtered = filtered.filter((g) => {
        const maxRating = Math.max(g.white_elo || 0, g.black_elo || 0);
        return maxRating >= minRating;
      });
    }

    // Filter by player color
    if (playerColor && searchUsername) {
      const uLower = searchUsername.toLowerCase();
      filtered = filtered.filter((g) => {
        if (playerColor === 'white') return g.white?.toLowerCase() === uLower;
        if (playerColor === 'black') return g.black?.toLowerCase() === uLower;
        return true;
      });
    }

    // Filter by result
    if (resultFilter && searchUsername) {
      const uLower = searchUsername.toLowerCase();
      filtered = filtered.filter((g) => {
        const isWhite = g.white?.toLowerCase() === uLower;
        if (resultFilter === 'win') return (isWhite && g.result === '1-0') || (!isWhite && g.result === '0-1');
        if (resultFilter === 'loss') return (isWhite && g.result === '0-1') || (!isWhite && g.result === '1-0');
        if (resultFilter === 'draw') return g.result === '½-½' || g.result === '1/2-1/2';
        return true;
      });
    }

    return filtered;
  }, [games, timeControl, minRating, playerColor, resultFilter, searchUsername]);

  // Apply position filter AFTER the existing filters (skip when at starting position)
  const filteredByPosition = useMemo(() => {
    if (!positionFilterActive) return filteredGames;
    return filteredGames.filter((g) => reachedFensMap.get(String(g.id))?.has(targetFenKey));
  }, [filteredGames, reachedFensMap, targetFenKey, positionFilterActive]);

  const filteredByPositionCount = filteredByPosition.length;
  const totalCount = filteredGames.length;

  const visibleGames = filteredByPosition.slice(gamesPage * GAMES_PER_PAGE, (gamesPage + 1) * GAMES_PER_PAGE);
  const totalPages = Math.ceil(filteredByPosition.length / GAMES_PER_PAGE);

  const handleSearch = () => {
    if (username.trim()) {
      setSearchUsername(username.trim());
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      handleSearch();
    }
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, py: 1 }}>
      {/* Username search */}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <TextField
          size="small"
          placeholder={t('explorer.chesscom.usernamePlaceholder')}
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          onKeyDown={handleKeyDown}
          sx={{
            flex: 1,
            '& .MuiInputBase-root': {
              fontSize: 12,
              height: 32,
              bgcolor: 'rgba(255,255,255,0.03)',
              color: 'text.primary',
              borderRadius: 1,
            },
            '& .MuiOutlinedInput-notchedOutline': {
              borderColor: 'rgba(255,255,255,0.1)',
            },
            '& .MuiInputBase-input::placeholder': {
              color: 'text.secondary',
              opacity: 0.7,
            },
          }}
        />
        <Button
          size="small"
          variant="contained"
          startIcon={<Search size={14} />}
          onClick={handleSearch}
          disabled={loading}
          sx={{
            height: 32,
            fontSize: 11,
            fontWeight: 600,
            textTransform: 'none',
            bgcolor: 'var(--accent-primary)',
            color: '#fff',
            '&:hover': { bgcolor: 'var(--accent-primary-strong)' },
            '&:disabled': { bgcolor: 'color-mix(in srgb, var(--ce-accent, rgb(20,184,166)) 30%, transparent)' },
            px: 1.5,
          }}
        >
          {t('explorer.chesscom.search')}
        </Button>
      </Box>

      {/* Period selector - always visible */}
      <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
        <FormControl size="small" sx={{ minWidth: 120 }}>
          <Select
            value={archiveMonths}
            onChange={(e) => setArchiveMonths(e.target.value as number)}
            sx={{
              fontSize: 11,
              height: 32,
              bgcolor: 'rgba(255,255,255,0.03)',
              color: 'text.primary',
              '& .MuiOutlinedInput-notchedOutline': { borderColor: 'rgba(255,255,255,0.1)' },
            }}
          >
            <MenuItem value={1} sx={{ fontSize: 11 }}>{t('onlineSearchFilters.period1Month', { defaultMessage: '1 month' })}</MenuItem>
            <MenuItem value={3} sx={{ fontSize: 11 }}>{t('onlineSearchFilters.period3Months', { defaultMessage: '3 months' })}</MenuItem>
            <MenuItem value={6} sx={{ fontSize: 11 }}>{t('onlineSearchFilters.period6Months', { defaultMessage: '6 months' })}</MenuItem>
            <MenuItem value={12} sx={{ fontSize: 11 }}>{t('onlineSearchFilters.period12Months', { defaultMessage: '12 months' })}</MenuItem>
            <MenuItem value={24} sx={{ fontSize: 11 }}>{t('onlineSearchFilters.period24Months', { defaultMessage: '24 months' })}</MenuItem>
            <MenuItem value={36} sx={{ fontSize: 11 }}>{t('onlineSearchFilters.period36Months', { defaultMessage: '36 months' })}</MenuItem>
            <MenuItem value={999} sx={{ fontSize: 11 }}>{t('onlineSearchFilters.periodAll', { defaultMessage: 'All' })}</MenuItem>
          </Select>
        </FormControl>
        <FormControl size="small" sx={{ minWidth: 100 }}>
          <Select
            value={playerColor}
            onChange={(e) => setPlayerColor(e.target.value)}
            displayEmpty
            sx={{
              fontSize: 11,
              height: 32,
              bgcolor: 'rgba(255,255,255,0.03)',
              color: 'text.primary',
              '& .MuiOutlinedInput-notchedOutline': { borderColor: 'rgba(255,255,255,0.1)' },
            }}
          >
            <MenuItem value="" sx={{ fontSize: 11 }}>{t('anyColor', { defaultMessage: 'Any color' })}</MenuItem>
            <MenuItem value="white" sx={{ fontSize: 11 }}>{t('white', { defaultMessage: 'White' })}</MenuItem>
            <MenuItem value="black" sx={{ fontSize: 11 }}>{t('black', { defaultMessage: 'Black' })}</MenuItem>
          </Select>
        </FormControl>
        <FormControl size="small" sx={{ minWidth: 100 }}>
          <Select
            value={resultFilter}
            onChange={(e) => setResultFilter(e.target.value)}
            displayEmpty
            sx={{
              fontSize: 11,
              height: 32,
              bgcolor: 'rgba(255,255,255,0.03)',
              color: 'text.primary',
              '& .MuiOutlinedInput-notchedOutline': { borderColor: 'rgba(255,255,255,0.1)' },
            }}
          >
            <MenuItem value="" sx={{ fontSize: 11 }}>{t('anyResult', { defaultMessage: 'Any result' })}</MenuItem>
            <MenuItem value="win" sx={{ fontSize: 11 }}>{t('onlineSearchFilters.resultWin', { defaultMessage: 'Win' })}</MenuItem>
            <MenuItem value="draw" sx={{ fontSize: 11 }}>{t('onlineSearchFilters.resultDraw', { defaultMessage: 'Draw' })}</MenuItem>
            <MenuItem value="loss" sx={{ fontSize: 11 }}>{t('onlineSearchFilters.resultLoss', { defaultMessage: 'Loss' })}</MenuItem>
          </Select>
        </FormControl>
      </Box>

      {/* Filters - collapsible on mobile */}
      {searchUsername && !error && (
        <Box>
          {/* Filter toggle button (mobile only) */}
          {isMobile && (
            <Button
              size="small"
              startIcon={<ListFilter size={14} />}
              onClick={() => setFiltersOpen(!filtersOpen)}
              sx={{
                fontSize: 11,
                textTransform: 'none',
                color: 'text.secondary',
                mb: filtersOpen ? 0.5 : 0,
              }}
            >
              {filteredByPosition.length > 0 ? t('explorer.chesscom.filtersCount', { count: filteredByPosition.length }) : t('explorer.chesscom.filters')}
            </Button>
          )}

          <Collapse in={filtersOpen} timeout="auto">
            <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: { xs: 'wrap', sm: 'nowrap' } }}>
              <FormControl size="small" sx={{ minWidth: { xs: '48%', sm: 100 } }}>
                <InputLabel sx={{ fontSize: 11, color: 'text.secondary' }}>{t('explorer.chesscom.timeControl')}</InputLabel>
                <Select
                  value={timeControl}
                  onChange={(e) => setTimeControl(e.target.value)}
                  label={t('explorer.chesscom.timeControl')}
                  sx={{
                    fontSize: 11,
                    height: 32,
                    bgcolor: 'rgba(255,255,255,0.03)',
                    color: 'text.primary',
                    '& .MuiOutlinedInput-notchedOutline': {
                      borderColor: 'rgba(255,255,255,0.1)',
                    },
                  }}
                >
                  <MenuItem value="all" sx={{ fontSize: 11 }}>{t('explorer.chesscom.timeControls.all')}</MenuItem>
                  <MenuItem value="bullet" sx={{ fontSize: 11 }}>{t('explorer.chesscom.timeControls.bullet')}</MenuItem>
                  <MenuItem value="blitz" sx={{ fontSize: 11 }}>{t('explorer.chesscom.timeControls.blitz')}</MenuItem>
                  <MenuItem value="rapid" sx={{ fontSize: 11 }}>{t('explorer.chesscom.timeControls.rapid')}</MenuItem>
                  <MenuItem value="classical" sx={{ fontSize: 11 }}>{t('explorer.chesscom.timeControls.classical')}</MenuItem>
                </Select>
              </FormControl>

              <Box sx={{ width: { xs: '100%', sm: 150 }, px: 1 }}>
                <Typography variant="caption" sx={{ color: 'text.secondary', fontSize: 11, fontWeight: 600, mb: 0.5, display: 'block' }}>
                  {t('explorer.chesscom.minRating', { rating: minRating })}
                </Typography>
                <Slider
                  value={minRating}
                  onChange={(_, newValue) => setMinRating(newValue as number)}
                  min={0}
                  max={3000}
                  step={100}
                  valueLabelDisplay="auto"
                  sx={{
                    color: 'primary.main',
                    '& .MuiSlider-thumb': {
                      width: 16,
                      height: 16,
                    },
                    '& .MuiSlider-valueLabel': {
                      fontSize: 11,
                      bgcolor: 'primary.main',
                    },
                  }}
                />
              </Box>

              {filteredByPosition.length > 0 && !isMobile && (
                <Chip
                  label={t('explorer.gamesCount', { count: filteredByPosition.length })}
                  size="small"
                  sx={{ height: 20, fontSize: 11, bgcolor: '#1f2937', color: '#fff', ml: 'auto' }}
                />
              )}
            </Box>
          </Collapse>
        </Box>
      )}

      {/* Loading state with progress */}
      {loading && (
        <Box>
          <LinearProgress
            sx={{
              height: 2,
              '& .MuiLinearProgress-bar': { bgcolor: 'var(--accent-primary)' },
              bgcolor: 'color-mix(in srgb, var(--ce-accent, rgb(20,184,166)) 10%, transparent)',
            }}
          />
          {progress && progress.total > 0 && (
            <Typography variant="caption" sx={{ color: 'text.secondary', fontSize: 10, mt: 0.5, display: 'block' }}>
              {t('explorer.chesscom.loadingArchives', { loaded: progress.loaded, total: progress.total })}
            </Typography>
          )}
        </Box>
      )}

      {/* Error state */}
      {error && !loading && (
        <Box sx={{ py: 1, px: 1.5, bgcolor: 'rgba(239, 68, 68, 0.1)', borderRadius: 1, border: '1px solid rgba(239, 68, 68, 0.3)' }}>
          <Typography variant="caption" sx={{ color: '#ef4444', fontSize: 11, display: 'block', mb: 0.5 }}>
            {error === 'Player not found' ? t('explorer.chesscom.playerNotFound') : t('explorer.chesscom.fetchFailed')}
          </Typography>
          <Button
            size="small"
            startIcon={<RefreshCw size={14} />}
            onClick={retry}
            sx={{ fontSize: 10, textTransform: 'none', color: '#ef4444', minHeight: 0, py: 0.3 }}
          >
            {t('explorer.chesscom.retry')}
          </Button>
        </Box>
      )}

      {/* Position filter indicator */}
      {searchUsername && !error && positionFilterActive && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
          <Chip
            icon={<LocateFixed size={12} style={{ color: 'var(--accent-primary)' }} />}
            label={t('explorer.chesscom.filteredByPosition')}
            size="small"
            sx={{
              height: 20,
              fontSize: 11,
              bgcolor: 'color-mix(in srgb, var(--ce-accent, rgb(20,184,166)) 15%, transparent)',
              color: 'var(--accent-primary)',
              border: '1px solid color-mix(in srgb, var(--ce-accent, rgb(20,184,166)) 30%, transparent)',
              '& .MuiChip-icon': { ml: 0.5, mr: -0.25 },
            }}
          />
          {!loading && totalCount > 0 && (
            <Typography variant="caption" sx={{ color: 'text.secondary', fontSize: 11 }}>
              {t('explorer.chesscom.reachedPosition', { reached: filteredByPositionCount, total: totalCount })}
            </Typography>
          )}
        </Box>
      )}

      {/* Games table */}
      {!loading && !error && filteredByPosition.length > 0 && (
        <Box>
          <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 600, textTransform: 'uppercase', fontSize: 11, mb: 0.5, display: 'block' }}>
            {t('explorer.chesscom.gamesHeading')}
          </Typography>

          <GameTable
            games={visibleGames}
            onOpenGame={onOpenGame}
          />

          {/* Pagination */}
          {totalPages > 1 && (
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 1, mt: 0.5 }}>
              <IconButton
                size="small"
                disabled={gamesPage === 0}
                onClick={() => setGamesPage((p) => p - 1)}
                sx={{ color: 'text.secondary', p: 0.3 }}
              >
                <ChevronLeft size={18} />
              </IconButton>
              <Typography variant="caption" sx={{ color: 'text.secondary', fontSize: 11 }}>
                {gamesPage + 1} / {totalPages}
              </Typography>
              <IconButton
                size="small"
                disabled={gamesPage + 1 >= totalPages}
                onClick={() => setGamesPage((p) => p + 1)}
                sx={{ color: 'text.secondary', p: 0.3 }}
              >
                <ChevronRight size={18} />
              </IconButton>
            </Box>
          )}
        </Box>
      )}

      {/* Empty state (no username entered) */}
      {!searchUsername && !loading && (
        <EmptyState
          type="no-search"
          message={t('explorer.chesscom.enterUsername')}
          hint={t('explorer.chesscom.enterUsernameHint')}
        />
      )}

      {/* Empty state (position filter yields 0 but underlying games exist) */}
      {!loading && !error && searchUsername && positionFilterActive && filteredByPosition.length === 0 && totalCount > 0 && (
        <EmptyState
          type="no-games"
          message={archiveMonths >= 999
            ? t('explorer.chesscom.noneReachedAll', { name: searchUsername })
            : t('explorer.chesscom.noneReachedMonths', { name: searchUsername, months: archiveMonths })}
          hint={t('explorer.chesscom.tryLonger')}
        />
      )}

      {/* Empty state (no games match non-position filters) */}
      {!loading && !error && searchUsername && !positionFilterActive && filteredGames.length === 0 && games.length > 0 && (
        <EmptyState type="no-results" />
      )}

      {/* Empty state (no games found for player) */}
      {!loading && !error && searchUsername && games.length === 0 && (
        <EmptyState
          type="no-games"
          message={t('explorer.chesscom.noGamesForPlayer')}
          hint={t('explorer.chesscom.tryDifferentUsername')}
        />
      )}
    </Box>
  );
}
