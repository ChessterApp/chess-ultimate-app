import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { LEGAL_ADDRESS, LEGAL_NAME, SUPPORT_EMAIL, SUPPORT_PHONE, SUPPORT_PHONE_HREF } from '@/lib/legal';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('contactPage');
  return { title: t('metaTitle'), description: t('metaDescription') };
}

export default async function ContactPage() {
  const t = await getTranslations('contactPage');
  const linkClass = 'font-semibold text-purple-600 underline';

  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-10 text-gray-800">
      <h1 className="text-3xl font-bold text-gray-900">{t('title')}</h1>
      <p className="mt-6">{t('intro', { legalName: LEGAL_NAME })}</p>

      <dl className="mt-8 space-y-4">
        <div>
          <dt className="text-sm text-gray-500">{t('company')}</dt>
          <dd className="font-semibold text-gray-900">{LEGAL_NAME}</dd>
          {LEGAL_ADDRESS && <dd>{LEGAL_ADDRESS}</dd>}
        </div>
        <div>
          <dt className="text-sm text-gray-500">{t('phone')}</dt>
          <dd>
            <a href={SUPPORT_PHONE_HREF} className={linkClass}>{SUPPORT_PHONE}</a>
          </dd>
        </div>
        <div>
          <dt className="text-sm text-gray-500">{t('email')}</dt>
          <dd>
            <a href={`mailto:${SUPPORT_EMAIL}`} className={linkClass}>{SUPPORT_EMAIL}</a>
          </dd>
        </div>
      </dl>

      <p className="mt-8">
        {t.rich('legal', {
          privacy: (chunks) => <Link href="/privacy" className={linkClass}>{chunks}</Link>,
          terms: (chunks) => <Link href="/terms" className={linkClass}>{chunks}</Link>,
        })}
      </p>
    </main>
  );
}
