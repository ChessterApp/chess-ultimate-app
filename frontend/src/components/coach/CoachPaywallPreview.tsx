'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import MiniBoard from './cards/MiniBoard';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/**
 * What the coach looks like, without the coach: shown behind the paywall so it
 * sits over the feature it unlocks (not a blank void) and closes back onto it.
 * Static — no Hermes calls, no session; the exit link stays the way out on
 * phones, where the coach hides the app's bars.
 */
export default function CoachPaywallPreview() {
  const t = useTranslations('coach');
  const prompts = [t('promptAnalyze'), t('promptSicilian'), t('promptPuzzle'), t('promptPawnStructures')];
  return (
    <div className="h-screen supports-[height:100dvh]:h-[100dvh] flex flex-col text-(--coach-text)" data-testid="coach-paywall-preview">
      <header className="flex items-center gap-3 px-2 sm:px-4 py-1.5 sm:py-2 border-b border-white/10">
        <Link
          href="/dashboard"
          className="flex h-11 w-11 items-center justify-center text-gray-400 hover:text-white transition-colors"
          aria-label={t('backToDashboard')}
        >
          <svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
            <path
              fillRule="evenodd"
              d="M17 10a.75.75 0 01-.75.75H5.612l4.158 3.96a.75.75 0 11-1.04 1.08l-5.5-5.25a.75.75 0 010-1.08l5.5-5.25a.75.75 0 111.04 1.08L5.612 9.25H16.25A.75.75 0 0117 10z"
            />
          </svg>
        </Link>
        <h1 className="text-base sm:text-lg font-semibold text-white whitespace-nowrap">{t('title')}</h1>
      </header>
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        <div className="lg:w-[55%] flex items-center justify-center p-4">
          <div className="w-[min(100%,min(60vh,480px))] aspect-square [&>*]:size-full!">
            <MiniBoard fen={START_FEN} size={480} orientation="white" label={t('coachBoard')} />
          </div>
        </div>
        <div className="flex-1 lg:flex-none lg:w-[45%] border-t lg:border-t-0 lg:border-l border-white/10 flex flex-col justify-end gap-3 p-4">
          <p className="text-lg font-semibold">{t('emptyTitle')}</p>
          <div className="flex flex-wrap gap-2">
            {prompts.map((prompt) => (
              <span key={prompt} className="rounded-full border border-(--coach-border) px-3 py-2 text-sm text-(--coach-muted)">
                {prompt}
              </span>
            ))}
          </div>
          <div className="rounded-2xl border border-(--coach-border) bg-(--coach-surface) px-4 py-3 text-(--coach-muted)">
            {t('inputPlaceholder')}
          </div>
        </div>
      </div>
    </div>
  );
}
