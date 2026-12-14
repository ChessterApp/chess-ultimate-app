'use client';

import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useSiteTheme } from '@/theme/SiteThemeContext';
import { resolveXmasOverride, shouldShowSnow } from '@/lib/xmas';

// Client-only and fetched after mount, so first paint carries none of it.
const Snowfall = dynamic(() => import('./Snowfall'), { ssr: false });

// Brand tints, not white: most signed-in pages are white/light grey, where
// white or cream flakes were invisible. These still read on the purple hero.
const CHESSTER_TINT = '167,139,250';
const CHESS_EMPIRE_TINT = '194,165,128';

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
  const ce = useSiteTheme() === 'chess-empire';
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

  return on ? <Snowfall tint={ce ? CHESS_EMPIRE_TINT : CHESSTER_TINT} /> : null;
}
