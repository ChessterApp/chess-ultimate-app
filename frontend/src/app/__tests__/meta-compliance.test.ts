/**
 * Meta (WhatsApp Business) website check: the public footer must name the
 * legal entity, show a working phone, and link real Privacy / Terms / Contact
 * pages that are readable signed-out.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';

import en from '../../../messages/en.json';
import ru from '../../../messages/ru.json';
import kz from '../../../messages/kz.json';

const read = (rel: string) => readFileSync(join(__dirname, '..', '..', rel), 'utf8');

describe('landing footer', () => {
  const page = read('app/page.tsx');

  it('has no dead link buttons', () => {
    expect(page).not.toMatch(/<FooterButton>/);
  });

  it.each(['/privacy', '/terms', '/contact', '/delete-account'])('links %s', (href) => {
    expect(page).toContain(`<FooterButton href="${href}">`);
  });

  it('shows the legal name, phone and email', () => {
    expect(page).toContain("t('landing.footer.copyright', { legalName: LEGAL_NAME })");
    expect(page).toContain('{SUPPORT_PHONE}');
    expect(page).toContain('href={SUPPORT_PHONE_HREF}');
    expect(page).toContain('{SUPPORT_EMAIL}');
  });

  it.each([
    ['en', en],
    ['ru', ru],
    ['kz', kz],
  ] as const)('%s copyright interpolates the legal name and every footer key resolves', (_, messages) => {
    const footer = messages.landing.footer as Record<string, string>;
    expect(footer.copyright).toContain('{legalName}');
    for (const key of Object.keys(en.landing.footer)) expect(footer[key]?.trim()).toBeTruthy();
    for (const key of page.matchAll(/landing\.footer\.(\w+)/g)) expect(footer[key[1]]).toBeTruthy();
  });
});

describe('middleware', () => {
  it.each(['/privacy', '/terms', '/contact', '/delete-account'])('%s is public', (route) => {
    expect(read('middleware.ts')).toContain(`'${route}',`);
  });
});
