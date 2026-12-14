'use client';

import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { resolveXmasOverride, shouldShowSnow } from '@/lib/xmas';

// Client-only and fetched after mount, so first paint carries none of it.
const Snowfall = dynamic(() => import('./Snowfall'), { ssr: false });

// Pure white on both sites (Alex's call). Snowfall's dark halo keeps the
// flakes visible on white/light-grey signed-in pages.
const SNOW_TINT = '255,255,255';

function sessionStore(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/** Holiday snowfall over the whole app, gated by date window, route, preview override and reduced motion. */
export default function XmasSnow() {
  const pathname = usePathname();
  const [on, setOn] = useState(false);

  useEffect(() => {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const update = () =>
      setOn(
        shouldShowSnow({
          now: new Date(),
          pathname,
          override: resolveXmasOverride(window.location.search, sessionStore()),
          reducedMotion: !!reduce?.matches,
        }),
      );
    update();
    reduce?.addEventListener?.('change', update);
    return () => reduce?.removeEventListener?.('change', update);
  }, [pathname]);

  return on ? <Snowfall tint={SNOW_TINT} /> : null;
}
