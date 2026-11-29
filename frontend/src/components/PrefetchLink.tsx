'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, type ComponentProps } from 'react';
import { INSTANT_LOADING } from '@/lib/feature-flags';
import { cancelWarmSection, warmSection } from '@/lib/cache/warmup';

type LinkProps = ComponentProps<typeof Link>;

interface PrefetchLinkProps extends LinkProps {
  /** Additional prefetch warmup on hover (e.g. warm API cache) */
  onWarmup?: () => void;
}

/**
 * Navigation link that aggressively prefetches on hover/focus.
 * Next.js App Router prefetches <Link> by default for viewport links,
 * but this explicitly calls router.prefetch on pointer/focus events
 * for faster transitions, and warms the target section's data into the
 * client cache (lib/cache/warmup.ts — debounced, cancelled on mouse leave).
 */
export default function PrefetchLink({ onWarmup, onMouseEnter, onMouseLeave, onFocus, ...props }: PrefetchLinkProps) {
  const router = useRouter();
  const href = typeof props.href === 'string' ? props.href : props.href.pathname ?? '';

  const handleHover = useCallback(
    (e: React.MouseEvent<HTMLAnchorElement>) => {
      if (INSTANT_LOADING) {
        router.prefetch(href);
        warmSection(href);
        onWarmup?.();
      }
      if (onMouseEnter) {
        (onMouseEnter as (e: React.MouseEvent<HTMLAnchorElement>) => void)(e);
      }
    },
    [router, href, onWarmup, onMouseEnter],
  );

  const handleFocus = useCallback(
    (e: React.FocusEvent<HTMLAnchorElement>) => {
      if (INSTANT_LOADING) {
        router.prefetch(href);
        warmSection(href);
      }
      if (onFocus) {
        (onFocus as (e: React.FocusEvent<HTMLAnchorElement>) => void)(e);
      }
    },
    [router, href, onFocus],
  );

  const handleLeave = useCallback(
    (e: React.MouseEvent<HTMLAnchorElement>) => {
      cancelWarmSection(href);
      if (onMouseLeave) {
        (onMouseLeave as (e: React.MouseEvent<HTMLAnchorElement>) => void)(e);
      }
    },
    [href, onMouseLeave],
  );

  return (
    <Link
      {...props}
      prefetch={true}
      onMouseEnter={handleHover}
      onMouseLeave={handleLeave}
      onFocus={handleFocus}
    />
  );
}
