'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';

import { useWizard } from '@/components/school-onboarding/WizardState';
import { PartyPopper } from 'lucide-react';

export default function StepDone() {
  const { payload } = useWizard();
  const t = useTranslations('schoolOnboarding.done');
  const slug = payload.slug || 'yourschool';
  const tier = payload.tier
    ? payload.tier.charAt(0).toUpperCase() + payload.tier.slice(1)
    : t('starterFallback');
  const invitedCount = (payload.invites || []).length;

  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center px-4 sm:px-6 py-12 sm:py-20">
      <div className="max-w-lg w-full bg-white rounded-2xl border border-gray-200 shadow-sm p-4 sm:p-8 text-center">
        <PartyPopper className="h-10 w-10 mx-auto text-purple-600" aria-hidden />
        <h1 className="mt-4 text-2xl font-bold">
          {payload.school_name
            ? t('headlineNamed', { schoolName: payload.school_name })
            : t('headlineFallback')}
        </h1>
        <dl className="mt-6 grid grid-cols-2 gap-4 text-sm text-left">
          <div>
            <dt className="text-gray-500">{t('platform')}</dt>
            <dd className="font-mono">{slug}.chesster.io</dd>
          </div>
          <div>
            <dt className="text-gray-500">{t('plan')}</dt>
            <dd>{tier} · {payload.billing_cycle || t('cycleFallbackMonthly')}</dd>
          </div>
          <div>
            <dt className="text-gray-500">{t('studentsInvited')}</dt>
            <dd>{invitedCount}</dd>
          </div>
          <div>
            <dt className="text-gray-500">{t('admin')}</dt>
            <dd>
              <a
                href={`https://${slug}.chesster.io/admin`}
                className="text-purple-600 hover:underline"
              >
                {slug}.chesster.io/admin
              </a>
            </dd>
          </div>
        </dl>
        <Link
          href={`https://${slug}.chesster.io/admin`}
          className="mt-6 inline-flex items-center justify-center rounded-lg bg-purple-600 px-5 py-3 text-white font-semibold hover:bg-purple-700"
        >
          {t('takeMe')}
        </Link>
        <p className="mt-4 text-xs text-gray-500">
          {t('bookmark')}{' '}
          <a href="mailto:support@chesster.io" className="underline">
            support@chesster.io
          </a>
          .
        </p>
      </div>
    </div>
  );
}
