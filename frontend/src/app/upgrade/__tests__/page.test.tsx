/**
 * Bare `/upgrade` used to be a bare Next 404. It now resolves to the existing
 * plan surface: paused members are sent to their pause page, everyone else
 * gets UpgradeContent's generic `plans` audience.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const authMock = vi.fn();
const resolveAccessPolicyMock = vi.fn();
const redirectMock = vi.fn((url: string) => {
  throw new Error(`REDIRECT:${url}`);
});

vi.mock('@clerk/nextjs/server', () => ({ auth: () => authMock() }));
vi.mock('next/navigation', () => ({ redirect: (url: string) => redirectMock(url) }));
vi.mock('@/lib/access-membership', () => ({ resolveAccessPolicy: () => resolveAccessPolicyMock() }));
vi.mock('@/components/access/UpgradeContent', () => ({ default: () => null }));

import { getAccessPolicy } from '@/lib/access-policy';
import UpgradeContent from '@/components/access/UpgradeContent';
import UpgradePage from '../page';

beforeEach(() => {
  vi.clearAllMocks();
  authMock.mockResolvedValue({ userId: 'user_1' });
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
