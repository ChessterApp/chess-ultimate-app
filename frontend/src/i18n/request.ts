import { getRequestConfig } from 'next-intl/server';
import { cookies, headers } from 'next/headers';

import { substituteAppName } from '@/lib/i18n-substitute';
import { resolveLocale } from './detect';
import { applyPriceList, resolvePriceList } from './org-prices';


async function resolveAppName(slug: string | null): Promise<string> {
  try {
    if (!slug) return 'Chesster';
    const backendUrl = process.env.BACKEND_URL || 'http://localhost:5001';
    const res = await fetch(
      `${backendUrl}/api/admin/organizations/by-slug/${slug}`,
      { next: { revalidate: 300 }, signal: AbortSignal.timeout(3000) },
    );
    if (!res.ok) return 'Chesster';
    const data = (await res.json()) as { name?: string };
    return data.name || 'Chesster';
  } catch {
    return 'Chesster';
  }
}

export default getRequestConfig(async () => {
  const cookieStore = await cookies();
  const headerStore = await headers();
  const locale = resolveLocale(
    cookieStore.get('NEXT_LOCALE')?.value,
    headerStore.get('accept-language'),
  );

  const rawMessages = (await import(`../../messages/${locale}.json`)).default;
  const slug = headerStore.get('x-org-slug');
  const appName = await resolveAppName(slug);
  // Set by Vercel's edge from the client IP; absent on the VPS mirror (→ USD).
  const priceList = resolvePriceList(slug, headerStore.get('x-vercel-ip-country'));
  const messages = applyPriceList(substituteAppName(rawMessages, appName), priceList);

  return {
    locale,
    messages,
  };
});
