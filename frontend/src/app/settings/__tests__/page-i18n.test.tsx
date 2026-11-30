// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import ru from '../../../../messages/ru.json';

vi.mock('next/navigation', () => ({ useRouter: () => ({ back: vi.fn() }) }));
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
