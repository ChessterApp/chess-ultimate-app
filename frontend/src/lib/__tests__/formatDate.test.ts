import { describe, expect, it } from 'vitest';
import { formatDate, localeTag } from '@/lib/formatDate';

const ISO = '2026-11-24T10:00:00Z';

describe('formatDate', () => {
  it('formats Russian as day.month.year, regardless of browser language', () => {
    expect(formatDate(ISO, 'ru')).toBe('24.11.2026');
  });

  it('maps the app\'s "kz" locale to kk-KZ instead of falling back to US', () => {
    expect(localeTag('kz')).toBe('kk-KZ');
    expect(formatDate(ISO, 'kz')).toBe('24.11.2026');
  });

  it('keeps US order for English', () => {
    expect(formatDate(ISO, 'en')).toBe('11/24/2026');
  });

  it('defaults unknown/missing locales to Russian', () => {
    expect(localeTag(undefined)).toBe('ru-RU');
    expect(localeTag('xx')).toBe('ru-RU');
  });

  it('returns an empty string for an invalid date', () => {
    expect(formatDate('not-a-date', 'ru')).toBe('');
  });

  it('passes Intl options through', () => {
    expect(formatDate(ISO, 'en', { month: 'short', year: 'numeric' })).toBe('Nov 2026');
  });
});
