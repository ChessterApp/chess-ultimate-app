/**
 * @vitest-environment jsdom
 *
 * The paused screen must keep account deletion and the legal pages reachable
 * (app-store requirement), alongside the upgrade CTA.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { getAccessPolicy } from '@/lib/access-policy';

vi.mock('next-intl', () => ({ useTranslations: () => (k: string) => k }));
vi.mock('next/link', () => ({
  __esModule: true,
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@clerk/nextjs', () => ({ useClerk: () => ({ signOut: vi.fn() }) }));
vi.mock('@/components/providers/MembershipProvider', () => ({
  useMembership: () => ({ policy: getAccessPolicy('frozen') }),
}));

import MembershipPaused from '../MembershipPaused';

afterEach(cleanup);

describe('MembershipPaused', () => {
  it('links to delete-account, privacy and terms', () => {
    render(<MembershipPaused />);
    expect(screen.getByText('paused.deleteAccount').getAttribute('href')).toBe('/delete-account');
    expect(screen.getByText('paused.privacy').getAttribute('href')).toBe('/privacy');
    expect(screen.getByText('paused.terms').getAttribute('href')).toBe('/terms');
    expect(screen.getByText('continueCta').getAttribute('href')).toBe('/upgrade/continue');
  });
});
