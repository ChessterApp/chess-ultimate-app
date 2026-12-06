// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import en from '../../../../messages/en.json';
import { buildProfile, type GamificationProfile } from '@/lib/gamification/profile';
import { DEFAULT_CONFIG } from '@/lib/gamification/economy';

const requested: string[] = [];
const openUserProfile = vi.fn();
let profile: Pick<GamificationProfile, 'linked'> = { linked: false };

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@clerk/nextjs', () => ({
  useUser: () => ({
    isLoaded: true,
    user: { id: 'user_1', firstName: 'E2E', imageUrl: '', emailAddresses: [{ emailAddress: 'e2e@x.io' }] },
  }),
  useClerk: () => ({ signOut: vi.fn(), openUserProfile }),
}));
vi.mock('@/lib/cache/useCachedQuery', () => ({
  useQueryDef: (def: { key: string } | null) => {
    if (def) requested.push(def.key);
    const data = def?.key === 'gamification/profile' ? profile : undefined;
    return { data, isLoading: false };
  },
}));
vi.mock('@/components/gamification/Avatar', () => ({ Avatar: () => null }));
vi.mock('@/components/gamification/CelebrationController', () => ({ CelebrationController: () => null }));
vi.mock('@/components/gamification/StreakBanner', () => ({ StreakBanner: () => null }));
vi.mock('@/components/gamification/XPDisplay', () => ({ XPDisplay: () => null }));
vi.mock('@/components/IdlePrefetch', () => ({ default: () => null }));
vi.mock('../FamilySection', () => ({ default: () => null }));

import ProfilePage from '../page';

const renderPage = () =>
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <ProfilePage />
    </NextIntlClientProvider>,
  );

beforeEach(() => {
  requested.length = 0;
});
afterEach(cleanup);

describe('profile inventory fetch', () => {
  it('is skipped for an unlinked user (the route 400s without an org)', () => {
    profile = { linked: false };
    renderPage();
    expect(requested).toContain('gamification/profile');
    expect(requested).not.toContain('gamification/inventory');
  });

  it('runs once the profile is linked', () => {
    profile = buildProfile('student_1', null, null, [], DEFAULT_CONFIG);
    renderPage();
    expect(requested).toContain('gamification/inventory');
  });
});

describe('profile account settings', () => {
  it("opens Clerk's account modal instead of linking to a missing route", () => {
    profile = { linked: false };
    renderPage();
    const entry = screen.getByRole('button', { name: new RegExp(en.profile.accountSettings) });
    fireEvent.click(entry);
    expect(openUserProfile).toHaveBeenCalledTimes(1);
    expect(document.querySelector('a[href="/user-profile"]')).toBeNull();
  });
});
