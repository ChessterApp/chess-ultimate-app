// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { createTranslator } from 'next-intl';
import ru from '../../../messages/ru.json';
import en from '../../../messages/en.json';

const locale = vi.hoisted(() => ({ messages: {} as Record<string, unknown>, name: 'ru' }));
vi.mock('next-intl/server', () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: locale.name, messages: locale.messages, namespace } as never),
}));
vi.mock('@/lib/org-from-headers', () => ({ loadOrgFromHeaders: async () => null }));

import NotFound from '../not-found';

afterEach(cleanup);

describe('404 page i18n', () => {
  it('renders in Russian with no English UI strings', async () => {
    Object.assign(locale, { name: 'ru', messages: ru });
    const { container } = render(await NotFound());
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Страница не найдена');
    expect(screen.getByRole('link', { name: 'На главную' }).getAttribute('href')).toBe('/dashboard');
    expect(screen.getByRole('link', { name: /Решать задачи/ }).getAttribute('href')).toBe('/puzzle');
    const text = container.textContent ?? '';
    for (const english of ['Page not found', 'Go to Dashboard', 'Try Puzzles', 'Back to Home', 'on the board']) {
      expect(text).not.toContain(english);
    }
  });

  it('still renders in English', async () => {
    Object.assign(locale, { name: 'en', messages: en });
    render(await NotFound());
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Page not found');
    expect(screen.getByRole('link', { name: 'Go to dashboard' })).toBeTruthy();
  });
});
