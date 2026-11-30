import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { LEGAL_NAME, SUPPORT_EMAIL, SUPPORT_PHONE, SUPPORT_PHONE_HREF } from '@/lib/legal';

const LAST_UPDATED = '2026-11-30';

const SECTIONS = [
  'provider',
  'account',
  'subscriptions',
  'use',
  'messages',
  'content',
  'coach',
  'liability',
  'changes',
  'law',
] as const;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('terms');
  return { title: t('metaTitle'), description: t('metaDescription') };
}

export default async function TermsPage() {
  const t = await getTranslations('terms');

  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-10 text-gray-800">
      <h1 className="text-3xl font-bold text-gray-900">{t('title')}</h1>
      <p className="mt-2 text-sm text-gray-500">{t('lastUpdated', { date: LAST_UPDATED })}</p>
      <p className="mt-6">{t('intro')}</p>

      {SECTIONS.map((key) => (
        <section key={key} className="mt-8">
          <h2 className="text-xl font-semibold text-gray-900">{t(`sections.${key}.title`)}</h2>
          <p className="mt-2 leading-relaxed">{t(`sections.${key}.body`, { legalName: LEGAL_NAME })}</p>
        </section>
      ))}

      <section className="mt-8">
        <h2 className="text-xl font-semibold text-gray-900">{t('contact.title')}</h2>
        <div className="mt-2 leading-relaxed">
          <p>{t('contact.body', { legalName: LEGAL_NAME })}</p>
          <p className="mt-1">
            <a href={`mailto:${SUPPORT_EMAIL}`} className="font-semibold text-purple-600 underline">
              {SUPPORT_EMAIL}
            </a>
            {' · '}
            <a href={SUPPORT_PHONE_HREF} className="font-semibold text-purple-600 underline">
              {SUPPORT_PHONE}
            </a>
          </p>
          <p className="mt-4">
            <Link href="/privacy" className="font-semibold text-purple-600 underline">
              {t('contact.privacyLink')}
            </Link>
          </p>
        </div>
      </section>
    </main>
  );
}
