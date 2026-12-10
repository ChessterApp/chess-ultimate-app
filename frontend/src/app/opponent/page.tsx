'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { useTranslations } from 'next-intl'
import LoadingScreen from '@/components/LoadingScreen'
import { apiFetch, ApiError } from '@/lib/api'
import { usePhaseHistory } from '@/hooks/usePhaseHistory'
import { useToast } from '@/components/ToastProvider'
import RateLimitNotice from '@/components/RateLimitNotice'
import PlayerSearch from '@/components/opponent/PlayerSearch'
import PlayerProfile from '@/components/opponent/PlayerProfile'
import GameFilters from '@/components/opponent/GameFilters'
import GamesList from '@/components/opponent/GamesList'
import GameReplayBoard from '@/components/opponent/GameReplayBoard'
import OpeningAnalysis from '@/components/opponent/OpeningAnalysis'
import FrequentOpponents from '@/components/opponent/FrequentOpponents'
import DatabaseStatus from '@/components/opponent/DatabaseStatus'
import { Search } from 'lucide-react'

interface PlayerData {
  name: string
  name_normalized: string
  fide_id: string | null
  title: string | null
  highest_elo: number | null
  latest_elo: number | null
  total_games: number
  wins_white: number
  wins_black: number
  losses_white: number
  losses_black: number
  draws: number
  first_game_date: string | null
  last_game_date: string | null
  win_rate: number
}

interface GameData {
  id: number
  white_name: string
  black_name: string
  white_elo: number | null
  black_elo: number | null
  result: string
  date: string
  eco: string
  opening: string
  event: string
  site: string
}

interface GameFiltersState {
  result: 'all' | 'wins' | 'losses' | 'draws'
  color: 'both' | 'white' | 'black'
  eloMin: string
  eloMax: string
  dateFrom: string
  dateTo: string
  eco: string
}

interface OpeningData {
  eco: string
  opening: string
  games: number
  wins: number
  losses: number
  draws: number
  win_rate: number
  draw_rate: number
}

interface OpponentData {
  name: string
  games: number
  wins: number
  losses: number
  draws: number
  score: string
}

interface DatabaseStatusData {
  ready: boolean
  game_count: number
  player_count: number
  indexed_at: string | null
  message: string
}

export default function OpponentAnalysisPage() {
  const t = useTranslations('opponent')
  const { showToast } = useToast()
  const [rateLimited, setRateLimited] = useState(false)

  const [loading, setLoading] = useState(false)
  const [selectedPlayer, setSelectedPlayer] = useState<string | null>(null)
  const [playerData, setPlayerData] = useState<PlayerData | null>(null)
  const [games, setGames] = useState<GameData[]>([])
  const [gamesLoading, setGamesLoading] = useState(false)
  const [totalGames, setTotalGames] = useState(0)
  const [currentPage, setCurrentPage] = useState(1)
  const [openings, setOpenings] = useState<{ white: OpeningData[], black: OpeningData[] }>({ white: [], black: [] })
  const [opponents, setOpponents] = useState<OpponentData[]>([])
  const [dbStatus, setDbStatus] = useState<DatabaseStatusData | null>(null)
  const [filters, setFilters] = useState<GameFiltersState>({
    result: 'all',
    color: 'both',
    eloMin: '',
    eloMax: '',
    dateFrom: '',
    dateTo: '',
    eco: ''
  })
  const [selectedGame, setSelectedGame] = useState<{ game: GameData; pgn: string } | null>(null)

  // Latest values read synchronously by the popstate restore below.
  const selectedPlayerRef = useRef(selectedPlayer)
  const selectedGameRef = useRef(selectedGame)
  const gamesRef = useRef(games)
  // A game id from the URL that can't be opened yet because its games page is
  // still loading; opened as soon as the matching game appears.
  const pendingGameRef = useRef<number | null>(null)
  useEffect(() => { selectedPlayerRef.current = selectedPlayer }, [selectedPlayer])
  useEffect(() => { selectedGameRef.current = selectedGame }, [selectedGame])

  const API_URL = process.env.NEXT_PUBLIC_API_URL || ''

  // Fetch database status on mount
  useEffect(() => {
    async function fetchStatus() {
      try {
        const data = await apiFetch<DatabaseStatusData>(`${API_URL}/api/opponent/status`)
        setDbStatus(data)
      } catch (error) {
        console.error('Failed to fetch database status:', error)
        if (error instanceof ApiError && error.status === 0) {
          showToast('Network error — check your connection', 'error')
        }
      }
    }
    fetchStatus()
  }, [API_URL, showToast])

  // Fetch player profile
  const fetchPlayerProfile = useCallback(async (playerName: string) => {
    setLoading(true)
    try {
      const data = await apiFetch<any>(`${API_URL}/api/opponent/${encodeURIComponent(playerName)}/profile`)
      // Flatten the API response to match PlayerData interface
      // API returns stats nested in 'stats' object, but component expects flat structure
      const flattenedData: PlayerData = {
        name: data.name,
        name_normalized: data.name_normalized || '',
        fide_id: data.fide_id,
        title: data.title,
        highest_elo: data.highest_elo,
        latest_elo: data.latest_elo,
        total_games: data.total_games,
        wins_white: data.stats?.wins_white ?? 0,
        wins_black: data.stats?.wins_black ?? 0,
        losses_white: data.stats?.losses_white ?? 0,
        losses_black: data.stats?.losses_black ?? 0,
        draws: data.stats?.draws ?? 0,
        first_game_date: data.first_game || null,
        last_game_date: data.last_game || null,
        win_rate: data.stats?.win_rate ?? 0
      }
      setPlayerData(flattenedData)
      setSelectedPlayer(playerName)
    } catch (error) {
      console.error('Error fetching player profile:', error)
      if (error instanceof ApiError) {
        if (error.status === 429) {
          setRateLimited(true)
          showToast('Too many requests — please slow down', 'error')
        } else if (error.status === 408) {
          showToast('Request timed out — try again', 'error')
        } else if (error.status === 0) {
          showToast('Network error — check your connection', 'error')
        } else {
          showToast('Failed to load player profile', 'error')
        }
      }
      setPlayerData(null)
    } finally {
      setLoading(false)
    }
  }, [API_URL, showToast])

  // Fetch games with filters
  const fetchGames = useCallback(async (page: number = 1) => {
    if (!selectedPlayer) return

    setGamesLoading(true)
    try {
      const params = new URLSearchParams({
        page: page.toString(),
        limit: '20'
      })

      if (filters.result !== 'all') params.set('result', filters.result)
      if (filters.color !== 'both') params.set('color', filters.color)
      if (filters.eloMin) params.set('elo_min', filters.eloMin)
      if (filters.eloMax) params.set('elo_max', filters.eloMax)
      if (filters.dateFrom) params.set('date_from', filters.dateFrom)
      if (filters.dateTo) params.set('date_to', filters.dateTo)
      if (filters.eco) params.set('eco', filters.eco)

      const data = await apiFetch<any>(
        `${API_URL}/api/opponent/${encodeURIComponent(selectedPlayer)}/games?${params}`
      )
      // Transform games from API format (nested white/black objects) to flat format
      const transformedGames: GameData[] = data.games.map((game: {
        id: number
        white: { name: string; elo: number | null; title: string | null }
        black: { name: string; elo: number | null; title: string | null }
        result: string
        date: string
        eco: string
        opening: string
        event: string
        site: string
      }) => ({
        id: game.id,
        white_name: game.white.name,
        black_name: game.black.name,
        white_elo: game.white.elo,
        black_elo: game.black.elo,
        result: game.result,
        date: game.date,
        eco: game.eco,
        opening: game.opening,
        event: game.event,
        site: game.site
      }))
      setGames(transformedGames)
      // API returns pagination in nested object
      setTotalGames(data.pagination?.total ?? data.total ?? 0)
      setCurrentPage(data.pagination?.page ?? data.page ?? page)
    } catch (error) {
      console.error('Error fetching games:', error)
      if (error instanceof ApiError) {
        if (error.status === 429) {
          setRateLimited(true)
          showToast('Too many requests — please slow down', 'error')
        } else if (error.status === 0) {
          showToast('Network error — check your connection', 'error')
        }
      }
    } finally {
      setGamesLoading(false)
    }
  }, [selectedPlayer, filters, API_URL, showToast])

  // Fetch openings (fetch both white and black separately)
  const fetchOpenings = useCallback(async () => {
    if (!selectedPlayer) return

    try {
      // Fetch white and black openings in parallel
      let whiteData: any = { openings: [] }
      let blackData: any = { openings: [] }
      try {
        whiteData = await apiFetch<any>(
          `${API_URL}/api/opponent/${encodeURIComponent(selectedPlayer)}/openings?color=white`
        )
      } catch { /* use default */ }
      try {
        blackData = await apiFetch<any>(
          `${API_URL}/api/opponent/${encodeURIComponent(selectedPlayer)}/openings?color=black`
        )
      } catch { /* use default */ }

      setOpenings({
        white: whiteData.openings || [],
        black: blackData.openings || []
      })
    } catch (error) {
      console.error('Error fetching openings:', error)
      if (error instanceof ApiError && error.status === 429) {
        setRateLimited(true)
      }
    }
  }, [selectedPlayer, API_URL])

  // Fetch frequent opponents
  const fetchOpponents = useCallback(async () => {
    if (!selectedPlayer) return

    try {
      const data = await apiFetch<any>(
        `${API_URL}/api/opponent/${encodeURIComponent(selectedPlayer)}/opponents`
      )
      // Transform API response to add score field
      const transformedOpponents: OpponentData[] = (data.opponents || []).map((opp: {
        name: string
        games: number
        wins: number
        losses: number
        draws: number
        win_rate: number
      }) => ({
        name: opp.name,
        games: opp.games,
        wins: opp.wins,
        losses: opp.losses,
        draws: opp.draws,
        // Calculate chess score: 1 point for win, 0.5 for draw
        score: `${opp.wins + opp.draws * 0.5}/${opp.games}`
      }))
      setOpponents(transformedOpponents)
    } catch (error) {
      console.error('Error fetching opponents:', error)
      if (error instanceof ApiError && error.status === 429) {
        setRateLimited(true)
      }
    }
  }, [selectedPlayer, API_URL])

  // Open a game replay by id: look it up in the loaded games, fetch its PGN,
  // and show the board. If the game isn't in the current page yet, remember it
  // and open once it loads (see the games effect below). Failures fall back to
  // the profile view silently — no crash, no infinite spinner.
  const openGameById = useCallback(async (gameId: number) => {
    const game = gamesRef.current.find((g) => g.id === gameId)
    if (!game) {
      pendingGameRef.current = gameId
      return
    }
    pendingGameRef.current = null
    try {
      const data = await apiFetch<{ pgn: string }>(`${API_URL}/api/opponent/game/${gameId}/pgn`)
      setSelectedGame({ game, pgn: data.pgn })
    } catch (error) {
      console.error('Error restoring game replay:', error)
    }
  }, [API_URL])

  // Track the latest games and open any URL-restored game once it arrives.
  useEffect(() => {
    gamesRef.current = games
    const pending = pendingGameRef.current
    if (pending != null && games.some((g) => g.id === pending)) {
      openGameById(pending)
    }
  }, [games, openGameById])

  // Rebuild the screen from a URL phase, on mount (refresh/deep-link) and on
  // popstate (Back/Forward). Steps are replay → profile → search: dropping the
  // `game` param closes the replay, dropping `player` returns to search.
  const restore = useCallback(
    (target: { player: string | null; game: number | null }) => {
      const curPlayer = selectedPlayerRef.current
      const curGameId = selectedGameRef.current?.game.id ?? null

      // No player in the URL → search screen.
      if (!target.player) {
        pendingGameRef.current = null
        if (curPlayer !== null) {
          setSelectedPlayer(null)
          setPlayerData(null)
        }
        setSelectedGame(null)
        return
      }

      // Different player (or first load) → (re)load the profile, then open the
      // requested game after its games list loads.
      if (target.player !== curPlayer) {
        pendingGameRef.current = target.game
        setSelectedGame(null)
        fetchPlayerProfile(target.player)
        return
      }

      // Same player — reconcile the game view.
      if (target.game === null) {
        pendingGameRef.current = null
        setSelectedGame(null)
        return
      }
      if (target.game !== curGameId) {
        openGameById(target.game)
      }
    },
    [fetchPlayerProfile, openGameById],
  )

  const history = usePhaseHistory<{ player: string | null; game: number | null }>({
    parse: (params) => {
      const rawGame = parseInt(params.get('game') ?? '', 10)
      return {
        player: params.get('player'),
        game: Number.isFinite(rawGame) ? rawGame : null,
      }
    },
    serialize: (p) => ({ player: p.player, game: p.game }),
    onRestore: (phase) => restore(phase),
  })

  // Load all data when player is selected
  useEffect(() => {
    if (selectedPlayer) {
      fetchGames(1)
      fetchOpenings()
      fetchOpponents()
    }
  }, [selectedPlayer, fetchGames, fetchOpenings, fetchOpponents])

  // Reload games when filters change
  useEffect(() => {
    if (selectedPlayer) {
      fetchGames(1)
    }
  }, [filters, selectedPlayer, fetchGames])

  const handlePlayerSelect = (playerName: string) => {
    setRateLimited(false)
    setFilters({
      result: 'all',
      color: 'both',
      eloMin: '',
      eloMax: '',
      dateFrom: '',
      dateTo: '',
      eco: ''
    })
    pendingGameRef.current = null
    setSelectedGame(null)
    fetchPlayerProfile(playerName)
    // Drill-down: search → profile (or profile → another player) gets a history entry.
    history.push({ player: playerName, game: null })
  }

  const handleFilterChange = (newFilters: GameFiltersState) => {
    setFilters(newFilters)
  }

  const handlePageChange = (page: number) => {
    fetchGames(page)
  }

  const handleSelectGame = (game: GameData, pgn: string) => {
    setSelectedGame({ game, pgn })
    // Drill-down: profile → replay gets a history entry.
    history.push({ player: selectedPlayer, game: game.id })
  }

  const handleCloseReplay = () => {
    // Mirror the Back button: pop the replay entry back to the profile.
    history.back()
  }

  if (loading) {
    return <LoadingScreen isVisible={true} />
  }

  return (
    <div className="container mx-auto px-4 py-8">
      {/* Header */}
      <div className="mb-8">
        <h1 className="text-4xl font-bold mb-2">{t('title')}</h1>
        <p className="text-gray-600 dark:text-gray-300">{t('subtitle')}</p>
      </div>

      {/* Database Status */}
      {dbStatus && (
        <DatabaseStatus status={dbStatus} />
      )}

      {/* Player Search */}
      <div className="mb-8">
        <PlayerSearch onSelect={handlePlayerSelect} />
      </div>

      {/* Player Profile and Analysis */}
      {playerData && (
        <div className="space-y-8">
          {/* Player Profile Card */}
          <PlayerProfile player={playerData} />

          {/* Main Content Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
            {/* Left Column: Board (when game selected) or Filters and Games */}
            <div className="lg:col-span-2 space-y-6">
              {/* Game Replay Board */}
              {selectedGame && (
                <GameReplayBoard
                  pgn={selectedGame.pgn}
                  gameInfo={{
                    white_name: selectedGame.game.white_name,
                    black_name: selectedGame.game.black_name,
                    white_elo: selectedGame.game.white_elo,
                    black_elo: selectedGame.game.black_elo,
                    result: selectedGame.game.result,
                    date: selectedGame.game.date,
                    event: selectedGame.game.event,
                    eco: selectedGame.game.eco
                  }}
                  playerName={selectedPlayer || ''}
                  onClose={handleCloseReplay}
                />
              )}

              {/* Game Filters */}
              <GameFilters
                filters={filters}
                onChange={handleFilterChange}
              />

              {/* Games List */}
              <GamesList
                games={games}
                loading={gamesLoading}
                playerName={selectedPlayer || ''}
                currentPage={currentPage}
                totalGames={totalGames}
                onPageChange={handlePageChange}
                onSelectGame={handleSelectGame}
                selectedGameId={selectedGame?.game.id || null}
              />
            </div>

            {/* Right Column: Analysis */}
            <div className="space-y-6">
              {/* Opening Analysis */}
              <OpeningAnalysis openings={openings} />

              {/* Frequent Opponents */}
              <FrequentOpponents
                opponents={opponents}
                onPlayerClick={handlePlayerSelect}
              />
            </div>
          </div>
        </div>
      )}

      {/* Rate Limit Notice */}
      {rateLimited && (
        <div className="mb-8">
          <RateLimitNotice onRetry={() => {
            setRateLimited(false)
            if (selectedPlayer) fetchPlayerProfile(selectedPlayer)
          }} />
        </div>
      )}

      {/* Empty State */}
      {!playerData && !loading && !rateLimited && (
        <div className="text-center py-16 bg-gray-50 dark:bg-gray-800 rounded-lg">
          <Search className="h-14 w-14 mx-auto mb-4 text-gray-400" aria-hidden />
          <p className="text-xl text-gray-600 dark:text-gray-300">
            {t('noResults')}
          </p>
          <p className="text-gray-500 mt-2">
            {t('tryDifferent')}
          </p>
        </div>
      )}
    </div>
  )
}
