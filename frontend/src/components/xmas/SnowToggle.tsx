'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Snowflake } from 'lucide-react';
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

/** Snowflake button that turns this device's snowfall on/off; only shown during the holiday window. */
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
        data-testid="snow-toggle-icon"
        className={`flex h-8 w-8 items-center justify-center rounded-full text-sky-500 transition dark:text-sky-400 ${
          on ? 'bg-sky-100 ring-2 ring-sky-400 dark:bg-sky-400/20' : 'hover:bg-sky-50 dark:hover:bg-white/10'
        }`}
      >
        <Snowflake className="h-5 w-5" strokeWidth={2.25} />
      </span>
    </button>
  );
}
