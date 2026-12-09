import { CHESSTER_ROSTER, type Bot, type BotEngine, type BotRoster, type BotTier, type TierWorld } from './bots'

/** Chess Empire branded world (royal purple + gold) for the coach section. */
export const EMPIRE_COACH_WORLD: TierWorld = {
  key: 'empireCoaches',
  emoji: '👑',
  scenery: { primary: '#9333EA', secondary: '#6B21A8', accent: '#FBBF24' },
  headerGradient: 'linear-gradient(135deg, #6B21A8 0%, #9333EA 100%)',
  screenGradient: 'linear-gradient(160deg, #6B21A8 0%, #9333EA 55%, #D8B4FE 100%)',
  deco: ['👑', '♟️', '⭐'],
  frame: { main: '#9333EA', deep: '#6B21A8', tint: '#F7F0FF' },
}

/** Same rating bands as the Chesster tiers. */
const tierForRating = (rating: number): BotTier => {
  if (rating <= 1000) return 'beginner'
  if (rating <= 1600) return 'intermediate'
  if (rating <= 2000) return 'advanced'
  return 'master'
}

/** Real coach photos by coach number; the rest keep the person silhouette. */
const COACH_AVATARS: Record<number, string> = {
  1: '/bots/ce-coach-01-avatar.webp',
  2: '/bots/ce-coach-02-avatar.webp',
  3: '/bots/ce-coach-03-avatar.webp',
  4: '/bots/ce-coach-04-avatar.webp',
  5: '/bots/ce-coach-05-avatar.webp',
  6: '/bots/ce-coach-06-avatar.webp',
  7: '/bots/ce-coach-07-avatar.webp',
  8: '/bots/ce-coach-08-avatar.webp',
  9: '/bots/ce-coach-09-avatar.webp',
  10: '/bots/ce-coach-10-avatar.webp',
  11: '/bots/ce-coach-11-avatar.webp',
  12: '/bots/ce-coach-12-avatar.webp',
}

/** Real coach names by coach number; the rest keep "Coach N". */
const COACH_NAMES: Record<number, string> = {
  1: 'C.B.',
  2: 'Nail Ildusovich',
  3: 'Eldar Kaldybekovich',
  4: 'Andrei Olegovich',
  5: 'Vasily Mikhaylovich',
  6: 'Azamat Alemkhanovich',
  7: 'Shokan Okenovich',
  8: 'Tanirbergen Aibekovich',
  9: 'Zakir Anvarovich',
  10: 'Ali Alibekovich',
  11: 'Emir Maksatovich',
  12: 'Assylkhan Agbaevich',
}

/** Real coach ratings by coach number; the rest keep the 400 + 200-step ladder. */
const COACH_RATINGS: Record<number, number> = {
  1: 2100,
  2: 1200,
  3: 1720,
  4: 1600,
  5: 2200,
  6: 1460,
  7: 1700,
  8: 1100,
  9: 1600,
  10: 1500,
  11: 1600,
  12: 2150,
}

/**
 * Engines calibrated against ~4,000 TWIC FIDE classical games (chesster-bots/fide,
 * 2026-12-08), matched on average centipawn loss + blunder rate. Maia at its
 * strongest input is the closest fit for 1100/1200; Stockfish (UCI_Elo, depth 12)
 * for the rest. FIDE ratings need a higher UCI_Elo at the top (2100 -> 2400).
 */
const COACH_ENGINES: Record<number, BotEngine> = {
  1: { kind: 'stockfish', uciElo: 2400 },
  2: { kind: 'maia', maiaInput: 2600 },
  // No 1720 band was sampled; interpolated between the 1700 (SF 1800) and 2100
  // (SF 2400) bands.
  3: { kind: 'stockfish', uciElo: 1830 },
  4: { kind: 'stockfish', uciElo: 1600 },
  5: { kind: 'stockfish', uciElo: 2450 },
  // No 1460 band was sampled; interpolated between the 1400 (SF 1500) and 1600
  // (SF 1600) bands.
  6: { kind: 'stockfish', uciElo: 1530 },
  7: { kind: 'stockfish', uciElo: 1800 },
  8: { kind: 'maia', maiaInput: 2600 },
  9: { kind: 'stockfish', uciElo: 1600 },
  // No 1500 band was sampled; FIDE 1500 sits midway between the 1400 and 1600
  // bands (ACPL ~33.0), which Stockfish hits midway between UCI_Elo 1500 and 1600.
  10: { kind: 'stockfish', uciElo: 1550 },
  11: { kind: 'stockfish', uciElo: 1600 },
  // No 2150 band was sampled; interpolated between the 2100 (SF 2400) and 2200
  // (SF 2450) bands.
  12: { kind: 'stockfish', uciElo: 2425 },
}

/** Full uncropped photos that fill the whole card tile. */
const COACH_CARD_PHOTOS: Record<number, string> = {
  1: '/bots/ce-coach-01-tile.webp',
  2: '/bots/ce-coach-02-tile.webp',
  3: '/bots/ce-coach-03-tile.webp',
  4: '/bots/ce-coach-04-tile.webp',
  5: '/bots/ce-coach-05-tile.webp',
  6: '/bots/ce-coach-06-tile.webp',
  7: '/bots/ce-coach-07-tile.webp',
  8: '/bots/ce-coach-08-tile.webp',
  9: '/bots/ce-coach-09-tile.webp',
  10: '/bots/ce-coach-10-tile.webp',
  11: '/bots/ce-coach-11-tile.webp',
  12: '/bots/ce-coach-12-tile.webp',
}

/**
 * Placeholder Chess Empire coaches: ids are stable and name-independent so
 * real names/photos can replace these later without breaking URLs or analytics.
 */
export const EMPIRE_COACHES: Bot[] = Array.from({ length: 12 }, (_, i) => {
  const n = i + 1
  const rating = COACH_RATINGS[n] ?? 400 + i * 200
  return {
    avatar: COACH_AVATARS[n],
    cardPhoto: COACH_CARD_PHOTOS[n],
    id: `ce-coach-${String(n).padStart(2, '0')}`,
    name: COACH_NAMES[n] ?? `Coach ${n}`,
    rating,
    tier: tierForRating(rating),
    description: 'Chess Empire coach',
    playStyle: 'Coach',
    emoji: '🎓',
    world: EMPIRE_COACH_WORLD,
    portrait: 'person',
    engine: COACH_ENGINES[n],
  }
})

export const EMPIRE_ROSTER: BotRoster = {
  key: 'chess-empire',
  sections: [
    { key: 'empireCoaches', world: EMPIRE_COACH_WORLD, bots: EMPIRE_COACHES },
    ...CHESSTER_ROSTER.sections,
  ],
}
