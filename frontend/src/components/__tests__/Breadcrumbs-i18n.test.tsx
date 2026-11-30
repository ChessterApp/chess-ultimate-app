// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import ru from '../../../messages/ru.json';

vi.mock('next/navigation', () => ({ usePathname: () => '/puzzle' }));

import Breadcrumbs from '../Breadcrumbs';

afterEach(cleanup);

describe('Breadcrumbs', () => {
  it('labels routes in the active locale', () => {
    render(
      <NextIntlClientProvider locale="ru" messages={ru}>
        <Breadcrumbs />
      </NextIntlClientProvider>,
    );
    expect(screen.getByText('Задачи')).toBeTruthy();
    expect(screen.queryByText('Puzzles')).toBeNull();
  });
});
