// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import ru from '../../../../messages/ru.json';

const localeSwitch = vi.hoisted(() => ({ switchLocale: vi.fn(), prefetchLocale: vi.fn(), isSwitching: false }));
vi.mock('@/components/LocaleProvider', () => ({ useLocaleSwitch: () => localeSwitch }));
vi.mock('next/image', () => ({ default: (props: { alt: string }) => <span>{props.alt}</span> }));
vi.mock('@/hooks/useDarkMode', () => ({ useDarkMode: () => ({ theme: 'light', setTheme: vi.fn() }) }));

import SettingsPage from '../page';

afterEach(cleanup);

describe('Settings page i18n', () => {
  it('renders every section in Russian', () => {
    render(
      <NextIntlClientProvider locale="ru" messages={ru}>
        <SettingsPage />
      </NextIntlClientProvider>,
    );
    for (const text of ['Настройки', 'Тема доски', 'Стиль фигур', 'Звук', 'Показывать координаты', 'Классика', 'Лес', 'Светлая']) {
      expect(screen.getAllByText(new RegExp(text)).length).toBeGreaterThan(0);
    }
    for (const english of ['Board Theme', 'Piece Style', 'Sound effects', 'Show coordinates', 'Forest']) {
      expect(screen.queryByText(new RegExp(english))).toBeNull();
    }
  });
});

describe('Settings page language', () => {
  it('hosts the language switch and switches through the locale provider', () => {
    render(
      <NextIntlClientProvider locale="ru" messages={ru}>
        <SettingsPage />
      </NextIntlClientProvider>,
    );
    const group = screen.getByRole('radiogroup', { name: 'Язык' });
    const russian = screen.getByRole('radio', { name: 'Русский' });
    expect(group.contains(russian)).toBe(true);
    expect(russian.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('radio', { name: 'Қазақша' }));
    expect(localeSwitch.switchLocale).toHaveBeenCalledWith('kz');
  });

  it('has no back button of its own (the shared header has it)', () => {
    render(
      <NextIntlClientProvider locale="ru" messages={ru}>
        <SettingsPage />
      </NextIntlClientProvider>,
    );
    expect(screen.queryByRole('button', { name: 'Назад' })).toBeNull();
  });
});

describe('Settings page order', () => {
  it('puts the Language section first, above Appearance', () => {
    render(
      <NextIntlClientProvider locale="ru" messages={ru}>
        <SettingsPage />
      </NextIntlClientProvider>,
    );
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent?.trim());
    expect(headings[0]).toBe('Язык');
    expect(headings[1]).toBe('Оформление');
  });
});
