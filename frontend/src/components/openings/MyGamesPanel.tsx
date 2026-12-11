/**
 * MyGamesPanel — Displays user's saved games with search, filters, and pagination
 */

'use client';

import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
  Box,
  Typography,
  TextField,
  Chip,
  IconButton,
  CircularProgress,
  InputAdornment,
  Pagination,
  Button,
  Table,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import { useTranslations } from 'next-intl';
import { useAuth } from '@clerk/nextjs';
import { apiFetch } from '@/lib/api';
import { useUserGames, type UserGame, type ListGamesFilters, type GamesKind } from '@/hooks/useUserGames';
import { useDatabases, type UserDatabase } from '@/hooks/useDatabases';
import AddGameModal from './AddGameModal';
import EditGameModal from './EditGameModal';
import ShareMyGameButton from './ShareMyGameButton';
import ShareMyGamesButton from './ShareMyGamesButton';
import AnalysisSection, { SectionHeader } from './AnalysisSection';
import { SearchIcon, Star, Trash2, FolderOpen, Plus, Pencil, CopyIcon, Grid3x3 } from 'lucide-react';

type ResultFilter = '' | '1-0' | '0-1' | '1/2-1/2';

const SHARED_PER_PAGE = 20;
const ACCENT = 'var(--brand-alt-600)';

interface SharedCollectionResponse {
  games: UserGame[];
  total: number;
  page: number;
  per_page: number;
  owner_name?: string | null;
}

interface SharedList {
  games: UserGame[];
  total: number;
  page: number;
}

const EMPTY_SHARED: SharedList = { games: [], total: 0, page: 1 };

const isVariation = (g: UserGame) => g.event === 'Variation';

interface SharedDatabaseResponse {
  database: { id: string; name: string | null; game_count: number };
  owner_name?: string | null;
  games: UserGame[];
}

interface MyGamesPanelProps {
  onOpenGame?: (game: UserGame) => void;
  boardPgn?: string;
  boardHasMoves?: boolean;
  onBoardReset?: () => void;
  /**
   * When set, the panel renders a READ-ONLY view of another user's shared
   * collection (opaque token from `/g/c/<token>`). All mutation UI is hidden
   * and games are fetched from the authed collection-share endpoints.
   */
  sharedToken?: string;
  /**
   * When set, the list is scoped to this database (collection) and new games
   * are filed under it. Omit for the default "all games" view.
   */
  databaseId?: string;
  /**
   * When set, renders a READ-ONLY view of another user's shared *database*
   * (per-database token from `/database?sdb=<token>`), with a "Copy to my
   * workspace" CTA. Distinct from `sharedToken`, which is the whole-collection
   * (gc) share.
   */
  sharedDatabaseToken?: string;
  /** Called with the new owned database after a successful copy-to-workspace. */
  onCopyShared?: (db: UserDatabase) => void;
  /** Opens a fresh, empty board tab for recording a variation (owner mode only). */
  onAddVariation?: () => void;
  /** Bump to refetch the lists (e.g. after a variation is saved elsewhere). */
  refreshKey?: number;
}

export default function MyGamesPanel({ onOpenGame, boardPgn, boardHasMoves, onBoardReset, sharedToken, databaseId, sharedDatabaseToken, onCopyShared, onAddVariation, refreshKey = 0 }: MyGamesPanelProps) {
  const t = useTranslations('debut');
  const isSharedDb = !!sharedDatabaseToken;
  const isShared = !!sharedToken || isSharedDb;
  const { getToken } = useAuth();
  const { copyShared } = useDatabases();
  const {
    games,
    total,
    page,
    perPage,
    loading,
    error,
    fetchGames,
    createGame,
    updateGame,
    deleteGame,
    toggleFavorite,
  } = useUserGames(databaseId, 'games');
  const analysis = useUserGames(databaseId, 'analysis');
  const fetchAnalysis = analysis.fetchGames;
  const isNarrow = useMediaQuery(useTheme().breakpoints.down('sm'));

  const [searchQuery, setSearchQuery] = useState('');
  const [resultFilter, setResultFilter] = useState<ResultFilter>('');
  const [favoriteFilter, setFavoriteFilter] = useState(false);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editingGame, setEditingGame] = useState<UserGame | null>(null);
  const [gamesOpen, setGamesOpen] = useState(true);
  const debounceRef = useRef<ReturnType<typeof setTimeout>>(undefined);

  // ─── Shared read-only collection state (only used when `sharedToken` set) ───
  const [sharedList, setSharedList] = useState<SharedList>(EMPTY_SHARED);
  const [sharedAnalysis, setSharedAnalysis] = useState<SharedList>(EMPTY_SHARED);
  const [sharedOwner, setSharedOwner] = useState('');
  const [sharedLoading, setSharedLoading] = useState(false);
  const [sharedError, setSharedError] = useState<string | null>(null);
  const [sharedUnavailable, setSharedUnavailable] = useState(false);
  const [copying, setCopying] = useState(false);

  const buildFilters = useCallback((): ListGamesFilters => {
    const filters: ListGamesFilters = { kind: 'games' };
    if (searchQuery.trim()) filters.q = searchQuery.trim();
    if (resultFilter) filters.result = resultFilter;
    if (favoriteFilter) filters.favorite = true;
    if (databaseId) filters.database_id = databaseId;
    return filters;
  }, [searchQuery, resultFilter, favoriteFilter, databaseId]);

  // Analysis honours the search box only — result/favorite filters are Games-only.
  const buildAnalysisFilters = useCallback((): ListGamesFilters => {
    const filters: ListGamesFilters = { kind: 'analysis' };
    if (searchQuery.trim()) filters.q = searchQuery.trim();
    if (databaseId) filters.database_id = databaseId;
    return filters;
  }, [searchQuery, databaseId]);

  // One page of one kind from the shared collection's authed endpoint.
  const fetchSharedPage = useCallback(async (kind: GamesKind, pageNum: number) => {
    const clerkToken = await getToken();
    if (!clerkToken) throw Object.assign(new Error('Not authenticated'), { status: 401 });
    const apiBase = process.env.NEXT_PUBLIC_API_URL || '';
    const params = new URLSearchParams({ page: String(pageNum), per_page: String(SHARED_PER_PAGE), kind });
    return apiFetch<SharedCollectionResponse>(
      `${apiBase}/api/games/collection/shared/${encodeURIComponent(sharedToken!)}?${params}`,
      { headers: { Authorization: `Bearer ${clerkToken}` } },
    );
  }, [sharedToken, getToken]);

  // Fetch the shared collection's games (and, on first load, its analysis).
  const fetchSharedCollection = useCallback(async (pageNum: number, withAnalysis = false) => {
    if (!sharedToken) return;
    setSharedLoading(true);
    setSharedError(null);
    setSharedUnavailable(false);
    try {
      const [data, analysisData] = await Promise.all([
        fetchSharedPage('games', pageNum),
        withAnalysis ? fetchSharedPage('analysis', 1) : null,
      ]);
      setSharedList({ games: data.games, total: data.total, page: data.page });
      if (analysisData) {
        setSharedAnalysis({ games: analysisData.games, total: analysisData.total, page: analysisData.page });
      }
      setSharedOwner(data.owner_name ?? '');
    } catch (e: unknown) {
      const status = (e as { status?: number })?.status;
      if (status === 404) {
        // Unknown/revoked token.
        setSharedUnavailable(true);
      } else {
        setSharedError(e instanceof Error ? e.message : 'Failed to load collection');
      }
    } finally {
      setSharedLoading(false);
    }
  }, [sharedToken, fetchSharedPage]);

  const fetchSharedAnalysis = useCallback(async (pageNum: number) => {
    try {
      const data = await fetchSharedPage('analysis', pageNum);
      setSharedAnalysis({ games: data.games, total: data.total, page: data.page });
    } catch (e: unknown) {
      setSharedError(e instanceof Error ? e.message : 'Failed to load collection');
    }
  }, [fetchSharedPage]);

  // Fetch a shared *database* (per-db token) — read-only, all games in one shot.
  const fetchSharedDatabase = useCallback(async () => {
    if (!sharedDatabaseToken) return;
    setSharedLoading(true);
    setSharedError(null);
    setSharedUnavailable(false);
    try {
      const clerkToken = await getToken();
      if (!clerkToken) throw Object.assign(new Error('Not authenticated'), { status: 401 });
      const apiBase = process.env.NEXT_PUBLIC_API_URL || '';
      const data = await apiFetch<SharedDatabaseResponse>(
        `${apiBase}/api/databases/shared/${encodeURIComponent(sharedDatabaseToken)}`,
        { headers: { Authorization: `Bearer ${clerkToken}` } },
      );
      // Every game arrives in one response, so split variations off client-side.
      const variations = data.games.filter(isVariation);
      const regular = data.games.filter(g => !isVariation(g));
      setSharedList({ games: regular, total: regular.length, page: 1 });
      setSharedAnalysis({ games: variations, total: variations.length, page: 1 });
      setSharedOwner(data.owner_name ?? '');
    } catch (e: unknown) {
      const status = (e as { status?: number })?.status;
      if (status === 404) {
        setSharedUnavailable(true);
      } else {
        setSharedError(e instanceof Error ? e.message : 'Failed to load database');
      }
    } finally {
      setSharedLoading(false);
    }
  }, [sharedDatabaseToken, getToken]);

  // Copy a shared database into the caller's workspace, then hand the new owned
  // db back to the parent so it can switch to it.
  const handleCopyShared = useCallback(async () => {
    if (!sharedDatabaseToken) return;
    setCopying(true);
    const created = await copyShared(sharedDatabaseToken);
    setCopying(false);
    if (created) onCopyShared?.(created);
  }, [sharedDatabaseToken, copyShared, onCopyShared]);

  // Initial load (owner mode only — shared modes load via their own effects)
  useEffect(() => {
    if (isShared) return;
    fetchGames(1, perPage, buildFilters());
    fetchAnalysis(1, analysis.perPage, buildAnalysisFilters());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Debounced search (owner mode only)
  useEffect(() => {
    if (isShared) return;
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      fetchGames(1, perPage, buildFilters());
    }, 300);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [isShared, searchQuery, resultFilter, favoriteFilter, fetchGames, perPage, buildFilters]);

  // Debounced analysis search, plus a refetch whenever the parent bumps refreshKey
  // (a variation was created/saved/renamed on the board).
  const analysisPerPage = analysis.perPage;
  useEffect(() => {
    if (isShared) return;
    const id = setTimeout(() => {
      fetchAnalysis(1, analysisPerPage, buildAnalysisFilters());
    }, 300);
    return () => clearTimeout(id);
  }, [isShared, fetchAnalysis, analysisPerPage, buildAnalysisFilters, refreshKey]);

  // Shared collection load (gc whole-collection mode only)
  useEffect(() => {
    if (!sharedToken) return;
    fetchSharedCollection(1, true);
  }, [sharedToken, fetchSharedCollection]);

  // Shared database load (per-db sdb mode only)
  useEffect(() => {
    if (!sharedDatabaseToken) return;
    fetchSharedDatabase();
  }, [sharedDatabaseToken, fetchSharedDatabase]);

  const handlePageChange = (_: React.ChangeEvent<unknown>, newPage: number) => {
    if (isShared) {
      fetchSharedCollection(newPage);
      return;
    }
    fetchGames(newPage, perPage, buildFilters());
  };

  const handleAnalysisPageChange = (newPage: number) => {
    if (isSharedDb) return;
    if (isShared) {
      fetchSharedAnalysis(newPage);
      return;
    }
    fetchAnalysis(newPage, analysis.perPage, buildAnalysisFilters());
  };

  // Row click: in shared mode, fetch the single game through the collection-share
  // endpoint (notes stripped) before opening; otherwise open the owned game.
  const handleRowClick = useCallback(async (game: UserGame) => {
    // Owner mode, and sdb mode (rows already carry the full sanitized PGN) open
    // directly; only the gc collection mode re-fetches to strip notes per game.
    if (!isShared || isSharedDb) {
      onOpenGame?.(game);
      return;
    }
    try {
      const clerkToken = await getToken();
      if (!clerkToken) return;
      const apiBase = process.env.NEXT_PUBLIC_API_URL || '';
      const full = await apiFetch<UserGame>(
        `${apiBase}/api/games/collection/shared/${encodeURIComponent(sharedToken!)}/games/${encodeURIComponent(game.id)}`,
        { headers: { Authorization: `Bearer ${clerkToken}` } },
      );
      onOpenGame?.(full);
    } catch {
      // The list row already carries the full PGN — open it as a fallback.
      onOpenGame?.(game);
    }
  }, [isShared, isSharedDb, sharedToken, getToken, onOpenGame]);

  const handleDelete = async (e: React.MouseEvent, gameId: string, remove = deleteGame) => {
    e.stopPropagation();
    if (!confirm(t('myGames.confirmDelete'))) return;
    await remove(gameId);
  };

  const handleToggleFavorite = async (e: React.MouseEvent, gameId: string) => {
    e.stopPropagation();
    await toggleFavorite(gameId);
  };

  const handleEditGame = useCallback((e: React.MouseEvent, game: UserGame) => {
    e.stopPropagation();
    setEditingGame(game);
    setEditModalOpen(true);
  }, []);

  const handleSaveGame = useCallback(async (
    pgn: string,
    metadata?: Parameters<typeof createGame>[1]
  ) => {
    // File the new game under the active database when one is selected.
    const withDb = databaseId ? { ...metadata, database_id: databaseId } : metadata;
    const game = await createGame(pgn, withDb);
    return game !== null;
  }, [createGame, databaseId]);

  // Unified view model — sourced from the shared endpoint in shared mode, from
  // the owned-games hook otherwise.
  const displayGames = isShared ? sharedList.games : games;
  const displayTotal = isShared ? sharedList.total : total;
  const displayPage = isShared ? sharedList.page : page;
  // sdb mode returns every game in one response, so keep it on a single page.
  const displayPerPage = isSharedDb ? Math.max(sharedList.games.length, 1) : isShared ? SHARED_PER_PAGE : perPage;
  const displayLoading = isShared ? sharedLoading : loading;
  const displayError = isShared ? sharedError : error;
  const totalPages = Math.ceil(displayTotal / displayPerPage);

  const analysisView = isShared
    ? {
      ...sharedAnalysis,
      perPage: isSharedDb ? Math.max(sharedAnalysis.games.length, 1) : SHARED_PER_PAGE,
      loading: sharedLoading,
    }
    : { games: analysis.games, total: analysis.total, page: analysis.page, perPage: analysis.perPage, loading: analysis.loading };
  // Variations edited from the Analysis list must go through its own hook so
  // that list (not the Games one) reflects the change.
  const editingFromAnalysis = !!editingGame && isVariation(editingGame);

  const resultFilters: { value: ResultFilter; label: string }[] = [
    { value: '', label: t('myGames.filterAll') },
    { value: '1-0', label: '1-0' },
    { value: '0-1', label: '0-1' },
    { value: '1/2-1/2', label: '½-½' },
  ];

  // Revoked / unknown token — the whole collection is gone.
  if (isShared && sharedUnavailable) {
    return (
      <Box
        sx={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          py: 6,
          px: 2,
          textAlign: 'center',
        }}
      >
        <FolderOpen size={48} style={{ color: 'var(--text-secondary)', opacity: 0.3, marginBottom: 12 }} />
        <Typography variant="body2" sx={{ color: 'text.secondary', fontSize: 13, fontWeight: 500 }}>
          {t('myGames.sharedUnavailable')}
        </Typography>
      </Box>
    );
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, p: 1 }}>
      {/* Owner mode: add/edit modals. Hidden in shared mode. */}
      {!isShared && (
        <>
          <AddGameModal
            open={addModalOpen}
            onClose={() => setAddModalOpen(false)}
            onSave={handleSaveGame}
            boardPgn={boardPgn}
            boardHasMoves={boardHasMoves}
            onBoardReset={onBoardReset}
          />

          <EditGameModal
            open={editModalOpen}
            onClose={() => { setEditModalOpen(false); setEditingGame(null); }}
            game={editingGame}
            onSave={editingFromAnalysis ? analysis.updateGame : updateGame}
          />
        </>
      )}

      {/* Shared mode: owner header */}
      {isShared && sharedOwner && (
        <Typography variant="subtitle2" sx={{ fontSize: 14, fontWeight: 700, color: 'text.primary' }}>
          {t('myGames.sharedHeader', { name: sharedOwner })}
        </Typography>
      )}

      {/* Shared database (sdb) mode: read-only, with a copy-to-workspace CTA */}
      {isSharedDb && !sharedUnavailable && (
        <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>
          <Button
            variant="contained"
            size="small"
            startIcon={<CopyIcon size={16} />}
            onClick={handleCopyShared}
            disabled={copying}
            sx={{
              fontSize: 12,
              textTransform: 'none',
              py: 0.75,
              background: 'var(--accent-primary)',
              '&:hover': { background: 'var(--accent-primary-strong)' },
            }}
          >
            {copying ? t('myGames.copyingShared') : t('myGames.copyShared')}
          </Button>
        </Box>
      )}

      {/* Search (filters both sections) + Share database — owner mode only (the
          shared endpoint is unfiltered). Sharing needs a single database, so the
          "All games" view has no share button. */}
      {!isShared && (
        <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
          <TextField
            size="small"
            placeholder={t('myGames.searchPlaceholder')}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            slotProps={{
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchIcon size={18} style={{ color: 'var(--text-secondary)' }} />
                  </InputAdornment>
                ),
              },
            }}
            sx={{
              flex: 1,
              '& .MuiOutlinedInput-root': {
                fontSize: 13,
                bgcolor: 'rgba(255,255,255,0.03)',
              },
            }}
          />
          {databaseId && <ShareMyGamesButton key={databaseId} databaseId={databaseId} />}
        </Box>
      )}

      {/* Analysis — saved variations. Hidden in shared views that have none. */}
      {(!isShared || analysisView.total > 0) && (
        <>
          <AnalysisSection
            games={analysisView.games}
            total={analysisView.total}
            page={analysisView.page}
            perPage={analysisView.perPage}
            loading={analysisView.loading}
            // Keep the Games table above the fold on phones.
            defaultOpen={!(isNarrow && displayTotal > 0)}
            onPageChange={handleAnalysisPageChange}
            onOpenGame={handleRowClick}
            onAddVariation={isShared ? undefined : onAddVariation}
            onEdit={isShared ? undefined : handleEditGame}
            onDelete={isShared ? undefined : (e, game) => handleDelete(e, game.id, analysis.deleteGame)}
          />
          <Box sx={{ height: '1px', bgcolor: 'rgba(255,255,255,0.08)' }} />
        </>
      )}

      <SectionHeader
        icon={<Grid3x3 size={18} style={{ color: 'var(--text-secondary)' }} />}
        label={t('myGames.games')}
        count={displayTotal}
        open={gamesOpen}
        onToggle={() => setGamesOpen(!gamesOpen)}
        actions={!isShared && (
          <Button
            variant="outlined"
            size="small"
            startIcon={<Plus />}
            onClick={() => setAddModalOpen(true)}
            sx={{
              fontSize: 12,
              textTransform: 'none',
              py: 0.25,
              color: ACCENT,
              borderColor: ACCENT,
              whiteSpace: 'nowrap',
              '&:hover': { borderColor: 'var(--brand-alt-700)', bgcolor: 'color-mix(in srgb, var(--brand-alt-600) 6%, transparent)' },
            }}
          >
            {t('myGames.addGame')}
          </Button>
        )}
      />

      {/* Result + favorite filters — Games only, owner mode only */}
      {gamesOpen && !isShared && (
        <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
          {resultFilters.map((f) => (
            <Chip
              key={f.value}
              label={f.label}
              size="small"
              onClick={() => setResultFilter(f.value)}
              sx={{
                height: 24,
                fontSize: 11,
                fontWeight: resultFilter === f.value ? 700 : 400,
                bgcolor: resultFilter === f.value ? 'primary.main' : 'rgba(255,255,255,0.06)',
                color: resultFilter === f.value ? '#fff' : 'text.secondary',
                '&:hover': { bgcolor: resultFilter === f.value ? 'primary.dark' : 'rgba(255,255,255,0.1)' },
              }}
            />
          ))}
          <Chip
            icon={<Star size={14} fill="currentColor" />}
            label={t('myGames.filterFavorites')}
            size="small"
            onClick={() => setFavoriteFilter(!favoriteFilter)}
            sx={{
              height: 24,
              fontSize: 11,
              fontWeight: favoriteFilter ? 700 : 400,
              bgcolor: favoriteFilter ? '#f59e0b' : 'rgba(255,255,255,0.06)',
              color: favoriteFilter ? '#000' : 'text.secondary',
              '& .MuiChip-icon': {
                color: favoriteFilter ? '#000' : 'text.secondary',
              },
              '&:hover': { bgcolor: favoriteFilter ? '#d97706' : 'rgba(255,255,255,0.1)' },
            }}
          />
        </Box>
      )}

      {/* Error state */}
      {displayError && (
        <Typography variant="caption" sx={{ color: 'error.main', fontSize: 12 }}>
          {displayError}
        </Typography>
      )}

      {/* Loading */}
      {gamesOpen && displayLoading && (
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
          <CircularProgress size={28} />
        </Box>
      )}

      {/* Empty state */}
      {gamesOpen && !displayLoading && displayGames.length === 0 && (
        <Box
          sx={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            py: 6,
            px: 2,
            textAlign: 'center',
          }}
        >
          <FolderOpen size={48} style={{ color: 'var(--text-secondary)', opacity: 0.3, marginBottom: 12 }} />
          <Typography variant="body2" sx={{ color: 'text.secondary', fontSize: 13, fontWeight: 500 }}>
            {isShared ? t('myGames.sharedEmpty') : t('myGames.noGames')}
          </Typography>
          {!isShared && (
            <Typography variant="caption" sx={{ color: 'text.secondary', fontSize: 11, opacity: 0.7, mt: 0.5 }}>
              {t('myGames.noGamesSubtitle')}
            </Typography>
          )}
        </Box>
      )}

      {/* Game table */}
      {gamesOpen && !displayLoading && displayGames.length > 0 && (
        <Box sx={{ overflowX: 'auto' }}>
          <Table size="small" sx={{ minWidth: 480 }}>
            <TableHead>
              <TableRow>
                <TableCell sx={thSx}></TableCell>
                <TableCell sx={thSx}>{t('explorer.table.year')}</TableCell>
                <TableCell sx={thSx}>{t('explorer.table.white')}</TableCell>
                <TableCell sx={thSx}>{t('explorer.table.elo')}</TableCell>
                <TableCell sx={thSx}>{t('explorer.table.black')}</TableCell>
                <TableCell sx={thSx}>{t('explorer.table.elo')}</TableCell>
                <TableCell sx={thSx}>{t('explorer.table.result')}</TableCell>
                <TableCell sx={thSx}>ECO</TableCell>
                {!isShared && <TableCell sx={thSx}></TableCell>}
              </TableRow>
            </TableHead>
            <TableBody>
              {displayGames.map((game) => (
                <TableRow
                  key={game.id}
                  onClick={() => handleRowClick(game)}
                  sx={{
                    cursor: onOpenGame ? 'pointer' : 'default',
                    '&:hover': { bgcolor: 'rgba(255,255,255,0.06)' },
                    '&:hover .row-actions': { opacity: 1 },
                  }}
                >
                  {/* Favorite indicator */}
                  <TableCell sx={{ ...tdSx, width: 24, px: 0.5 }}>
                    {game.is_favorite && <Star size={14} fill="currentColor" style={{ color: '#f59e0b' }} />}
                  </TableCell>
                  {/* Year */}
                  <TableCell sx={tdSx}>
                    {game.date ? game.date.substring(0, 4) : '—'}
                  </TableCell>
                  {/* White */}
                  <TableCell sx={{ ...tdSx, maxWidth: 120, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {game.white || '?'}
                  </TableCell>
                  {/* White Elo */}
                  <TableCell sx={{ ...tdSx, color: 'text.secondary' }}>
                    {game.white_elo ?? '—'}
                  </TableCell>
                  {/* Black */}
                  <TableCell sx={{ ...tdSx, maxWidth: 120, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {game.black || '?'}
                  </TableCell>
                  {/* Black Elo */}
                  <TableCell sx={{ ...tdSx, color: 'text.secondary' }}>
                    {game.black_elo ?? '—'}
                  </TableCell>
                  {/* Result */}
                  <TableCell sx={{
                    ...tdSx,
                    fontWeight: 600,
                    color: game.result === '1-0' ? 'var(--ce-gold-500, #4ade80)' : game.result === '0-1' ? '#f87171' : '#9ca3af',
                  }}>
                    {game.result || '?'}
                  </TableCell>
                  {/* ECO */}
                  <TableCell sx={{ ...tdSx, color: 'text.secondary' }}>
                    {game.eco || ''}
                  </TableCell>
                  {/* Actions — owner mode only (hidden for shared read-only view) */}
                  {!isShared && (
                    <TableCell sx={{ ...tdSx, width: 90, px: 0.5 }}>
                      <Box
                        className="row-actions"
                        sx={{
                          display: 'flex',
                          gap: 0.25,
                          opacity: { xs: 1, md: 0 },
                          transition: 'opacity 0.15s',
                        }}
                      >
                        <IconButton
                          size="small"
                          onClick={(e) => handleToggleFavorite(e, game.id)}
                          sx={{ p: 0.5 }}
                          aria-label={t('explorer.actions.toggleFavorite')}
                        >
                          {game.is_favorite
                            ? <Star size={16} fill="currentColor" style={{ color: '#f59e0b' }} />
                            : <Star size={16} style={{ color: 'var(--text-secondary)' }} />
                          }
                        </IconButton>
                        <IconButton
                          size="small"
                          onClick={(e) => handleEditGame(e, game)}
                          sx={{ p: 0.5 }}
                          aria-label={t('explorer.actions.editGame')}
                        >
                          <Pencil size={14} style={{ color: 'var(--text-secondary)' }} />
                        </IconButton>
                        <ShareMyGameButton
                          gameId={game.id}
                          white={game.white}
                          black={game.black}
                        />
                        <IconButton
                          size="small"
                          onClick={(e) => handleDelete(e, game.id)}
                          sx={{ p: 0.5 }}
                          aria-label={t('explorer.actions.deleteGame')}
                        >
                          <Box component={Trash2} size={14} sx={{ color: 'text.secondary', '&:hover': { color: 'error.main' } }} />
                        </IconButton>
                      </Box>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Box>
      )}

      {/* Pagination */}
      {gamesOpen && totalPages > 1 && (
        <Box sx={{ display: 'flex', justifyContent: 'center', pt: 1 }}>
          <Pagination
            count={totalPages}
            page={displayPage}
            onChange={handlePageChange}
            size="small"
            sx={{
              '& .MuiPaginationItem-root': { fontSize: 12 },
            }}
          />
        </Box>
      )}
    </Box>
  );
}

// ─── Shared cell styles ───────────────────────────
const thSx = {
  fontSize: 10,
  fontWeight: 700,
  color: 'text.secondary',
  textTransform: 'uppercase' as const,
  letterSpacing: 0.5,
  py: 0.75,
  px: 0.75,
  borderBottom: '1px solid rgba(255,255,255,0.08)',
  whiteSpace: 'nowrap' as const,
};

const tdSx = {
  fontSize: 12,
  color: 'text.primary',
  py: 0.5,
  px: 0.75,
  borderBottom: '1px solid rgba(255,255,255,0.04)',
  whiteSpace: 'nowrap' as const,
};
