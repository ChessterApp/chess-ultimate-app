// Staging hosts serve held Vercel builds for pre-promotion smoke tests. For
// host *classification* (apex? tenant slug?) each one must behave exactly like
// the production host it stands in for — otherwise `staging.chesster.io` reads
// as a school tenant called "staging". Only classify with this; never rewrite
// the Host header itself (Clerk builds its URLs from it).
//
// No imports: used from edge middleware, node server components and the browser.

export const STAGING_HOST_ALIASES: Readonly<Record<string, string>> = {
  'staging.chesster.io': 'chesster.io',
  'staging-ce.chesster.io': 'chess-empire.chesster.io',
};

/** Bare, lowercased host with staging aliases mapped to their production host. */
export function canonicalHost(host: string | null | undefined): string {
  if (!host) return '';
  const bare = host.split(':')[0].toLowerCase();
  return STAGING_HOST_ALIASES[bare] ?? bare;
}
