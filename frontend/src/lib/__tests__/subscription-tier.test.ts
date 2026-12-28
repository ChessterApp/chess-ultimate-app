import { describe, it, expect, afterEach, vi, beforeEach } from 'vitest';

const getPersonalSubscription = vi.fn();
vi.mock('@/lib/personal-subscription', () => ({
  getPersonalSubscription: (...args: unknown[]) => getPersonalSubscription(...args),
}));

const getVerifiedMembersForUser = vi.fn();
vi.mock('@/lib/chess-empire-member', () => ({
  getVerifiedMembersForUser: (...args: unknown[]) => getVerifiedMembersForUser(...args),
}));

import { resetTierCache, resolveUserTier } from '../subscription-tier';

const NO_SUB = { active: false, plan: null, status: 'none', currentPeriodEnd: null };

describe('resolveUserTier', () => {
  const original = process.env.COACH_DEFAULT_TIER;

  beforeEach(() => {
    resetTierCache();
    getPersonalSubscription.mockReset();
    getPersonalSubscription.mockResolvedValue(NO_SUB);
    getVerifiedMembersForUser.mockReset();
    getVerifiedMembersForUser.mockResolvedValue([]);
  });

  afterEach(() => {
    if (original === undefined) delete process.env.COACH_DEFAULT_TIER;
    else process.env.COACH_DEFAULT_TIER = original;
  });

  it('defaults to free when COACH_DEFAULT_TIER is unset', async () => {
    delete process.env.COACH_DEFAULT_TIER;
    expect(await resolveUserTier('user_1')).toBe('free');
  });

  it('honors a valid COACH_DEFAULT_TIER override', async () => {
    process.env.COACH_DEFAULT_TIER = 'premium';
    expect(await resolveUserTier('user_1')).toBe('premium');
    process.env.COACH_DEFAULT_TIER = 'PRO';
    resetTierCache(); // a tier is kept for a minute
    expect(await resolveUserTier('user_1')).toBe('pro');
  });

  it('falls back to free for an invalid tier value', async () => {
    process.env.COACH_DEFAULT_TIER = 'enterprise';
    expect(await resolveUserTier('user_1')).toBe('free');
  });

  it('returns a valid tier for any user id', async () => {
    delete process.env.COACH_DEFAULT_TIER;
    const tier = await resolveUserTier('anyone');
    expect(['free', 'premium', 'pro']).toContain(tier);
  });

  it('gives an active vip subscription the pro tier', async () => {
    delete process.env.COACH_DEFAULT_TIER;
    getPersonalSubscription.mockResolvedValue({
      active: true, plan: 'vip', status: 'active', currentPeriodEnd: null,
    });
    expect(await resolveUserTier('user_vip')).toBe('pro');
    expect(getPersonalSubscription).toHaveBeenCalledWith('user_vip');
  });

  it('keeps non-vip active plans on the default tier', async () => {
    delete process.env.COACH_DEFAULT_TIER;
    for (const plan of ['manual', 'yearly', 'monthly', null]) {
      getPersonalSubscription.mockResolvedValue({
        active: true, plan, status: 'active', currentPeriodEnd: null,
      });
      expect(await resolveUserTier('user_paid')).toBe('free');
    }
  });

  it('ignores an inactive vip row', async () => {
    delete process.env.COACH_DEFAULT_TIER;
    getPersonalSubscription.mockResolvedValue({
      active: false, plan: null, status: 'canceled', currentPeriodEnd: null,
    });
    expect(await resolveUserTier('user_lapsed')).toBe('free');
  });

  it('falls back to free when the lookup throws', async () => {
    delete process.env.COACH_DEFAULT_TIER;
    getPersonalSubscription.mockRejectedValue(new Error('db down'));
    expect(await resolveUserTier('user_1')).toBe('free');
  });

  it('does not keep a tier resolved during a failed lookup', async () => {
    delete process.env.COACH_DEFAULT_TIER;
    vi.spyOn(console, 'error').mockImplementation(() => {});
    getPersonalSubscription.mockRejectedValueOnce(new Error('db down'));
    expect(await resolveUserTier('user_vip')).toBe('free');
    getPersonalSubscription.mockResolvedValue({
      active: true, plan: 'vip', status: 'active', currentPeriodEnd: null,
    });
    expect(await resolveUserTier('user_vip')).toBe('pro');
    expect(getPersonalSubscription).toHaveBeenCalledTimes(2);
  });

  it('a failed subscription lookup still honours the school link (CE coach stays pro)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    getPersonalSubscription.mockRejectedValue(new Error('db down'));
    getVerifiedMembersForUser.mockResolvedValue([
      { state: 'verified', source: 'chess_empire', role: 'coach' },
    ]);
    expect(await resolveUserTier('user_coach')).toBe('pro');
  });
});

describe('resolveUserTier keeps a tier for a minute (20.11: a round trip on every step of a voice turn)', () => {
  it('asks Supabase once for the same user within the minute', async () => {
    resetTierCache();
    getPersonalSubscription.mockReset();
    getPersonalSubscription.mockResolvedValue(NO_SUB);
    await resolveUserTier('user_cached');
    await resolveUserTier('user_cached');
    await resolveUserTier('user_cached');
    expect(getPersonalSubscription).toHaveBeenCalledTimes(1);
  });
});

describe('resolveUserTier — Chess Empire school plan', () => {
  const CE_STUDENT = { state: 'verified', source: 'chess_empire', relationship: 'self' };
  const ONLINE_TRIAL = { state: 'verified', source: 'online', relationship: 'self' };

  beforeEach(() => {
    delete process.env.COACH_DEFAULT_TIER;
    resetTierCache();
    getPersonalSubscription.mockReset();
    getPersonalSubscription.mockResolvedValue(NO_SUB);
    getVerifiedMembersForUser.mockReset();
  });

  it('gives an active CE branch student the school tier', async () => {
    getVerifiedMembersForUser.mockResolvedValue([CE_STUDENT]);
    expect(await resolveUserTier('user_ce')).toBe('school');
    expect(getVerifiedMembersForUser).toHaveBeenCalledWith('user_ce');
  });

  it('VIP wins over school', async () => {
    getVerifiedMembersForUser.mockResolvedValue([CE_STUDENT]);
    getPersonalSubscription.mockResolvedValue({
      active: true, plan: 'vip', status: 'active', currentPeriodEnd: null,
    });
    expect(await resolveUserTier('user_ce_vip')).toBe('pro');
  });


  it('leaves users with no CE link (or only an online trial) unchanged', async () => {
    getVerifiedMembersForUser.mockResolvedValue([]);
    expect(await resolveUserTier('user_none')).toBe('free');
    getVerifiedMembersForUser.mockResolvedValue([ONLINE_TRIAL]);
    expect(await resolveUserTier('user_online')).toBe('free');
    process.env.COACH_DEFAULT_TIER = 'premium';
    resetTierCache();
    expect(await resolveUserTier('user_none')).toBe('premium');
  });

  it('a frozen student (no verified link) is not on the school plan', async () => {
    getVerifiedMembersForUser.mockResolvedValue([]);
    expect(await resolveUserTier('user_frozen')).toBe('free');
  });

  it('a failed link lookup keeps the default tier', async () => {
    getVerifiedMembersForUser.mockRejectedValue(new Error('db down'));
    expect(await resolveUserTier('user_ce')).toBe('free');
  });

  it('school is never accepted as COACH_DEFAULT_TIER', async () => {
    process.env.COACH_DEFAULT_TIER = 'school';
    getVerifiedMembersForUser.mockResolvedValue([]);
    expect(await resolveUserTier('user_none')).toBe('free');
  });
});

describe('resolveUserTier — Chess Empire coaches are unlimited', () => {
  const CE_COACH = { state: 'verified', source: 'chess_empire', role: 'coach', relationship: 'self' };
  const CE_STUDENT = { state: 'verified', source: 'chess_empire', role: 'student', relationship: 'self' };
  const ONLINE_COACH = { state: 'verified', source: 'online', role: 'coach', relationship: 'self' };

  beforeEach(() => {
    delete process.env.COACH_DEFAULT_TIER;
    resetTierCache();
    getPersonalSubscription.mockReset();
    getPersonalSubscription.mockResolvedValue(NO_SUB);
    getVerifiedMembersForUser.mockReset();
  });

  it('a CE coach with no plan gets pro, not school', async () => {
    getVerifiedMembersForUser.mockResolvedValue([CE_COACH]);
    expect(await resolveUserTier('user_coach')).toBe('pro');
  });

  it('a CE coach on a manual (or any non-vip) plan still gets pro', async () => {
    getVerifiedMembersForUser.mockResolvedValue([CE_COACH]);
    for (const plan of ['manual', 'monthly', 'vip']) {
      resetTierCache();
      getPersonalSubscription.mockResolvedValue({
        active: true, plan, status: 'active', currentPeriodEnd: null,
      });
      expect(await resolveUserTier('user_coach_paid')).toBe('pro');
    }
  });

  it('a coach row beside a student row (family account) gets pro', async () => {
    getVerifiedMembersForUser.mockResolvedValue([CE_STUDENT, CE_COACH]);
    expect(await resolveUserTier('user_family_coach')).toBe('pro');
  });

  it('an online-trial coach row or a frozen coach (no verified link) is not unlimited', async () => {
    getVerifiedMembersForUser.mockResolvedValue([ONLINE_COACH]);
    expect(await resolveUserTier('user_online_coach')).toBe('free');
    resetTierCache();
    getVerifiedMembersForUser.mockResolvedValue([]);
    expect(await resolveUserTier('user_frozen_coach')).toBe('free');
  });
});

describe('resolveUserTier — paid Chess Empire students get school_plus', () => {
  const CE_STUDENT = { state: 'verified', source: 'chess_empire', role: 'student', relationship: 'self' };
  const CE_COACH = { state: 'verified', source: 'chess_empire', role: 'coach', relationship: 'self' };
  const ONLINE_STUDENT = { state: 'verified', source: 'online', role: 'student', relationship: 'self' };
  const plan = (p: string) => ({ active: true, plan: p, status: 'active', currentPeriodEnd: null });

  beforeEach(() => {
    delete process.env.COACH_DEFAULT_TIER;
    resetTierCache();
    getPersonalSubscription.mockReset();
    getPersonalSubscription.mockResolvedValue(NO_SUB);
    getVerifiedMembersForUser.mockReset();
    getVerifiedMembersForUser.mockResolvedValue([]);
  });

  it('a CE student on a yearly (or any non-vip) plan gets school_plus', async () => {
    getVerifiedMembersForUser.mockResolvedValue([CE_STUDENT]);
    for (const p of ['yearly', 'monthly', 'manual']) {
      resetTierCache();
      getPersonalSubscription.mockResolvedValue(plan(p));
      expect(await resolveUserTier('user_ce_paid')).toBe('school_plus');
    }
  });

  it('a CE student on vip gets pro', async () => {
    getVerifiedMembersForUser.mockResolvedValue([CE_STUDENT]);
    getPersonalSubscription.mockResolvedValue(plan('vip'));
    expect(await resolveUserTier('user_ce_vip')).toBe('pro');
  });

  it('a CE coach on a yearly plan gets pro', async () => {
    getVerifiedMembersForUser.mockResolvedValue([CE_COACH]);
    getPersonalSubscription.mockResolvedValue(plan('yearly'));
    expect(await resolveUserTier('user_coach_yearly')).toBe('pro');
  });

  it('a yearly plan without a CE link (or with only an online trial) keeps the default tier', async () => {
    getPersonalSubscription.mockResolvedValue(plan('yearly'));
    expect(await resolveUserTier('user_paid')).toBe('free');
    resetTierCache();
    getVerifiedMembersForUser.mockResolvedValue([ONLINE_STUDENT]);
    expect(await resolveUserTier('user_paid_online')).toBe('free');
  });

  it('a CE student without a plan stays on school', async () => {
    getVerifiedMembersForUser.mockResolvedValue([CE_STUDENT]);
    expect(await resolveUserTier('user_ce')).toBe('school');
  });

  it('school_plus is never accepted as COACH_DEFAULT_TIER', async () => {
    process.env.COACH_DEFAULT_TIER = 'school_plus';
    expect(await resolveUserTier('user_none')).toBe('free');
  });
});
