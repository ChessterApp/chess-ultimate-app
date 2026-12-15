import { CHESSTER_ROSTER, type Bot, type BotEngine, type BotRoster, type BotTier, type TierWorld } from './bots'
import { CE_BRAND, CE_GOLD } from '@/theme/brand'

/**
 * Chess Empire branded world (burgundy + gold, the brand book palette) for the coach section.
 * Only the chess-empire roster uses it, so it follows the Chess Empire theme, not BRAND_HEX.
 */
export const EMPIRE_COACH_WORLD: TierWorld = {
  key: 'empireCoaches',
  emoji: '👑',
  scenery: { primary: CE_BRAND[600], secondary: CE_BRAND[800], accent: CE_GOLD },
  headerGradient: `linear-gradient(135deg, ${CE_BRAND[800]} 0%, ${CE_BRAND[600]} 100%)`,
  screenGradient: `linear-gradient(160deg, ${CE_BRAND[800]} 0%, ${CE_BRAND[600]} 55%, ${CE_BRAND[300]} 100%)`,
  deco: ['👑', '♟️', '⭐'],
  // Hex, not CSS vars: callers append alpha suffixes (`${deep}5C`).
  frame: { main: CE_BRAND[600], deep: CE_BRAND[800], tint: CE_BRAND[50] },
}

/** Same rating bands as the Chesster tiers. */
const tierForRating = (rating: number): BotTier => {
  if (rating <= 1000) return 'beginner'
  if (rating <= 1600) return 'intermediate'
  if (rating <= 2000) return 'advanced'
  return 'master'
}

/**
 * Photo URLs carry a content hash (?v=first 8 hex of the file's md5). The
 * service worker serves images cache-first, so replacing a file under the same
 * URL leaves returning visitors on the old picture; a new hash is a new URL.
 * botRoster.test.ts fails when a file changes without its hash.
 */

/** Real coach photos by coach number; the rest keep the person silhouette. */
const COACH_AVATARS: Record<number, string> = {
  1: '/bots/ce-coach-01-avatar.webp?v=d8a993e6',
  2: '/bots/ce-coach-02-avatar.webp?v=2945bb68',
  3: '/bots/ce-coach-03-avatar.webp?v=6a0ddafc',
  4: '/bots/ce-coach-04-avatar.webp?v=b2237f79',
  5: '/bots/ce-coach-05-avatar.webp?v=ab116261',
  6: '/bots/ce-coach-06-avatar.webp?v=29b53568',
  7: '/bots/ce-coach-07-avatar.webp?v=19b05ff4',
  8: '/bots/ce-coach-08-avatar.webp?v=2047098e',
  9: '/bots/ce-coach-09-avatar.webp?v=a24e7ea6',
  10: '/bots/ce-coach-10-avatar.webp?v=928e7be0',
  11: '/bots/ce-coach-11-avatar.webp?v=fca108e7',
  12: '/bots/ce-coach-12-avatar.webp?v=31b5a2e7',
  13: '/bots/ce-coach-13-avatar.webp?v=8a3fc09c',
  14: '/bots/ce-coach-14-avatar.webp?v=c672f5ce',
  15: '/bots/ce-coach-15-avatar.webp?v=69ea80a3',
  16: '/bots/ce-coach-16-avatar.webp?v=8f9e8765',
}

/** Real coach names by coach number; the rest keep "Coach N". */
const COACH_NAMES: Record<number, string> = {
  1: 'Chingis Baurzhanovich',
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
  13: 'Erkezhan Erlankyzy',
  14: 'Zarina Skandyrovna',
  15: 'Maksut Samatovich',
  16: 'Alexander Olegovich',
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
  13: 1000,
  14: 1000,
  15: 1581,
  16: 2249,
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
  // No 1000 band was sampled; extrapolating the 1100-1400 bands gives ACPL ~40.0,
  // which Maia's fitted curve hits at input 2200 (39.6). Maia blunders more than
  // FIDE players at every input (2.4% vs ~2.0% here), as with coaches 2 and 8.
  13: { kind: 'maia', maiaInput: 2200 },
  // Same 1000 rating as coach 13, so the same Maia input.
  14: { kind: 'maia', maiaInput: 2200 },
  // No 1581 band was sampled; interpolating the 1400 and 1600 bands gives ACPL
  // ~31.6, which Stockfish hits between UCI_Elo 1500 (34.6) and 1600 (31.3).
  15: { kind: 'stockfish', uciElo: 1590 },
  // 2249 is above the top sampled band (2200). Extending the 2100 (SF 2400) ->
  // 2200 (SF 2450) step by 49 points gives ~2475; FIDE ACPL extrapolates to ~21.9,
  // between Stockfish 2400 (23.0) and 2500 (20.7).
  16: { kind: 'stockfish', uciElo: 2475 },
}

/** Full uncropped photos that fill the whole card tile. */
const COACH_CARD_PHOTOS: Record<number, string> = {
  1: '/bots/ce-coach-01-tile.webp?v=a40635bf',
  2: '/bots/ce-coach-02-tile.webp?v=f450e942',
  3: '/bots/ce-coach-03-tile.webp?v=2f39c77e',
  4: '/bots/ce-coach-04-tile.webp?v=37ed134f',
  5: '/bots/ce-coach-05-tile.webp?v=330add51',
  6: '/bots/ce-coach-06-tile.webp?v=e0057191',
  7: '/bots/ce-coach-07-tile.webp?v=8374d619',
  8: '/bots/ce-coach-08-tile.webp?v=9ac6286e',
  9: '/bots/ce-coach-09-tile.webp?v=d58fb234',
  10: '/bots/ce-coach-10-tile.webp?v=6311e318',
  11: '/bots/ce-coach-11-tile.webp?v=17960d3f',
  12: '/bots/ce-coach-12-tile.webp?v=2a1cc32c',
  13: '/bots/ce-coach-13-tile.webp?v=95ac039a',
  14: '/bots/ce-coach-14-tile.webp?v=605c23b7',
  15: '/bots/ce-coach-15-tile.webp?v=86cc6029',
  16: '/bots/ce-coach-16-tile.webp?v=2fca97f5',
}

/**
 * Placeholder Chess Empire coaches: ids are stable and name-independent so
 * real names/photos can replace these later without breaking URLs or analytics.
 */
export const EMPIRE_COACHES: Bot[] = Array.from({ length: 16 }, (_, i) => {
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
