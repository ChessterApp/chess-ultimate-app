'use client';

/**
 * The "membership paused" screen a frozen/expired member sees instead of any
 * page (rendered in place by `MembershipGate`, and at `/paused` where the
 * server guards redirect). It keeps the ways out: continue with a personal
 * plan (`policy.upgradePath` — a personal subscription lifts the pause), check
 * again once the school reactivates them (re-reads the membership, which is
 * never cached while paused, so access returns on that very request), sign
 * out, and delete the account (app stores require it to stay reachable).
 */
import { useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useClerk } from '@clerk/nextjs';
import { PauseCircle } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useMembership } from '@/components/providers/MembershipProvider';

export default function MembershipPaused() {
  const t = useTranslations('access');
  const { policy } = useMembership();
  const router = useRouter();
  const { signOut } = useClerk();
  const [checking, startCheck] = useTransition();
  const isExpired = policy.reason === 'expired';

  return (
    <main
      className="mx-auto flex min-h-screen w-full max-w-md flex-col items-center justify-center gap-4 px-4 py-10 text-center"
      data-testid="membership-paused"
    >
      <div className="flex h-14 w-14 items-center justify-center rounded-full bg-purple-100 text-purple-600 dark:bg-purple-900/40 dark:text-purple-300">
        <PauseCircle className="h-7 w-7" />
      </div>
      <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">
        {t(isExpired ? 'hub.expiredTitle' : 'hub.frozenTitle')}
      </h1>
      <p className="text-sm text-gray-500 dark:text-gray-400">
        {t(isExpired ? 'hub.expiredStatus' : 'paused.frozenBody')}
      </p>
      {!isExpired && (
        <p className="text-sm text-gray-500 dark:text-gray-400">{t('contactSchool')}</p>
      )}

      {policy.upgradePath && (
        <Link
          href={policy.upgradePath}
          className="mt-2 inline-flex w-full items-center justify-center rounded-full bg-purple-600 px-6 py-3 text-base font-bold text-white shadow-lg transition-transform hover:scale-105 active:scale-95"
        >
          {t(isExpired ? 'keepGoingCta' : 'continueCta')}
        </Link>
      )}
      <button
        type="button"
        onClick={() => startCheck(() => router.refresh())}
        disabled={checking}
        className="inline-flex w-full items-center justify-center rounded-full border border-gray-300 px-6 py-3 text-base font-semibold text-gray-700 disabled:opacity-60 dark:border-gray-600 dark:text-gray-200"
      >
        {t('paused.checkAgain')}
      </button>
      <button
        type="button"
        onClick={() => signOut({ redirectUrl: '/sign-in' })}
        className="text-sm text-gray-400 underline hover:text-gray-600 dark:text-gray-500"
      >
        {t('paused.signOut')}
      </button>
      <nav className="flex gap-4 text-xs text-gray-400 dark:text-gray-500">
        <Link href="/delete-account" className="underline hover:text-gray-600">
          {t('paused.deleteAccount')}
        </Link>
        <Link href="/privacy" className="underline hover:text-gray-600">
          {t('paused.privacy')}
        </Link>
        <Link href="/terms" className="underline hover:text-gray-600">
          {t('paused.terms')}
        </Link>
      </nav>
    </main>
  );
}
