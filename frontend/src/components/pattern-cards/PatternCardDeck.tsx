'use client';

import { useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import SegmentedControl from '@/components/ui/SegmentedControl';
import PatternCard from './PatternCard';
import styles from './pattern-cards.module.css';
import { LEVELS, type CardLang, type Level, type PatternCard as Card } from './types';

const LANG_OPTIONS = [
  { value: 'en', label: 'EN', ariaLabel: 'English' },
  { value: 'ru', label: 'RU', ariaLabel: 'Русский' },
  { value: 'kk', label: 'KK', ariaLabel: 'Қазақша' },
] as const;

/** Mirror the filter into the URL without a navigation (the deck is already loaded). */
function writeParam(key: string, value: string | null) {
  const url = new URL(window.location.href);
  if (value) url.searchParams.set(key, value);
  else url.searchParams.delete(key);
  window.history.replaceState(window.history.state, '', url);
}

interface PatternCardDeckProps {
  cards: Card[];
  initialLevel: Level | 'all';
  initialLang: CardLang;
}

export default function PatternCardDeck({ cards, initialLevel, initialLang }: PatternCardDeckProps) {
  const t = useTranslations('patternCards');
  const [level, setLevel] = useState<Level | 'all'>(initialLevel);
  const [lang, setLang] = useState<CardLang>(initialLang);

  const counts = useMemo(() => {
    const c: Record<Level | 'all', number> = { all: cards.length, ivory: 0, gold: 0, royal: 0, noir: 0 };
    for (const card of cards) c[card.level] += 1;
    return c;
  }, [cards]);
  const shown = level === 'all' ? cards : cards.filter((c) => c.level === level);

  const pickLevel = (next: Level | 'all') => {
    setLevel(next);
    writeParam('level', next === 'all' ? null : next);
  };
  const pickLang = (next: CardLang) => {
    setLang(next);
    writeParam('lang', next);
  };

  return (
    <div className="mx-auto max-w-[1200px] px-4 pb-12 pt-4 sm:px-6">
      <div className="mb-6 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-gray-900">{t('title')}</h1>
          <p className="mt-1 text-sm text-gray-600">{t('subtitle')}</p>
        </div>
        <SegmentedControl
          options={LANG_OPTIONS}
          value={lang}
          onChange={pickLang}
          ariaLabel={t('language')}
          fullWidth={false}
          className="self-start md:self-auto"
          data-testid="cards-lang"
        />
      </div>

      <div role="group" aria-label={t('levelFilter')} className="mb-6 flex flex-wrap gap-2" data-testid="cards-levels">
        {(['all', ...LEVELS] as const).map((l) => {
          const on = l === level;
          return (
            <button
              key={l}
              type="button"
              aria-pressed={on}
              onClick={() => pickLevel(l)}
              className={`inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-full border px-4 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 ${
                on ? 'border-brand-700 bg-brand-700 text-white' : 'border-gray-300 bg-white text-gray-700 hover:border-gray-400 hover:text-gray-900'
              }`}
            >
              {t(`levels.${l}`)}
              <span className={`tabular-nums ${on ? 'text-white/80' : 'text-gray-500'}`}>{counts[l]}</span>
            </button>
          );
        })}
      </div>

      <section aria-label={t('levelGuide')} className="mb-6 rounded-2xl border border-gray-200 bg-white p-4" data-testid="cards-level-guide">
        {level === 'all' && <p className="mb-3 text-sm text-gray-600">{t('levelInfo.intro')}</p>}
        <ul className="flex flex-col gap-3">
          {(level === 'all' ? LEVELS : [level]).map((l) => (
            <li key={l} className="flex items-start gap-3">
              <span aria-hidden="true" className={styles.swatch} data-level={l} />
              <p className="min-w-0 text-sm text-gray-700">
                <span className="font-semibold text-gray-900">
                  {t(`levels.${l}`)} · {t(`levelInfo.${l}.tag`)}
                </span>{' '}
                — {t(`levelInfo.${l}.why`)}
              </p>
            </li>
          ))}
        </ul>
      </section>

      {shown.length === 0 ? (
        <p className="rounded-2xl border border-gray-200 bg-white p-8 text-center text-gray-600">{t('empty')}</p>
      ) : (
        <>
          <p className="mb-4 text-sm text-gray-500">{t('hint')}</p>
          <ul className="grid grid-cols-1 items-start gap-6 sm:grid-cols-2 lg:grid-cols-3" data-testid="cards-grid">
            {shown.map((card) => (
              <li key={card.card_id} className="min-w-0">
                <PatternCard card={card} lang={lang} />
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
