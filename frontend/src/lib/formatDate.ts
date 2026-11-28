/** App locale → BCP-47 tag for Intl date formatting. */
const LOCALE_TAG: Record<string, string> = {
  en: 'en-US',
  ru: 'ru-RU',
  kz: 'kk-KZ',
  kk: 'kk-KZ',
};

/**
 * Map the app's next-intl locale to a BCP-47 tag. A bare `toLocaleDateString()`
 * follows the *browser* language, so a Russian UI in an en-US browser rendered
 * "11/24/2026"; and `kz` is not a language subtag, so Intl falls back to US too.
 */
export function localeTag(locale: string | null | undefined): string {
  return (locale && LOCALE_TAG[locale]) || 'ru-RU';
}

/** Format a date in the app's locale (ru → 24.11.2026). Empty string if invalid. */
export function formatDate(
  value: string | number | Date,
  locale: string | null | undefined,
  options?: Intl.DateTimeFormatOptions,
): string {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(localeTag(locale), options);
}
