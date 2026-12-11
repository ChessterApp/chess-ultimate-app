import { canonicalHost } from '@/lib/staging-hosts';
import type { SiteTheme } from './brand';

export const CHESS_EMPIRE_HOST = 'chess-empire.chesster.io';
export const CHESS_EMPIRE_SLUG = 'chess-empire';

/**
 * The theme a request renders in. The Host header alone decides on chess-empire.chesster.io
 * (and its staging alias), so the theme never depends on the backend org lookup — Vercel
 * renders it even when that lookup fails. The org slug (set by middleware from the subdomain
 * or a custom domain) covers Chess Empire on any other host, e.g. `localhost?org=chess-empire`.
 */
export function siteThemeFor(host: string | null | undefined, orgSlug: string | null | undefined): SiteTheme {
  if (canonicalHost(host) === CHESS_EMPIRE_HOST || orgSlug === CHESS_EMPIRE_SLUG) return 'chess-empire';
  return 'chesster';
}
