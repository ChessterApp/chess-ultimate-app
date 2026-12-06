/**
 * Locale guard for the Chess Empire coaches: the `bots` namespace carries the
 * identical key set in en/ru/kz, and every coach has a translated name,
 * description and play style plus the section (world) title.
 */
import { describe, it, expect } from 'vitest';

import en from '../../../messages/en.json';
import ru from '../../../messages/ru.json';
import kz from '../../../messages/kz.json';
import { EMPIRE_COACHES, EMPIRE_COACH_WORLD } from '../empireCoaches';

type Messages = Record<string, unknown>;

/** Flatten nested keys into dotted paths ("worlds.skyCastle", …). */
function keyPaths(obj: Messages, prefix = ''): string[] {
  return Object.entries(obj).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    return v && typeof v === 'object' && !Array.isArray(v)
      ? keyPaths(v as Messages, path)
      : [path];
  });
}

const lookup = (bots: Messages, path: string): unknown =>
  path.split('.').reduce<unknown>((o, k) => (o as Messages | undefined)?.[k], bots);

const LOCALES = { en: en.bots, ru: ru.bots, kz: kz.bots } as Record<string, Messages>;

/**
 * Proper nouns written the same in every locale. Coach 1 goes by the initials
 * "C.B." everywhere; transliterating them would mean guessing the full name.
 */
const SAME_IN_EVERY_LOCALE = new Set(['ce-coach-01.name']);

const COACH_KEYS = [
  `worlds.${EMPIRE_COACH_WORLD.key}`,
  ...EMPIRE_COACHES.flatMap((c) => [`${c.id}.name`, `${c.id}.description`, `${c.id}.playStyle`]),
];

describe('Empire coach messages', () => {
  it('ru and kz carry the identical bots key set as en', () => {
    const enKeys = keyPaths(LOCALES.en).sort();
    expect(keyPaths(LOCALES.ru).sort()).toEqual(enKeys);
    expect(keyPaths(LOCALES.kz).sort()).toEqual(enKeys);
  });

  it.each(Object.keys(LOCALES))('%s has a non-empty string for every coach key', (locale) => {
    for (const key of COACH_KEYS) {
      const value = lookup(LOCALES[locale], key);
      expect(typeof value, `${locale}: bots.${key}`).toBe('string');
      expect((value as string).trim(), `${locale}: bots.${key}`).not.toBe('');
    }
  });

  it('en names match the stable placeholder names in empireCoaches.ts', () => {
    for (const c of EMPIRE_COACHES) {
      expect(lookup(LOCALES.en, `${c.id}.name`)).toBe(c.name);
    }
  });

  it.each(['ru', 'kz'])('%s translates the section title and coach names (not English)', (locale) => {
    for (const key of [`worlds.${EMPIRE_COACH_WORLD.key}`, ...EMPIRE_COACHES.map((c) => `${c.id}.name`)]) {
      if (SAME_IN_EVERY_LOCALE.has(key)) continue;
      expect(lookup(LOCALES[locale], key), `${locale}: bots.${key}`).not.toBe(lookup(LOCALES.en, key));
    }
  });
});
