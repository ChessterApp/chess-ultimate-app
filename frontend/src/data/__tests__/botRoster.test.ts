/**
 * @vitest-environment jsdom
 *
 * Bot roster layer: the Chesster roster must stay identical to the legacy BOTS
 * list, and Chess Empire gets 12 coach bots on top of the same 16 bots.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const orgState = vi.hoisted(() => ({ slug: null as string | null }));
vi.mock('@/contexts/OrganizationContext', () => ({
  useOrganization: () => ({ org: orgState.slug ? { slug: orgState.slug } : null, isWhiteLabel: !!orgState.slug }),
}));

import {
  BOTS,
  CHESSTER_ROSTER,
  TIER_WORLDS,
  gameTheme,
  getNextStrongerBot,
  getRosterBotById,
  getRosterBots,
} from '../bots';
import { EMPIRE_COACHES, EMPIRE_COACH_WORLD, EMPIRE_ROSTER } from '../empireCoaches';
import { useBotRoster } from '@/hooks/useBotRoster';

const LEGACY_IDS = [
  'luna-1100', 'rex-1200', 'milo-1300', 'zara-1300',
  'sven-1400', 'nina-1500', 'oscar-1500', 'kristy-1600',
  'viktor-1700', 'elena-1800', 'kenji-1900', 'sofia-2000',
  'magnus-2100', 'alexa-2300', 'kaspar-2400', 'garuda-2600',
];

describe('CHESSTER_ROSTER', () => {
  it('is exactly the legacy BOTS list, same ids and order', () => {
    const bots = getRosterBots(CHESSTER_ROSTER);
    expect(bots.map((b) => b.id)).toEqual(LEGACY_IDS);
    expect(bots).toEqual(BOTS);
  });

  it('puts the 11 weakest bots on the calibrated ladder ratings, keeping Ember and the masters', () => {
    expect(getRosterBots(CHESSTER_ROSTER).map((b) => [b.name, b.rating])).toEqual([
      ['Luna', 50], ['Rex', 100], ['Milo', 200], ['Zara', 300],
      ['Sven', 400], ['Nina', 500], ['Oscar', 600], ['Kristy', 700],
      ['Kai', 800], ['Blaze', 900], ['Vulcan', 1000], ['Ember', 2000],
      ['Capa', 2100], ['Magician', 2300], ['Kaspar', 2400], ['Magnus', 2600],
    ]);
  });

  it('has the four tier sections in order with their tier worlds', () => {
    expect(CHESSTER_ROSTER.sections.map((s) => s.key)).toEqual(['beginner', 'intermediate', 'advanced', 'master']);
    for (const s of CHESSTER_ROSTER.sections) {
      expect(s.world).toBe(TIER_WORLDS[s.key as keyof typeof TIER_WORLDS]);
      expect(s.bots).toHaveLength(4);
    }
  });
});

describe('EMPIRE_ROSTER', () => {
  it('puts 16 coaches first with exact ids and ratings, then all 16 Chesster bots', () => {
    const bots = getRosterBots(EMPIRE_ROSTER);
    expect(bots).toHaveLength(32);
    expect(EMPIRE_ROSTER.sections[0].key).toBe('empireCoaches');
    expect(bots.slice(0, 16).map((b) => [b.id, b.name, b.rating])).toEqual([
      ['ce-coach-01', 'Chingis Baurzhanovich', 2100],
      ['ce-coach-02', 'Nail Ildusovich', 1200],
      ['ce-coach-03', 'Eldar Kaldybekovich', 1720],
      ['ce-coach-04', 'Andrei Olegovich', 1600],
      ['ce-coach-05', 'Vasily Mikhaylovich', 2200],
      ['ce-coach-06', 'Azamat Alemkhanovich', 1460],
      ['ce-coach-07', 'Shokan Okenovich', 1700],
      ['ce-coach-08', 'Tanirbergen Aibekovich', 1100],
      ['ce-coach-09', 'Zakir Anvarovich', 1600],
      ['ce-coach-10', 'Ali Alibekovich', 1500],
      ['ce-coach-11', 'Emir Maksatovich', 1600],
      ['ce-coach-12', 'Assylkhan Agbaevich', 2150],
      ['ce-coach-13', 'Erkezhan Erlankyzy', 1000],
      ['ce-coach-14', 'Zarina Skandyrovna', 1000],
      ['ce-coach-15', 'Maksut Samatovich', 1581],
      ['ce-coach-16', 'Alexander Olegovich', 2249],
    ]);
    expect(bots.slice(16).map((b) => b.id)).toEqual(LEGACY_IDS);
    expect(EMPIRE_ROSTER.sections.slice(1)).toEqual(CHESSTER_ROSTER.sections);
  });

  it('derives coach tiers from rating and themes every coach with the Empire world', () => {
    expect(EMPIRE_COACHES.map((b) => b.tier)).toEqual([
      'master', 'intermediate', 'advanced', 'intermediate',
      'master', 'intermediate', 'advanced', 'intermediate',
      'intermediate', 'intermediate', 'intermediate', 'master',
      'beginner', 'beginner', 'intermediate', 'master',
    ]);
    for (const coach of EMPIRE_COACHES) expect(coach.world).toBe(EMPIRE_COACH_WORLD);
  });

  it('gives coaches 1-8 real photos while the others keep the silhouette', () => {
    expect(EMPIRE_COACHES[0].avatar).toMatch(/^\/bots\/ce-coach-01-avatar\.webp\?v=/);
    expect(EMPIRE_COACHES[0].cardPhoto).toMatch(/^\/bots\/ce-coach-01-tile\.webp\?v=/);
    expect(EMPIRE_COACHES[1].avatar).toMatch(/^\/bots\/ce-coach-02-avatar\.webp\?v=/);
    expect(EMPIRE_COACHES[1].cardPhoto).toMatch(/^\/bots\/ce-coach-02-tile\.webp\?v=/);
    expect(EMPIRE_COACHES[2].avatar).toMatch(/^\/bots\/ce-coach-03-avatar\.webp\?v=/);
    expect(EMPIRE_COACHES[2].cardPhoto).toMatch(/^\/bots\/ce-coach-03-tile\.webp\?v=/);
    expect(EMPIRE_COACHES[3].avatar).toMatch(/^\/bots\/ce-coach-04-avatar\.webp\?v=/);
    expect(EMPIRE_COACHES[3].cardPhoto).toMatch(/^\/bots\/ce-coach-04-tile\.webp\?v=/);
    expect(EMPIRE_COACHES[4].avatar).toMatch(/^\/bots\/ce-coach-05-avatar\.webp\?v=/);
    expect(EMPIRE_COACHES[4].cardPhoto).toMatch(/^\/bots\/ce-coach-05-tile\.webp\?v=/);
    expect(EMPIRE_COACHES[5].avatar).toMatch(/^\/bots\/ce-coach-06-avatar\.webp\?v=/);
    expect(EMPIRE_COACHES[5].cardPhoto).toMatch(/^\/bots\/ce-coach-06-tile\.webp\?v=/);
    expect(EMPIRE_COACHES[6].avatar).toMatch(/^\/bots\/ce-coach-07-avatar\.webp\?v=/);
    expect(EMPIRE_COACHES[6].cardPhoto).toMatch(/^\/bots\/ce-coach-07-tile\.webp\?v=/);
    expect(EMPIRE_COACHES[7].avatar).toMatch(/^\/bots\/ce-coach-08-avatar\.webp\?v=/);
    expect(EMPIRE_COACHES[7].cardPhoto).toMatch(/^\/bots\/ce-coach-08-tile\.webp\?v=/);
    expect(EMPIRE_COACHES[8].avatar).toMatch(/^\/bots\/ce-coach-09-avatar\.webp\?v=/);
    expect(EMPIRE_COACHES[8].cardPhoto).toMatch(/^\/bots\/ce-coach-09-tile\.webp\?v=/);
    expect(EMPIRE_COACHES[9].avatar).toMatch(/^\/bots\/ce-coach-10-avatar\.webp\?v=/);
    expect(EMPIRE_COACHES[9].cardPhoto).toMatch(/^\/bots\/ce-coach-10-tile\.webp\?v=/);
    expect(EMPIRE_COACHES[11].avatar).toMatch(/^\/bots\/ce-coach-12-avatar\.webp\?v=/);
    expect(EMPIRE_COACHES[11].cardPhoto).toMatch(/^\/bots\/ce-coach-12-tile\.webp\?v=/);
    expect(EMPIRE_COACHES[12].avatar).toMatch(/^\/bots\/ce-coach-13-avatar\.webp\?v=/);
    expect(EMPIRE_COACHES[12].cardPhoto).toMatch(/^\/bots\/ce-coach-13-tile\.webp\?v=/);
    expect(EMPIRE_COACHES[13].avatar).toMatch(/^\/bots\/ce-coach-14-avatar\.webp\?v=/);
    expect(EMPIRE_COACHES[13].cardPhoto).toMatch(/^\/bots\/ce-coach-14-tile\.webp\?v=/);
    expect(EMPIRE_COACHES[14].avatar).toMatch(/^\/bots\/ce-coach-15-avatar\.webp\?v=/);
    expect(EMPIRE_COACHES[14].cardPhoto).toMatch(/^\/bots\/ce-coach-15-tile\.webp\?v=/);
    expect(EMPIRE_COACHES[15].avatar).toMatch(/^\/bots\/ce-coach-16-avatar\.webp\?v=/);
    expect(EMPIRE_COACHES[15].cardPhoto).toMatch(/^\/bots\/ce-coach-16-tile\.webp\?v=/);
  });

  it('versions every coach photo URL with its file content hash', () => {
    // The service worker serves images cache-first: a file swapped under an
    // unchanged URL stays stale for returning visitors. Re-run the hash after
    // replacing a photo and put it in the ?v= of empireCoaches.ts.
    for (const coach of EMPIRE_COACHES) {
      for (const url of [coach.avatar, coach.cardPhoto]) {
        const [path, query] = url!.split('?v=');
        const file = resolve(__dirname, '../../../public', path.slice(1));
        const hash = createHash('md5').update(readFileSync(file)).digest('hex').slice(0, 8);
        expect(`${path}?v=${query}`).toBe(`${path}?v=${hash}`);
      }
    }
  });

  it('resolves bots by id only within the roster', () => {
    expect(getRosterBotById(EMPIRE_ROSTER, 'ce-coach-03')?.rating).toBe(1720);
    expect(getRosterBotById(EMPIRE_ROSTER, 'luna-1100')?.name).toBe('Luna');
    expect(getRosterBotById(CHESSTER_ROSTER, 'ce-coach-03')).toBeUndefined();
  });
});

describe('getNextStrongerBot', () => {
  it('matches the legacy BOTS[idx + 1] behavior on the Chesster roster', () => {
    BOTS.forEach((bot, i) => {
      expect(getNextStrongerBot(CHESSTER_ROSTER, bot)).toBe(BOTS[i + 1] ?? null);
    });
  });

  it('steps coaches up by rating and stops at the strongest instead of dropping to Luna', () => {
    const next = (n: number) => getNextStrongerBot(EMPIRE_ROSTER, EMPIRE_COACHES[n - 1])?.id ?? null;
    // Ratings: 1→2100 2→1200 3→1720 4→1600 5→2200 6→1460 7→1700 8→1100 9→1600 10→1500 11→1600 12→2150 13→1000 14→1000 15→1581 16→2249
    expect([13, 14, 8, 2, 6, 10, 15, 4, 9, 11, 7, 3, 1, 12, 5].map(next)).toEqual([
      'ce-coach-14', 'ce-coach-08', 'ce-coach-02', 'ce-coach-06', 'ce-coach-10', 'ce-coach-15', 'ce-coach-04', 'ce-coach-09',
      'ce-coach-11', 'ce-coach-07', 'ce-coach-03', 'ce-coach-01', 'ce-coach-12', 'ce-coach-05', 'ce-coach-16',
    ]);
    expect(getNextStrongerBot(EMPIRE_ROSTER, EMPIRE_COACHES[15])).toBeNull();
    expect(getNextStrongerBot(EMPIRE_ROSTER, BOTS[0])?.id).toBe('rex-1200');
  });

  it('returns null for a bot outside the roster', () => {
    expect(getNextStrongerBot(CHESSTER_ROSTER, EMPIRE_COACHES[0])).toBeNull();
  });
});

describe('gameTheme with bot.world', () => {
  it('prefers the bot world over its tier world', () => {
    const coach = EMPIRE_COACHES[0]; // beginner tier, Empire world
    const theme = gameTheme(coach);
    expect(theme.screenGradient).toBe(EMPIRE_COACH_WORLD.screenGradient);
    expect(theme.worldKey).toBe(EMPIRE_COACH_WORLD.key);
    expect(theme.deco).toEqual(EMPIRE_COACH_WORLD.deco);
    expect(theme.main).toBe(EMPIRE_COACH_WORLD.frame.main);
    expect(theme.screenGradient).not.toBe(TIER_WORLDS.beginner.screenGradient);
  });
});

describe('useBotRoster', () => {
  beforeEach(() => {
    orgState.slug = null;
  });

  it('returns the Empire roster on the chess-empire org', () => {
    orgState.slug = 'chess-empire';
    expect(renderHook(() => useBotRoster()).result.current).toBe(EMPIRE_ROSTER);
  });

  it('returns the Chesster roster with no org or another org', () => {
    expect(renderHook(() => useBotRoster()).result.current).toBe(CHESSTER_ROSTER);
    orgState.slug = 'other-school';
    expect(renderHook(() => useBotRoster()).result.current).toBe(CHESSTER_ROSTER);
  });
});
