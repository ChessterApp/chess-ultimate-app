'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import {
  queueBurstFromElement,
  readSnowPref,
  resolveXmasOverride,
  shouldShowXmasDecor,
  subscribeSnowPref,
  writeSnowPref,
} from '@/lib/xmas';

function sessionStore(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/** ❄️ button that turns this device's snowfall on/off; only shown during the holiday window. */
export default function SnowToggle({ className = '' }: { className?: string }) {
  const t = useTranslations('xmas');
  const [visible, setVisible] = useState(false);
  const [on, setOn] = useState(false);

  useEffect(() => {
    setVisible(
      shouldShowXmasDecor({ now: new Date(), override: resolveXmasOverride(window.location.search, sessionStore()) }),
    );
    setOn(readSnowPref());
    return subscribeSnowPref(setOn);
  }, []);

  if (!visible) return null;

  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={t('snowToggle')}
      title={t('snowToggle')}
      data-testid="snow-toggle"
      onClick={(e) => {
        if (!on) queueBurstFromElement(e.currentTarget);
        writeSnowPref(!on);
      }}
      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-colors ${className}`}
    >
      <span
        aria-hidden
        className={`flex h-8 w-8 items-center justify-center rounded-full text-lg leading-none transition ${
          on ? 'bg-brand-100 dark:bg-white/15' : 'opacity-40 grayscale hover:opacity-70'
        }`}
      >
        ❄️
      </span>
    </button>
  );
}
