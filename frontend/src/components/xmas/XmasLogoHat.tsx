'use client';

import { useEffect, useState } from 'react';
import { resolveXmasOverride, shouldShowXmasDecor } from '@/lib/xmas';

// Versioned file name: the service worker serves images cache-first, so a new hat needs a new URL.
export const XMAS_LOGO_HAT_SRC = '/static/images/xmas-ce-logo-hat-v1.png';

function sessionStore(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/**
 * Santa hat over the Chess Empire logo mark. Place inside a `relative` box the
 * size of the mark: offsets are fractions of the mark (256px source), fitted so
 * the brim spans the crown and the tip stays inside the 48px header.
 */
export default function XmasLogoHat() {
  const [on, setOn] = useState(false);

  useEffect(() => {
    setOn(
      shouldShowXmasDecor({
        now: new Date(),
        override: resolveXmasOverride(window.location.search, sessionStore()),
      }),
    );
  }, []);

  if (!on) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={XMAS_LOGO_HAT_SRC}
      alt=""
      aria-hidden
      data-testid="xmas-logo-hat"
      draggable={false}
      className="pointer-events-none absolute max-w-none select-none"
      style={{ left: '-10.94%', top: '-15.63%', width: '94.53%', height: '61.72%' }}
    />
  );
}
