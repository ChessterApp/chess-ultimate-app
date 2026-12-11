// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import React from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import ru from '../../../../messages/ru.json';

const localeSwitch = vi.hoisted(() => ({ switchLocale: vi.fn(), prefetchLocale: vi.fn(), isSwitching: false }));
vi.mock('@/components/LocaleProvider', () => ({ useLocaleSwitch: () => localeSwitch }));
const trackMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/analytics/events', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/analytics/events')>()),
  track: trackMock,
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@clerk/nextjs', () => ({
  useUser: () => ({
    isLoaded: true,
    user: { id: 'user_1', firstName: 'Perf', imageUrl: '', emailAddresses: [{ emailAddress: 'perf@x.io' }] },
  }),
  useClerk: () => ({ signOut: vi.fn(), openUserProfile: vi.fn() }),
}));
vi.mock('@/lib/cache/useCachedQuery', () => ({
  useQueryDef: (def: { key: string } | null) => ({
    data: def?.key === 'gamification/profile' ? { linked: false } : undefined,
    isLoading: false,
  }),
}));
vi.mock('@/components/gamification/CelebrationController', () => ({ CelebrationController: () => null }));
vi.mock('@/components/IdlePrefetch', () => ({ default: () => null }));
vi.mock('../FamilySection', () => ({ default: () => null }));

import ProfilePage from '../page';

const renderPage = () =>
  render(
    <NextIntlClientProvider locale="ru" messages={ru}>
      <ProfilePage />
    </NextIntlClientProvider>,
  );
const row = () => screen.getByTestId('profile-language-row');

beforeEach(() => {
  localeSwitch.switchLocale.mockClear();
  localeSwitch.isSwitching = false;
  trackMock.mockClear();
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: { ...window.location, pathname: '/profile' },
  });
});
afterEach(cleanup);

describe('profile language row', () => {
  it('shows the language label and the current language name', () => {
    renderPage();
    expect(row().textContent).toContain('Язык');
    expect(row().textContent).toContain('Русский');
  });

  it('sits above the account-link card', () => {
    renderPage();
    const linkCard = screen.getByText(ru.gamification.notLinkedTitle);
    expect(row().compareDocumentPosition(linkCard) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('opens a sheet with the three languages, the current one ticked', () => {
    renderPage();
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(row());
    const dialog = screen.getByRole('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    const options = within(dialog).getAllByRole('radio');
    expect(options.map((o) => o.textContent)).toEqual(['English', 'Русский', 'Қазақша']);
    const current = within(dialog).getByRole('radio', { name: 'Русский' });
    expect(current.getAttribute('aria-checked')).toBe('true');
    expect(current.querySelector('[data-testid="language-tick"]')).not.toBeNull();
    expect(within(dialog).getAllByTestId('language-tick')).toHaveLength(1);
  });

  it('switches through the locale provider and closes the sheet', () => {
    renderPage();
    fireEvent.click(row());
    fireEvent.click(screen.getByRole('radio', { name: 'Қазақша' }));
    expect(localeSwitch.switchLocale).toHaveBeenCalledWith('kz');
    expect(trackMock).toHaveBeenCalledWith('language_switched', { from: 'ru', to: 'kz', surface: 'profile' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('closes on Escape and on backdrop tap, returning focus to the row', () => {
    renderPage();
    fireEvent.click(row());
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(row());

    fireEvent.click(row());
    fireEvent.click(screen.getByTestId('language-sheet-backdrop'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(localeSwitch.switchLocale).not.toHaveBeenCalled();
  });

  it('disables the options while a switch is in flight', () => {
    localeSwitch.isSwitching = true;
    renderPage();
    fireEvent.click(row());
    for (const o of screen.getAllByRole('radio')) expect((o as HTMLButtonElement).disabled).toBe(true);
  });
});
