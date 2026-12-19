import en from '../../../messages/en.json';
import kz from '../../../messages/kz.json';
import ru from '../../../messages/ru.json';
import type { CardLang } from './types';

export type DeckMessages = typeof en.patternCards;

/**
 * The `patternCards` namespace in every card language, so the picker switches the
 * whole deck instantly. Server-side only (page.tsx): importing it from a client
 * component would bundle all three message files.
 */
export const DECK_MESSAGES: Record<CardLang, DeckMessages> = {
  en: en.patternCards,
  ru: ru.patternCards,
  kk: kz.patternCards,
};
