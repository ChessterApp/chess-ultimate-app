/**
 * "← Back" for Tug of War — the app nav is hidden on this route (ClientShell),
 * so this is the only way out. With `confirm` (a match is on) it first asks
 * "Leave the match?"; `onBack` replaces the default browser back, which falls
 * back to the games list when there is no history to return to.
 */

'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';

interface BackButtonProps {
  confirm?: boolean;
  /** Arrow-only below `sm` (crowded match top bar); the label stays for screen readers. */
  compact?: boolean;
  onBack?: () => void;
  className?: string;
}

export default function BackButton({ confirm = false, compact = false, onBack, className = '' }: BackButtonProps) {
  const t = useTranslations('tugOfWar.back');
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const stayRef = useRef<HTMLButtonElement>(null);

  const goBack = () => {
    if (onBack) onBack();
    else if (window.history.length > 1) router.back();
    else router.push('/games');
  };

  useEffect(() => {
    if (!asking) return;
    stayRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAsking(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [asking]);

  return (
    <>
      <button
        type="button"
        data-testid="tug-back"
        onClick={() => (confirm ? setAsking(true) : goBack())}
        className={`flex shrink-0 items-center gap-1 rounded-full border border-white/15 bg-white/10 px-3 py-2 text-sm font-bold text-white transition hover:bg-white/20 active:scale-95 ${className}`}
      >
        <span aria-hidden="true">←</span>
        <span className={compact ? 'sr-only sm:not-sr-only' : undefined}>{t('label')}</span>
      </button>

      {asking && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 px-6 backdrop-blur-sm"
          onClick={() => setAsking(false)}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="tug-leave-title"
            data-testid="tug-leave-dialog"
            className="w-full max-w-sm rounded-3xl border border-white/10 bg-slate-900 p-6 text-center text-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="tug-leave-title" className="text-xl font-black">
              {t('confirmTitle')}
            </h2>
            <p className="mt-2 text-sm text-white/70">{t('confirmBody')}</p>
            <div className="mt-6 grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => {
                  setAsking(false);
                  goBack();
                }}
                className="rounded-xl border border-red-400/40 bg-red-500/20 px-4 py-3 font-bold text-red-100 transition hover:bg-red-500/30"
              >
                {t('leave')}
              </button>
              <button
                ref={stayRef}
                type="button"
                onClick={() => setAsking(false)}
                className="rounded-xl bg-blue-500 px-4 py-3 font-bold text-white transition hover:bg-blue-400"
              >
                {t('stay')}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
