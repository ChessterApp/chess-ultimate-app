/** @vitest-environment jsdom */
import { describe, it, expect, vi } from 'vitest';
import React, { act } from 'react';
import { renderToString } from 'react-dom/server';
import { hydrateRoot } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import en from '../../../../messages/en.json';

const clerk = vi.hoisted(() => ({
  isLoaded: false,
  user: null as null | Record<string, unknown>,
}));

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@clerk/nextjs', () => ({
  useUser: () => clerk,
  useClerk: () => ({ signOut: vi.fn(), openUserProfile: vi.fn() }),
}));
vi.mock('@/lib/cache/useCachedQuery', () => ({
  useQueryDef: () => ({ data: undefined, isLoading: false }),
}));
vi.mock('@/components/gamification/Avatar', () => ({ Avatar: () => null }));
vi.mock('@/components/gamification/CelebrationController', () => ({ CelebrationController: () => null }));
vi.mock('@/components/gamification/StreakBanner', () => ({ StreakBanner: () => null }));
vi.mock('@/components/gamification/XPDisplay', () => ({ XPDisplay: () => null }));
vi.mock('@/components/IdlePrefetch', () => ({ default: () => null }));
vi.mock('../FamilySection', () => ({ default: () => null }));
vi.mock('../LanguageRow', () => ({ default: () => null }));

import ProfilePage from '../page';

const tree = () => (
  <NextIntlClientProvider locale="en" messages={en}>
    <ProfilePage />
  </NextIntlClientProvider>
);

// The server renders the skeleton (Clerk is not loaded there). On a slow load
// Clerk can finish before this page hydrates; hydration must still render the
// skeleton, not the profile (React #418, seen on the deploy smoke gate).
describe('ProfilePage hydration', () => {
  it('does not mismatch when Clerk is already loaded at hydration', async () => {
    Object.assign(clerk, { isLoaded: false, user: null });
    const container = document.createElement('div');
    container.innerHTML = renderToString(tree());
    expect(container.textContent).not.toContain('E2E');

    Object.assign(clerk, {
      isLoaded: true,
      user: { id: 'user_1', firstName: 'E2E', imageUrl: '', emailAddresses: [{ emailAddress: 'e2e@x.io' }] },
    });
    const errors: unknown[] = [];
    await act(async () => {
      hydrateRoot(container, tree(), { onRecoverableError: (e) => errors.push(e) });
    });
    expect(errors).toEqual([]);
    expect(container.textContent).toContain('E2E');
  });
});
