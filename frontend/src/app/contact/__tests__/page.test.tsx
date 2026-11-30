// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { createTranslator } from 'next-intl';

import en from '../../../../messages/en.json';

vi.mock('next-intl/server', () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: 'en', messages: en, namespace: namespace as 'contactPage' }),
}));

import ContactPage, { generateMetadata } from '../page';

describe('/contact', () => {
  it('shows the legal name, working phone, email and legal links', async () => {
    render(await ContactPage());

    expect(screen.getByRole('heading', { level: 1, name: 'Contact us' })).toBeTruthy();
    expect(screen.getByText(/a product of Chess Empire Online TOO/)).toBeTruthy();
    expect(screen.getByText('Chess Empire Online TOO')).toBeTruthy();
    expect(screen.getByRole('link', { name: '+7 747 588 3457' }).getAttribute('href')).toBe('tel:+77475883457');
    expect(screen.getByRole('link', { name: 'support@chesster.io' }).getAttribute('href')).toBe(
      'mailto:support@chesster.io',
    );
    expect(screen.getByRole('link', { name: 'Privacy Policy' }).getAttribute('href')).toBe('/privacy');
    expect(screen.getByRole('link', { name: 'Terms of Service' }).getAttribute('href')).toBe('/terms');
  });

  it('exports title and description metadata', async () => {
    expect(await generateMetadata()).toEqual({
      title: 'Contact — Chesster',
      description: expect.stringContaining('Chesster'),
    });
  });
});
