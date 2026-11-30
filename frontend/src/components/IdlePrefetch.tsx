'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { isConstrainedConnection, warmSectionsWhenIdle } from '@/lib/cache/warmup';

type IdleWindow = Window & {
  requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
  cancelIdleCallback?: (id: number) => void;
};

/**
 * Once the page is idle, fully prefetch the RSC payload of in-page
 * destinations that are not in the main nav (so their first click needs no
 * server trip) and warm their data in the client cache. Renders nothing;
 * skipped on Save-Data / 2G.
 */
export default function IdlePrefetch({ hrefs }: { hrefs: readonly string[] }) {
  const router = useRouter();
  const list = hrefs.join('|');

  useEffect(() => {
    if (!list || typeof window === 'undefined' || isConstrainedConnection()) return;
    const targets = list.split('|');
    const w = window as IdleWindow;
    // `kind: 'full'` = PrefetchKind.FULL (the enum is not exported publicly).
    const run = () => targets.forEach((h) => router.prefetch(h, { kind: 'full' } as never));
    const cancelData = warmSectionsWhenIdle(targets);
    if (w.requestIdleCallback) {
      const id = w.requestIdleCallback(run, { timeout: 3_000 });
      return () => {
        w.cancelIdleCallback?.(id);
        cancelData();
      };
    }
    const t = setTimeout(run, 500);
    return () => {
      clearTimeout(t);
      cancelData();
    };
  }, [router, list]);

  return null;
}
