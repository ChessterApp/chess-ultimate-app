/**
 * Bare `/upgrade` used to be a bare Next 404. It now resolves to the existing
 * plan surface: paused members are sent to their pause page, everyone else
 * gets UpgradeContent's generic `plans` audience. All three plan pages send a
 * user who already has an active personal plan home instead.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const authMock = vi.fn();
const resolveAccessPolicyMock = vi.fn();
// personalSubActiveOrFalse: false on a failed lookup, like the real helper.
const subActiveMock = vi.fn();
const redirectMock = vi.fn((url: string) => {
  throw new Error(`REDIRECT:${url}`);
});

vi.mock('@clerk/nextjs/server', () => ({ auth: () => authMock() }));
vi.mock('next/navigation', () => ({ redirect: (url: string) => redirectMock(url) }));
vi.mock('@/lib/access-membership', () => ({
  resolveAccessPolicy: () => resolveAccessPolicyMock(),
  personalSubActiveOrFalse: (userId: string) => subActiveMock(userId),
}));
vi.mock('@/components/access/UpgradeContent', () => ({ default: () => null }));

import { getAccessPolicy } from '@/lib/access-policy';
import UpgradeContent from '@/components/access/UpgradeContent';
import UpgradePage from '../page';
import UpgradeContinuePage from '../continue/page';
import UpgradeExpiredPage from '../expired/page';

beforeEach(() => {
  vi.clearAllMocks();
  authMock.mockResolvedValue({ userId: 'user_1' });
  subActiveMock.mockResolvedValue(false);
});

describe('/upgrade', () => {
  it('signed out: goes to sign-in and back to /upgrade', async () => {
    authMock.mockResolvedValue({ userId: null });
    await expect(UpgradePage()).rejects.toThrow('REDIRECT:/sign-in?redirect_url=/upgrade');
  });

  it.each([
    ['frozen', '/upgrade/continue'],
    ['expired', '/upgrade/expired'],
  ] as const)('%s member: redirected to %s', async (state, path) => {
    resolveAccessPolicyMock.mockResolvedValue(getAccessPolicy(state));
    await expect(UpgradePage()).rejects.toThrow(`REDIRECT:${path}`);
  });

  it('everyone else: renders the plan picker with the generic plans copy', async () => {
    resolveAccessPolicyMock.mockResolvedValue(getAccessPolicy('verified'));
    const el = await UpgradePage();
    expect(redirectMock).not.toHaveBeenCalled();
    expect(el.type).toBe(UpgradeContent);
    expect(el.props).toEqual({ audience: 'plans' });
  });
});

describe.each([
  ['/upgrade', UpgradePage, 'plans'],
  ['/upgrade/continue', UpgradeContinuePage, 'continue'],
  ['/upgrade/expired', UpgradeExpiredPage, 'expired'],
] as const)('%s for a user who already has a plan', (path, Page, audience) => {
  it('an active personal plan goes to /dashboard, even on a paused link', async () => {
    subActiveMock.mockResolvedValue(true);
    resolveAccessPolicyMock.mockResolvedValue(getAccessPolicy('expired'));
    await expect(Page()).rejects.toThrow('REDIRECT:/dashboard');
    expect(subActiveMock).toHaveBeenCalledWith('user_1');
  });

  it('no plan (or a failed lookup): renders the page as before', async () => {
    resolveAccessPolicyMock.mockResolvedValue(getAccessPolicy('verified'));
    const el = await Page();
    expect(redirectMock).not.toHaveBeenCalled();
    expect(el.type).toBe(UpgradeContent);
    expect(el.props).toEqual({ audience });
  });

  it('signed out: goes to sign-in without a subscription lookup', async () => {
    authMock.mockResolvedValue({ userId: null });
    await expect(Page()).rejects.toThrow(`REDIRECT:/sign-in?redirect_url=${path}`);
    expect(subActiveMock).not.toHaveBeenCalled();
  });
});
