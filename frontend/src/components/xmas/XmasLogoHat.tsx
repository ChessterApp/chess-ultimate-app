'use client';

import { useEffect, useState } from 'react';
import { resolveXmasOverride, shouldShowXmasDecor } from '@/lib/xmas';

// Versioned file name: the service worker serves images cache-first, so a new hat needs a new URL.
export const XMAS_LOGO_HAT_SRC = '/static/images/xmas-ce-logo-hat-v1.png';

// Offsets are fractions of the box the hat sits in.
const FITS = {
  // Logo mark (256px source): brim spans the crown, tip stays inside the 48px header.
  mark: { src: XMAS_LOGO_HAT_SRC, style: { left: '-10.94%', top: '-15.63%', width: '94.53%', height: '61.72%' } },
  // Round badge (sign-in / sign-up): same hat as the header, scaled to the circle (105% wide) so the
  // brim spans its top edge like the header hat spans the crown; CHESS stays readable.
  badge: { src: XMAS_LOGO_HAT_SRC, style: { left: '-16%', top: '-42%', width: '105%', height: '68.36%' } },
} as const;

function sessionStore(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/**
 * Santa hat over a Chess Empire logo. Place inside a `relative` box the size of
 * the logo (`mark` = header/sidebar mark, `badge` = round sign-in badge).
 */
export default function XmasLogoHat({ variant = 'mark' }: { variant?: keyof typeof FITS }) {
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
  const fit = FITS[variant];
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={fit.src}
      alt=""
      aria-hidden
      data-testid="xmas-logo-hat"
      data-variant={variant}
      draggable={false}
      className="pointer-events-none absolute max-w-none select-none"
      style={fit.style}
    />
  );
}
