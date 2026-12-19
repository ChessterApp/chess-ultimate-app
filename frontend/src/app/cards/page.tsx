import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import PatternCardDeck from '@/components/pattern-cards/PatternCardDeck';
import { cardLangForLocale, parseLang, parseLevel, parseQuery, parseTheme } from '@/components/pattern-cards/types';
import { DECK_MESSAGES } from '@/components/pattern-cards/messages';
import { getPatternCards } from '@/lib/pattern-cards';

type SearchParams = Promise<{ level?: string; lang?: string; theme?: string; q?: string; prove?: string }>;

/** Tab title follows `?lang=` (the card picker), else the app locale. */
export async function generateMetadata({ searchParams }: { searchParams: SearchParams }): Promise<Metadata> {
  const lang = parseLang((await searchParams).lang);
  if (lang) return { title: DECK_MESSAGES[lang].title };
  const t = await getTranslations('patternCards');
  return { title: t('title') };
}

/** Chess Empire pattern-card deck: all three languages come in one payload. */
export default async function CardsPage({ searchParams }: { searchParams: SearchParams }) {
  const [params, locale, cards] = await Promise.all([searchParams, getLocale(), getPatternCards()]);
  return (
    <PatternCardDeck
      cards={cards}
      messages={DECK_MESSAGES}
      initialLevel={parseLevel(params.level)}
      initialLang={parseLang(params.lang) ?? cardLangForLocale(locale)}
      initialTheme={parseTheme(params.theme)}
      initialQuery={parseQuery(params.q)}
      initialProve={params.prove ?? null}
    />
  );
}
