import { cache } from 'react';
import { headers } from 'next/headers';

import { siteThemeFor } from '@/theme/site-theme';
import type { SiteTheme } from '@/theme/brand';

/** The current request's theme, from the Host header and middleware's `x-org-slug`. */
export const getSiteTheme = cache(async (): Promise<SiteTheme> => {
  const h = await headers();
  return siteThemeFor(h.get('x-forwarded-host') || h.get('host'), h.get('x-org-slug'));
});
