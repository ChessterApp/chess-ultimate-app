'use client';

import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { readSnowPref, resolveXmasOverride, shouldShowSnow, subscribeSnowPref } from '@/lib/xmas';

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

/**
 * Holiday snowfall over every page: date window + the user's ❄️ toggle (off by
 * default), with the `?xmas=` preview overriding both. Reduce Motion gets the
 * same snow (Alex's call).
 */
export default function XmasSnow() {
  const pathname = usePathname();
  const [on, setOn] = useState(false);

  useEffect(() => {
    const check = (enabled: boolean) =>
      setOn(
        shouldShowSnow({
          now: new Date(),
          override: resolveXmasOverride(window.location.search, sessionStore()),
          enabled,
        }),
      );
    check(readSnowPref());
    return subscribeSnowPref(check);
    // pathname: re-check the ?xmas= override after client navigation.
  }, [pathname]);

  return on ? <Snowfall tint={SNOW_TINT} /> : null;
}
