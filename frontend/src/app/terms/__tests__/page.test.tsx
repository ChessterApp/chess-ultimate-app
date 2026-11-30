// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { createTranslator } from 'next-intl';

import en from '../../../../messages/en.json';

vi.mock('next-intl/server', () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: 'en', messages: en, namespace: namespace as 'terms' }),
}));

import TermsPage, { generateMetadata } from '../page';

describe('/terms', () => {
  it('renders every section with the legal entity and contacts', async () => {
    render(await TermsPage());

    expect(screen.getByRole('heading', { level: 1, name: 'Terms of Service' })).toBeTruthy();
    expect(screen.getByText('Last updated: 2026-11-30')).toBeTruthy();
    for (const heading of [
      'Who provides Chesster',
      'Your account',
      'Subscriptions and payments',
      'Acceptable use',
      'Messages and codes',
      'Our content',
      'AI coach',
      'Availability and liability',
      'Changes',
      'Governing law',
      'Contact',
    ]) {
      expect(screen.getByRole('heading', { level: 2, name: heading })).toBeTruthy();
    }
    expect(screen.getByText(/provided by Chess Empire Online TOO/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'support@chesster.io' }).getAttribute('href')).toBe(
      'mailto:support@chesster.io',
    );
    expect(screen.getByRole('link', { name: '+7 747 588 3457' }).getAttribute('href')).toBe('tel:+77475883457');
    expect(screen.getByRole('link', { name: 'Privacy Policy' }).getAttribute('href')).toBe('/privacy');
    expect(document.body.textContent).not.toMatch(/\{legalName\}/);
  });

  it('exports title and description metadata', async () => {
    expect(await generateMetadata()).toEqual({
      title: 'Terms of Service — Chesster',
      description: expect.stringContaining('Chesster'),
    });
  });
});
