'use client';

/**
 * Pauses the whole app for a frozen/expired member: on any route outside the
 * restricted allowlist (`access-policy.ts`) it renders the "membership paused"
 * screen instead of the page and the app shell. Mounted once in the root
 * layout, so pages without a server guard (home, Learn, settings, …) are
 * covered too. Full-access users pass straight through.
 */
import type { ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { isRouteAllowed } from '@/lib/access-policy';
import { useMembership } from '@/components/providers/MembershipProvider';
import MembershipPaused from './MembershipPaused';

export default function MembershipGate({ children }: { children: ReactNode }) {
  const { policy } = useMembership();
  const pathname = usePathname() ?? '/';
  if (isRouteAllowed(policy, pathname)) return <>{children}</>;
  return <MembershipPaused />;
}
