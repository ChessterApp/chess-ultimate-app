// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import React from 'react';
import fs from 'fs';
import path from 'path';
import { cleanup, render } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import en from '../../../../messages/en.json';

vi.mock('@/components/LocaleProvider', () => ({
  useLocaleSwitch: () => ({ switchLocale: vi.fn(), prefetchLocale: vi.fn(), isSwitching: false }),
}));
// eslint-disable-next-line @next/next/no-img-element
vi.mock('next/image', () => ({ default: (props: { src: string; alt: string }) => <img src={props.src} alt={props.alt} /> }));
vi.mock('@/hooks/useDarkMode', () => ({ useDarkMode: () => ({ theme: 'light', setTheme: vi.fn() }) }));

import SettingsPage from '../page';

afterEach(cleanup);

const PUBLIC_DIR = path.resolve(__dirname, '../../../../public');

describe('Settings piece previews', () => {
  it('every piece image points at a file that exists in public/', () => {
    const { container } = render(
      <NextIntlClientProvider locale="en" messages={en}>
        <SettingsPage />
      </NextIntlClientProvider>,
    );
    const srcs = Array.from(container.querySelectorAll('img'))
      .map((img) => img.getAttribute('src')!)
      .filter((src) => src.startsWith('/static/pieces/'));
    // One preview per piece style + the 32 pieces of the preview board.
    expect(srcs.length).toBeGreaterThan(32);
    const missing = srcs.filter((src) => !fs.existsSync(path.join(PUBLIC_DIR, src.split('?')[0])));
    expect(missing).toEqual([]);
  });
});
