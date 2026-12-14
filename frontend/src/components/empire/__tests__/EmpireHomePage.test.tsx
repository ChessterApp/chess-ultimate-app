/**
 * @vitest-environment jsdom
 *
 * Tests for the three-state EmpireHomePage. Verifies the greeting sources
 * from the injected `studentDisplayName` and that no Clerk/email fallback
 * ever leaks in when the name is null. Verified state renders the V1
 * Player Card dark-slate hero.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import React from 'react';
import { cleanup } from '@testing-library/react';
import { renderIntl, tr } from './intl';

vi.mock('../PendingConfirmBanner', () => ({
  __esModule: true,
  default: ({ displayName }: { displayName: string }) => (
    <div data-testid="pending-banner" data-name={displayName} />
  ),
}));

import EmpireHomePage from '../EmpireHomePage';
import type { CEStudentProfile } from '@/lib/chess-empire-client';
import type { InAppProgress } from '@/lib/in-app-progress';

const emptyRank = {
  branch_rank: null,
  school_rank: null,
  branch_size: null,
  school_size: null,
};

const aliProfile: CEStudentProfile = {
  id: 'stu-vasco',
  first_name: 'Ali',
  last_name: 'M.',
  branch_id: 'br-1',
  status: 'active',
  date_of_birth: null,
  branch_name: 'Gagarin Park',
  coach_name: 'Vasily Mikhaylovich',
  razryad: '3rd',
  current_rating: 856,
  current_league: 'A',
  league_tier: 'gold',
  current_level: 7,
  current_lesson: 94,
  total_lessons: 120,
};

afterEach(() => {
  cleanup();
});

describe('EmpireHomePage — verified state', () => {
  it('renders greeting "Welcome back, Ali" for the Vasco fixture', () => {
    const ui = React.createElement(EmpireHomePage, {
      state: 'verified',
      studentDisplayName: 'Ali',
      profile: aliProfile,
      ratings: [
        { date: '2026-05-01', rating: 800 },
        { date: '2026-06-01', rating: 856 },
      ],
      rank: { ...emptyRank, school_rank: 1, school_size: 85 },
    });
    const { getByTestId } = renderIntl(ui);
    const greeting = getByTestId('empire-home-greeting');
    expect(greeting.textContent).toBe(tr('empire')('welcomeBackNamed', { name: 'Ali' }));
    expect(greeting.textContent).toContain('Ali');
  });

  it('renders name-less greeting when studentDisplayName is null', () => {
    const ui = React.createElement(EmpireHomePage, {
      state: 'verified',
      studentDisplayName: null,
      profile: aliProfile,
      ratings: [],
      rank: emptyRank,
    });
    const { getByTestId } = renderIntl(ui);
    const greeting = getByTestId('empire-home-greeting');
    expect(greeting.textContent).toBe(tr('empire')('welcomeBack'));
  });

  it('never leaks profile.first_name as a fallback greeting name', () => {
    const ui = React.createElement(EmpireHomePage, {
      state: 'verified',
      studentDisplayName: null,
      profile: {
        ...aliProfile,
        first_name: 'ShouldNotAppearInGreeting',
        last_name: 'ShouldNotAppearInGreeting',
      },
      ratings: [],
      rank: emptyRank,
    });
    const { getByTestId } = renderIntl(ui);
    const greeting = getByTestId('empire-home-greeting');
    expect(greeting.textContent).toBe(tr('empire')('welcomeBack'));
    expect(greeting.textContent).not.toContain('ShouldNotAppearInGreeting');
  });

  it('renders V1 hero, stat pills, progress, next lesson, and achievements sections', () => {
    const ui = React.createElement(EmpireHomePage, {
      state: 'verified',
      studentDisplayName: 'Ali',
      profile: aliProfile,
      ratings: [
        { date: '2026-04-01', rating: 700 },
        { date: '2026-05-01', rating: 800 },
        { date: '2026-06-01', rating: 856 },
      ],
      rank: { branch_rank: null, school_rank: 1, branch_size: null, school_size: 85 },
    });
    const { getByTestId, queryByTestId } = renderIntl(ui);
    expect(getByTestId('empire-home')).toBeTruthy();
    expect(getByTestId('empire-hero')).toBeTruthy();
    const avatarInitial = getByTestId('empire-avatar');
    expect(avatarInitial.tagName).toBe('DIV');
    expect(avatarInitial.textContent).toBe('A');
    expect(getByTestId('empire-razryad-chip').textContent).toBe('3rd');
    expect(getByTestId('empire-coach-chip').textContent).toContain(
      'Vasily Mikhaylovich',
    );
    expect(getByTestId('empire-branch-chip').textContent).toContain('Gagarin Park');
    expect(getByTestId('empire-rating-value').textContent).toBe('856');
    // Hero no longer renders the delta pill or sparkline (Option 2 twin columns).
    expect(queryByTestId('empire-rating-delta')).toBeNull();
    expect(queryByTestId('empire-hero-sparkline')).toBeNull();
    // League comes straight from the API (`student_current_ratings`).
    expect(getByTestId('empire-league-value').textContent).toContain('A');
    expect(getByTestId('empire-school-rank').textContent).toBe('#1');
    expect(getByTestId('empire-progress-level').textContent).toBe('7');
    expect(getByTestId('empire-progress-current').textContent).toBe('94');
    expect(getByTestId('empire-progress-bar')).toBeTruthy();
    expect(getByTestId('empire-trend-chart')).toBeTruthy();
    expect(getByTestId('empire-next-lesson')).toBeTruthy();
    expect(getByTestId('empire-achievements')).toBeTruthy();
    expect(queryByTestId('empire-achievements-grid')).toBeNull();
    expect(queryByTestId('empire-continue-cta')).toBeNull();
    expect(queryByTestId('empire-trend-empty')).toBeNull();
  });

  it('mounts the tournament CTA banner between the hero and the stat pills', () => {
    const ui = React.createElement(EmpireHomePage, {
      state: 'verified',
      studentDisplayName: 'Ali',
      profile: aliProfile,
      ratings: [],
      rank: emptyRank,
    });
    const { getByTestId } = renderIntl(ui);
    const hero = getByTestId('empire-hero');
    const banner = getByTestId('empire-tournament-cta');
    expect(banner).toBeTruthy();
    expect(banner.getAttribute('href')).toBe('/tournaments');
    // Sits after the hero in document order.
    expect(
      hero.compareDocumentPosition(banner) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('mounts the games CTA banner directly after the tournament banner', () => {
    const ui = React.createElement(EmpireHomePage, {
      state: 'verified',
      studentDisplayName: 'Ali',
      profile: aliProfile,
      ratings: [],
      rank: emptyRank,
    });
    const { getByTestId } = renderIntl(ui);
    const tournament = getByTestId('empire-tournament-cta');
    const games = getByTestId('empire-games-cta');
    expect(games).toBeTruthy();
    expect(games.getAttribute('href')).toBe('/games');
    // Sits after the tournament banner in document order.
    expect(
      tournament.compareDocumentPosition(games) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('renders the CE photo_url as the hero avatar when present', () => {
    const photoUrl =
      'https://papgcizhfkngubwofjuo.supabase.co/storage/v1/object/public/student-photos/students/stu-vasco_1766294728627.jpg';
    const ui = React.createElement(EmpireHomePage, {
      state: 'verified',
      studentDisplayName: 'Ali',
      profile: { ...aliProfile, photo_url: photoUrl },
      ratings: [],
      rank: emptyRank,
    });
    const { getByTestId } = renderIntl(ui);
    const avatar = getByTestId('empire-avatar');
    expect(avatar.tagName).toBe('IMG');
    expect(avatar.getAttribute('src')).toBe(photoUrl);
    expect(avatar.getAttribute('alt')).toBe('Ali');
  });

  it('falls back to the initial when profile.photo_url is null', () => {
    const ui = React.createElement(EmpireHomePage, {
      state: 'verified',
      studentDisplayName: 'Ali',
      profile: { ...aliProfile, photo_url: null },
      ratings: [],
      rank: emptyRank,
    });
    const { getByTestId } = renderIntl(ui);
    const avatar = getByTestId('empire-avatar');
    expect(avatar.tagName).toBe('DIV');
    expect(avatar.textContent).toBe('A');
  });

  it('uses the dark-slate palette in the hero (no Chesster purple/blue)', () => {
    const ui = React.createElement(EmpireHomePage, {
      state: 'verified',
      studentDisplayName: 'Ali',
      profile: aliProfile,
      ratings: [],
      rank: emptyRank,
    });
    const { getByTestId } = renderIntl(ui);
    const hero = getByTestId('empire-hero');
    const cls = hero.className;
    expect(cls).toContain('from-slate-900');
    expect(cls).toContain('to-slate-700');
    expect(cls).not.toMatch(/purple|brand|indigo|blue/);
  });

  it('shows an empty rating-trend state when there is no history', () => {
    const ui = React.createElement(EmpireHomePage, {
      state: 'verified',
      studentDisplayName: 'Ali',
      profile: aliProfile,
      ratings: [],
      rank: emptyRank,
    });
    const { getByTestId, queryByTestId } = renderIntl(ui);
    expect(getByTestId('empire-trend-empty')).toBeTruthy();
    expect(queryByTestId('empire-trend-chart')).toBeNull();
  });

  it('renders 8 level segments with the current segment highlighted', () => {
    const ui = React.createElement(EmpireHomePage, {
      state: 'verified',
      studentDisplayName: 'Ali',
      profile: { ...aliProfile, current_level: 4, current_lesson: 47, total_lessons: 120 },
      ratings: [],
      rank: emptyRank,
    });
    const { getByTestId } = renderIntl(ui);
    for (let i = 1; i <= 8; i++) {
      expect(getByTestId(`empire-progress-segment-${i}`)).toBeTruthy();
    }
    expect(getByTestId('empire-progress-segment-current')).toBeTruthy();
    const seg4 = getByTestId('empire-progress-segment-4');
    expect(seg4.querySelector('[data-testid="empire-progress-segment-current"]')).toBeTruthy();
    expect(seg4.getAttribute('title')).toBe(tr('empire')('journeyStepTitle', { level: 4, total: 15 }));
  });

  it('derives current level from current_lesson when profile.current_level is missing', () => {
    const ui = React.createElement(EmpireHomePage, {
      state: 'verified',
      studentDisplayName: 'Ali',
      profile: { ...aliProfile, current_level: undefined, current_lesson: 47, total_lessons: 120 },
      ratings: [],
      rank: emptyRank,
    });
    const { getByTestId } = renderIntl(ui);
    const seg4 = getByTestId('empire-progress-segment-4');
    expect(seg4.querySelector('[data-testid="empire-progress-segment-current"]')).toBeTruthy();
  });

  it('renders live Survivor and Bot Slayer card subtitles when data is present', () => {
    const ui = React.createElement(EmpireHomePage, {
      state: 'verified',
      studentDisplayName: 'Ali',
      profile: aliProfile,
      ratings: [],
      rank: emptyRank,
      bestSurvivalScore: 62,
      bestDefeatedBot: { name: 'Titan', rating: 2100 },
    });
    const { getByTestId } = renderIntl(ui);
    expect(getByTestId('empire-card-survivor-value').textContent).toBe('62');
    expect(getByTestId('empire-card-bot-slayer-value').textContent).toBe(
      'Titan · 2100',
    );
  });

  it('renders "—" in both cards when there is no survival/bot data', () => {
    const ui = React.createElement(EmpireHomePage, {
      state: 'verified',
      studentDisplayName: 'Ali',
      profile: aliProfile,
      ratings: [],
      rank: emptyRank,
      bestSurvivalScore: null,
      bestDefeatedBot: null,
    });
    const { getByTestId } = renderIntl(ui);
    expect(getByTestId('empire-card-survivor-value').textContent).toBe('—');
    expect(getByTestId('empire-card-bot-slayer-value').textContent).toBe('—');
  });

  it('defaults the highlight cards to "—" when props are omitted', () => {
    const ui = React.createElement(EmpireHomePage, {
      state: 'verified',
      studentDisplayName: 'Ali',
      profile: aliProfile,
      ratings: [],
      rank: emptyRank,
    });
    const { getByTestId } = renderIntl(ui);
    expect(getByTestId('empire-card-survivor-value').textContent).toBe('—');
    expect(getByTestId('empire-card-bot-slayer-value').textContent).toBe('—');
  });

  it('renders the rating trend section after achievements as the last card', () => {
    const ui = React.createElement(EmpireHomePage, {
      state: 'verified',
      studentDisplayName: 'Ali',
      profile: aliProfile,
      ratings: [
        { date: '2026-05-01', rating: 800 },
        { date: '2026-06-01', rating: 856 },
      ],
      rank: emptyRank,
    });
    const { getByTestId } = renderIntl(ui);
    const achievements = getByTestId('empire-achievements');
    const trend = getByTestId('empire-rating-trend');
    expect(
      achievements.compareDocumentPosition(trend) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('no longer renders the placeholder achievements grid/empty or continue CTA', () => {
    const ui = React.createElement(EmpireHomePage, {
      state: 'verified',
      studentDisplayName: 'Ali',
      profile: aliProfile,
      ratings: [],
      rank: emptyRank,
    });
    const { getByTestId, queryByTestId } = renderIntl(ui);
    // The live highlight cards remain…
    expect(getByTestId('empire-highlight-cards')).toBeTruthy();
    expect(getByTestId('empire-card-survivor')).toBeTruthy();
    expect(getByTestId('empire-card-bot-slayer')).toBeTruthy();
    // …but the API-fed placeholder grid, its empty state, and the CTA are gone.
    expect(queryByTestId('empire-achievements-grid')).toBeNull();
    expect(queryByTestId('empire-achievements-empty')).toBeNull();
    expect(queryByTestId('empire-continue-cta')).toBeNull();
  });
});

describe('EmpireHomePage — hero league column', () => {
  it('renders the league letter from profile.current_league', () => {
    const ui = React.createElement(EmpireHomePage, {
      state: 'verified',
      studentDisplayName: 'Ali',
      profile: { ...aliProfile, current_league: 'A' },
      ratings: [{ date: '2026-06-01', rating: 856 }],
      rank: emptyRank,
    });
    const { getByTestId } = renderIntl(ui);
    expect(getByTestId('empire-league-value').textContent).toBe('A');
  });

  it('normalizes the stored "League B" form to the bare letter', () => {
    const ui = React.createElement(EmpireHomePage, {
      state: 'verified',
      studentDisplayName: 'Ali',
      profile: { ...aliProfile, current_league: 'League B' },
      ratings: [{ date: '2026-06-01', rating: 856 }],
      rank: emptyRank,
    });
    const { getByTestId } = renderIntl(ui);
    expect(getByTestId('empire-league-value').textContent).toBe('B');
  });

  it('never guesses a league from the rating — shows "—" when the API has none', () => {
    const ui = React.createElement(EmpireHomePage, {
      state: 'verified',
      studentDisplayName: 'Ali',
      profile: { ...aliProfile, current_league: null },
      ratings: [{ date: '2026-06-01', rating: 1500 }],
      rank: emptyRank,
    });
    const { getByTestId } = renderIntl(ui);
    // Leagues are promotion-event driven in CE — a rating-derived guess can
    // be wrong (e.g. 856 is League A after a promotion), so render "—".
    expect(getByTestId('empire-league-value').textContent).toBe('—');
  });

  it('shows "—" when both current_league and rating are missing', () => {
    const ui = React.createElement(EmpireHomePage, {
      state: 'verified',
      studentDisplayName: 'Ali',
      profile: { ...aliProfile, current_league: null, current_rating: null },
      ratings: [],
      rank: emptyRank,
    });
    const { getByTestId } = renderIntl(ui);
    expect(getByTestId('empire-league-value').textContent).toBe('—');
  });
});

describe('EmpireHomePage — pending_confirm state', () => {
  it('renders PendingConfirmBanner with the display name', () => {
    const ui = React.createElement(EmpireHomePage, {
      state: 'pending_confirm',
      studentDisplayName: 'Ali',
    });
    const { getByTestId } = renderIntl(ui);
    const banner = getByTestId('pending-banner');
    expect(banner.getAttribute('data-name')).toBe('Ali');
  });

  it('degrades to no_link copy when studentDisplayName is null', () => {
    const ui = React.createElement(EmpireHomePage, {
      state: 'pending_confirm',
      studentDisplayName: null,
    });
    const { queryByTestId } = renderIntl(ui);
    expect(queryByTestId('pending-banner')).toBeNull();
    expect(queryByTestId('empire-home-nolink')).toBeTruthy();
  });
});

describe('EmpireHomePage — no_link state', () => {
  it('renders the name-less "getting your profile ready" copy', () => {
    const ui = React.createElement(EmpireHomePage, {
      state: 'no_link',
      studentDisplayName: null,
    });
    const { getByTestId, queryByTestId } = renderIntl(ui);
    expect(getByTestId('empire-home-nolink')).toBeTruthy();
    expect(queryByTestId('empire-hero')).toBeNull();
    expect(queryByTestId('pending-banner')).toBeNull();
  });
});

describe('EmpireHomePage — tournament CTA is always present', () => {
  // The tournament CTA must never depend on tournament data and must be shown
  // for every state a chess-empire student can land in on the home page.
  it('renders the CTA in the verified state', () => {
    const ui = React.createElement(EmpireHomePage, {
      state: 'verified',
      studentDisplayName: 'Ali',
      profile: aliProfile,
      ratings: [],
      rank: emptyRank,
    });
    const { getByTestId } = renderIntl(ui);
    expect(getByTestId('empire-tournament-cta').getAttribute('href')).toBe(
      '/tournaments',
    );
  });

  it('renders the CTA in the pending_confirm state', () => {
    const ui = React.createElement(EmpireHomePage, {
      state: 'pending_confirm',
      studentDisplayName: 'Ali',
    });
    const { getByTestId } = renderIntl(ui);
    expect(getByTestId('empire-tournament-cta').getAttribute('href')).toBe(
      '/tournaments',
    );
  });

  it('renders the CTA on the name-less pending_confirm screen', () => {
    const ui = React.createElement(EmpireHomePage, {
      state: 'pending_confirm',
      studentDisplayName: null,
    });
    const { getByTestId } = renderIntl(ui);
    expect(getByTestId('empire-tournament-cta').getAttribute('href')).toBe(
      '/tournaments',
    );
  });

  it('renders the CTA in the no_link state', () => {
    const ui = React.createElement(EmpireHomePage, {
      state: 'no_link',
      studentDisplayName: null,
    });
    const { getByTestId } = renderIntl(ui);
    expect(getByTestId('empire-tournament-cta').getAttribute('href')).toBe(
      '/tournaments',
    );
  });
});

describe('EmpireHomePage — legion standing widget (§9.2)', () => {
  const baseStanding = {
    legion: { id: 'leg-1', name: 'Snow Leopards', totem: '🐆', crest_url: null },
    points: 487,
    top_n_wins: 20,
    place: 2,
    gap_to_first: 25,
    gap_to_above: 25,
    member_count: 8,
  };

  it('renders the legion standing widget and the Top-N proximity line when scored', () => {
    const ui = React.createElement(EmpireHomePage, {
      state: 'verified',
      studentDisplayName: 'Ali',
      profile: aliProfile,
      ratings: [],
      rank: emptyRank,
      legionStanding: baseStanding,
      topNProximity: {
        legion_id: 'leg-1',
        place: 6,
        in_top_n: false,
        points_to_top_n: 7,
        season_points: 40,
      },
      topN: 5,
    });
    const { getByTestId } = renderIntl(ui);
    const widget = getByTestId('empire-legion-standing');
    expect(widget.textContent).toContain('Snow Leopards');
    expect(widget.textContent).toContain('487');
    // gap-to-next uses gapToNext with the points behind the legion above.
    expect(widget.textContent).toContain(tr('gamification')('legion.gapToNext', { points: 25 }));
    const proximity = getByTestId('empire-topn-proximity');
    expect(proximity.textContent).toContain(tr('gamification')('legion.toTopN', { n: 5, points: 7 }));
  });

  it('shows the in-Top-N copy when the caller is already in the cut', () => {
    const ui = React.createElement(EmpireHomePage, {
      state: 'verified',
      studentDisplayName: 'Ali',
      profile: aliProfile,
      ratings: [],
      rank: emptyRank,
      legionStanding: { ...baseStanding, place: 1, gap_to_above: 0 },
      topNProximity: {
        legion_id: 'leg-1',
        place: 1,
        in_top_n: true,
        points_to_top_n: 0,
        season_points: 120,
      },
      topN: 5,
    });
    const { getByTestId } = renderIntl(ui);
    expect(getByTestId('empire-topn-proximity').textContent).toContain(tr('gamification')('legion.inTopN', { n: 5 }));
  });

  it('omits the widget entirely when there is no legion standing', () => {
    const ui = React.createElement(EmpireHomePage, {
      state: 'verified',
      studentDisplayName: 'Ali',
      profile: aliProfile,
      ratings: [],
      rank: emptyRank,
    });
    const { queryByTestId } = renderIntl(ui);
    expect(queryByTestId('empire-legion-standing')).toBeNull();
  });
});

describe('EmpireHomePage — in-app progress (Online branch)', () => {
  const levels = [
    { level: 1, title: 'Chess Basics', completed: 30, total: 30 },
    { level: 2, title: 'Checkmate Patterns', completed: 25, total: 25 },
    { level: 3, title: 'Chess Tactics', completed: 30, total: 30 },
    { level: 4, title: 'Advanced Tactics', completed: 24, total: 24 },
    { level: 5, title: 'Mate in 3 Moves', completed: 6, total: 37 },
    { level: 6, title: 'Winning the Queen', completed: 0, total: 20 },
    { level: 7, title: 'Pins & Endgames', completed: 0, total: 20 },
  ];
  const onlineProfile = { ...aliProfile, branch_name: 'Online', current_level: 1, current_lesson: 1 };

  function renderInApp(inAppProgress: InAppProgress) {
    return renderIntl(
      React.createElement(EmpireHomePage, {
        state: 'verified',
        studentDisplayName: 'Aizhan',
        profile: onlineProfile,
        ratings: [],
        rank: emptyRank,
        inAppProgress,
      }),
    );
  }

  it('shows the in-app level, X / Y within the level, one segment per course and the next-level copy', () => {
    const { getByTestId, queryByTestId } = renderInApp({
      currentLevel: 5,
      levels,
      completedLessons: 115,
      totalLessons: 186,
    });
    expect(getByTestId('empire-progress-level').textContent).toBe('5');
    expect(getByTestId('empire-progress-current').textContent).toBe('6');
    expect(getByTestId('empire-progress-total').textContent).toBe(' / 37');
    for (let i = 1; i <= 7; i++) {
      expect(getByTestId(`empire-progress-segment-${i}`)).toBeTruthy();
    }
    expect(queryByTestId('empire-progress-segment-8')).toBeNull();
    const seg5 = getByTestId('empire-progress-segment-5');
    expect(seg5.querySelector('[data-testid="empire-progress-segment-current"]')).toBeTruthy();
    expect(seg5.getAttribute('title')).toBe('Mate in 3 Moves · 6 / 37');
    expect(getByTestId('empire-progress-segment-fill-4').style.width).toBe('100%');
    expect(getByTestId('empire-progress-segment-fill-6').style.width).toBe('0%');
    expect(getByTestId('empire-progress-bar').getAttribute('aria-valuenow')).toBe('62');
    const card = getByTestId('empire-progress').textContent ?? '';
    expect(card).toContain(tr('empire')('lessonsUntilNextLevel', { count: 31, nextLevel: 6 }));
    expect(card).not.toContain(tr('empire')('lessonsRemaining', { count: 119 }));
  });

  it('final level → lessons left in it; all done → complete copy', () => {
    const last = levels.map((l) => ({ ...l, completed: l.total }));
    last[6] = { ...last[6], completed: 15 };
    const { getByTestId, unmount } = renderInApp({
      currentLevel: 7,
      levels: last,
      completedLessons: 0,
      totalLessons: 0,
    });
    expect(getByTestId('empire-progress').textContent).toContain(
      tr('empire')('lessonsLeftInFinalLevel', { count: 5 }),
    );
    unmount();

    const done = levels.map((l) => ({ ...l, completed: l.total }));
    const r = renderInApp({ currentLevel: 7, levels: done, completedLessons: 186, totalLessons: 186 });
    expect(r.getByTestId('empire-progress').textContent).toContain(tr('empire')('allLevelsComplete'));
  });

  it('without inAppProgress the CE card renders exactly as before', () => {
    const { getByTestId } = renderIntl(
      React.createElement(EmpireHomePage, {
        state: 'verified',
        studentDisplayName: 'Ali',
        profile: aliProfile,
        ratings: [],
        rank: emptyRank,
        inAppProgress: null,
      }),
    );
    expect(getByTestId('empire-progress-level').textContent).toBe('7');
    expect(getByTestId('empire-progress-current').textContent).toBe('94');
    expect(getByTestId('empire-progress-total').textContent).toBe(' / 120');
    expect(getByTestId('empire-progress-segment-8')).toBeTruthy();
    expect(getByTestId('empire-progress').textContent).toContain(
      tr('empire')('lessonsUntilNextLevel', { count: 11, nextLevel: 8 }),
    );
  });
});
