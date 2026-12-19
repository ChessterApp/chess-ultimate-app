'use client';

import { useMemo, useState } from 'react';
import { NextIntlClientProvider, useTimeZone, useTranslations } from 'next-intl';
import { X } from 'lucide-react';
import SegmentedControl from '@/components/ui/SegmentedControl';
import PatternCard from './PatternCard';
import ProveSession from './ProveSession';
import { earnedCount, markSeen, progressOf, recordAttempt, updateProgress, useCardProgress } from './progress';
import type { DeckMessages } from './messages';
import { proveSpec } from './prove';
import styles from './pattern-cards.module.css';
import {
  LEVELS,
  THEMES,
  chipCounts,
  filterDeck,
  localeForCardLang,
  type CardLang,
  type Level,
  type PatternCard as Card,
  type Theme,
} from './types';

const LANG_OPTIONS = [
  { value: 'en', label: 'EN', ariaLabel: 'English' },
  { value: 'ru', label: 'RU', ariaLabel: 'Русский' },
  { value: 'kk', label: 'KK', ariaLabel: 'Қазақша' },
] as const;

const chipClass = (on: boolean) =>
  `inline-flex min-h-[44px] flex-none items-center gap-2 whitespace-nowrap rounded-full border px-4 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-40 ${
    on ? 'border-brand-700 bg-brand-700 text-white' : 'border-gray-300 bg-white text-gray-700 enabled:hover:border-gray-400 enabled:hover:text-gray-900'
  }`;
const countClass = (on: boolean) => `tabular-nums ${on ? 'text-white/80' : 'text-gray-500'}`;

/**
 * Mirror the filter into the URL without a navigation (the deck is already loaded).
 * Replaces the entry, so filtering and typing don't spam history or move the scroll.
 */
function writeParam(key: string, value: string | null) {
  const url = new URL(window.location.href);
  if (value) url.searchParams.set(key, value);
  else url.searchParams.delete(key);
  window.history.replaceState(window.history.state, '', url);
}

interface PatternCardDeckProps {
  cards: Card[];
  /** `patternCards` messages per card language: the picker drives every string in the deck. */
  messages: Record<CardLang, DeckMessages>;
  initialLevel: Level | 'all';
  initialLang: CardLang;
  initialTheme?: Theme | null;
  initialQuery?: string;
  /** `?prove=<card id>`: open that card's Prove-it session. */
  initialProve?: string | null;
}

/** The card language picker owns the deck's locale; site chrome outside keeps the account locale. */
export default function PatternCardDeck({ messages, initialLang, ...props }: PatternCardDeckProps) {
  const timeZone = useTimeZone();
  const [lang, setLang] = useState<CardLang>(initialLang);
  const pickLang = (next: CardLang) => {
    setLang(next);
    writeParam('lang', next);
  };
  return (
    <NextIntlClientProvider locale={localeForCardLang(lang)} messages={{ patternCards: messages[lang] }} timeZone={timeZone}>
      <Deck {...props} lang={lang} onLang={pickLang} />
    </NextIntlClientProvider>
  );
}

type DeckProps = Omit<PatternCardDeckProps, 'messages' | 'initialLang'> & { lang: CardLang; onLang: (lang: CardLang) => void };

function Deck({
  cards,
  initialLevel,
  initialTheme = null,
  initialQuery = '',
  initialProve = null,
  lang,
  onLang,
}: DeckProps) {
  const t = useTranslations('patternCards');
  const [level, setLevel] = useState<Level | 'all'>(initialLevel);
  const [theme, setTheme] = useState<Theme | null>(initialTheme);
  const [query, setQuery] = useState(initialQuery);
  const progress = useCardProgress();
  const [proving, setProving] = useState<string | null>(() =>
    initialProve && proveSpec(initialProve) && cards.some((c) => c.card_id === initialProve) ? initialProve : null,
  );
  // Card ids to show back-side up (after "Reread the card").
  const [reread, setReread] = useState<string | null>(null);
  // Puzzle ids already dealt per card, so a new attempt gets a new set.
  const [served, setServed] = useState<Record<string, string[]>>({});
  const provingCard = proving ? cards.find((c) => c.card_id === proving) : undefined;
  const cardEl = (id: string) =>
    [...document.querySelectorAll<HTMLElement>('[data-testid="pattern-card"]')].find((el) => el.dataset.cardId === id) ?? null;

  const openProve = (id: string) => {
    setProving(id);
    writeParam('prove', id);
  };
  const closeProve = (id: string, ids: string[], showBack: boolean) => {
    setServed((m) => ({ ...m, [id]: ids }));
    setProving(null);
    writeParam('prove', null);
    if (showBack) setReread(id);
    requestAnimationFrame(() => cardEl(id)?.focus());
  };

  const { counts, shown } = useMemo(() => {
    const filter = { level, theme, query, lang };
    return { counts: chipCounts(cards, filter), shown: filterDeck(cards, filter) };
  }, [cards, level, theme, query, lang]);

  const pickLevel = (next: Level | 'all') => {
    setLevel(next);
    writeParam('level', next === 'all' ? null : next);
  };
  const pickTheme = (next: Theme | null) => {
    setTheme(next);
    writeParam('theme', next);
  };
  const search = (next: string) => {
    setQuery(next);
    writeParam('q', next.trim() || null);
  };
  const reset = () => {
    pickLevel('all');
    pickTheme(null);
    search('');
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
          onChange={onLang}
          ariaLabel={t('language')}
          fullWidth={false}
          className="self-start md:self-auto"
          data-testid="cards-lang"
        />
      </div>

      <div role="group" aria-label={t('levelFilter')} className="mb-3 flex flex-wrap gap-2" data-testid="cards-levels">
        {(['all', ...LEVELS] as const).map((l) => {
          const on = l === level;
          return (
            <button
              key={l}
              type="button"
              aria-pressed={on}
              disabled={!on && l !== 'all' && counts.levels[l] === 0}
              onClick={() => pickLevel(l)}
              className={chipClass(on)}
            >
              {t(`levels.${l}`)}
              <span className={countClass(on)}>{counts.levels[l]}</span>
            </button>
          );
        })}
      </div>

      {/* One scrolling line on mobile, wraps from sm up. */}
      <div
        role="group"
        aria-label={t('themeFilter')}
        className="-mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0"
        data-testid="cards-themes"
      >
        {(['all', ...THEMES] as const).map((th) => {
          const on = th === (theme ?? 'all');
          return (
            <button
              key={th}
              type="button"
              aria-pressed={on}
              disabled={!on && th !== 'all' && counts.themes[th] === 0}
              onClick={() => pickTheme(th === 'all' ? null : th)}
              className={chipClass(on)}
            >
              {t(`themes.${th}`)}
              <span className={countClass(on)}>{counts.themes[th]}</span>
            </button>
          );
        })}
      </div>

      <div role="search" className="relative mb-6 sm:max-w-md">
        <label htmlFor="cards-search" className="sr-only">
          {t('search')}
        </label>
        <input
          id="cards-search"
          type="search"
          value={query}
          onChange={(e) => search(e.target.value)}
          placeholder={t('searchPlaceholder')}
          autoComplete="off"
          enterKeyHint="search"
          className={`${styles.search} min-h-[44px] w-full rounded-full border border-gray-300 bg-white pl-4 pr-12 text-base text-gray-900 placeholder:text-gray-500 focus-visible:border-brand-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500`}
          data-testid="cards-search"
        />
        {query && (
          <button
            type="button"
            onClick={() => search('')}
            aria-label={t('clearSearch')}
            className="absolute right-0 top-0 inline-flex h-[44px] w-[44px] items-center justify-center rounded-full text-gray-500 hover:text-gray-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
          >
            <X aria-hidden="true" className="h-4 w-4" />
          </button>
        )}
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

      {cards.length === 0 ? (
        <p className="rounded-2xl border border-gray-200 bg-white p-8 text-center text-gray-600">{t('empty')}</p>
      ) : shown.length === 0 ? (
        <div className="rounded-2xl border border-gray-200 bg-white p-8 text-center text-gray-600" data-testid="cards-no-match">
          <p>{t('noMatches')}</p>
          <button
            type="button"
            onClick={reset}
            className="mt-2 font-semibold text-brand-700 underline underline-offset-2 hover:text-brand-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
          >
            {t('resetFilters')}
          </button>
        </div>
      ) : (
        <>
          <p className="mb-4 text-sm text-gray-500">{t('hint')}</p>
          <ul className="grid grid-cols-1 items-start gap-6 sm:grid-cols-2 lg:grid-cols-3" data-testid="cards-grid">
            {shown.map((card) => (
              <li key={card.card_id} className="min-w-0">
                <PatternCard
                  key={reread === card.card_id ? 'reread' : 'card'}
                  card={card}
                  lang={lang}
                  initialFlipped={reread === card.card_id}
                  prove={{
                    state: progressOf(progress, card.card_id).state,
                    onSeen: () => updateProgress((m) => markSeen(m, card.card_id)),
                    onProve: proveSpec(card.card_id) ? () => openProve(card.card_id) : undefined,
                  }}
                />
              </li>
            ))}
          </ul>
        </>
      )}

      {provingCard && (
        <ProveSession
          key={provingCard.card_id}
          card={provingCard}
          lang={lang}
          spec={proveSpec(provingCard.card_id)!}
          served={served[provingCard.card_id] ?? []}
          earned={earnedCount(progress)}
          total={cards.length}
          originRect={() => cardEl(provingCard.card_id)?.getBoundingClientRect() ?? null}
          onDone={(won) => updateProgress((m) => recordAttempt(m, provingCard.card_id, won))}
          onClose={(ids, showBack) => closeProve(provingCard.card_id, ids, showBack)}
        />
      )}
    </div>
  );
}
