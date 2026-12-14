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

/** Holiday snowfall over every page, gated by date window and preview override; reduced motion gets the calm version. */
export default function XmasSnow() {
  const pathname = usePathname();
  const [on, setOn] = useState(false);
  const [calm, setCalm] = useState(false);

  useEffect(() => {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const update = () => {
      setOn(
        shouldShowSnow({
          now: new Date(),
          override: resolveXmasOverride(window.location.search, sessionStore()),
        }),
      );
      setCalm(!!reduce?.matches);
    };
    update();
    reduce?.addEventListener?.('change', update);
    return () => reduce?.removeEventListener?.('change', update);
    // pathname: re-check the ?xmas= override after client navigation.
  }, [pathname]);

  return on ? <Snowfall tint={SNOW_TINT} calm={calm} /> : null;
}
