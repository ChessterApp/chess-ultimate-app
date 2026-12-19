import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import PatternCardDeck from '@/components/pattern-cards/PatternCardDeck';
import { cardLangForLocale, parseLang, parseLevel, parseQuery, parseTheme } from '@/components/pattern-cards/types';
import { getPatternCards } from '@/lib/pattern-cards';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('patternCards');
  return { title: t('title') };
}

/** Chess Empire pattern-card deck: all three languages come in one payload. */
export default async function CardsPage({
  searchParams,
}: {
  searchParams: Promise<{ level?: string; lang?: string; theme?: string; q?: string; prove?: string }>;
}) {
  const [params, locale, cards] = await Promise.all([searchParams, getLocale(), getPatternCards()]);
  return (
    <PatternCardDeck
      cards={cards}
      initialLevel={parseLevel(params.level)}
      initialLang={parseLang(params.lang) ?? cardLangForLocale(locale)}
      initialTheme={parseTheme(params.theme)}
      initialQuery={parseQuery(params.q)}
      initialProve={params.prove ?? null}
    />
  );
}
