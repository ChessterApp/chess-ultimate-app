// Per-org price copy. The message files carry the chesster.io USD prices; an
// org with its own offers maps each USD figure in the price blocks to its own
// amount. Applied at request-config time (next to `{appName}` substitution) so
// server `getTranslations` and client `useTranslations` both see it, and no
// override data ships to the client as an extra namespace.

type Messages = Record<string, unknown>;

const NBSP = ' ';

/** `2900` → `2 900 ₸` (U+00A0 between thousands and before the sign). */
export function formatKzt(amount: number): string {
  return `${String(amount).replace(/\B(?=(\d{3})+(?!\d))/g, NBSP)}${NBSP}₸`;
}

const PRICE_BLOCKS = [
  ['access', 'upgrade'],
  ['onboarding', 'paywall'],
  ['onboarding', 'paywall1'],
];

// Chess Empire offers (Alex, 2026-12-24): checkout is a WhatsApp chat, so this
// is display copy only.
const ORG_PRICES: Record<string, Record<string, string>> = {
  'chess-empire': {
    $0: formatKzt(0),
    '$5.90': formatKzt(2900),
    '$9.90': formatKzt(9800),
    '$49.90': formatKzt(95000),
    '$4.16': formatKzt(Math.round(95000 / 12)),
  },
};

function replacePrices(block: unknown, prices: Record<string, string>): unknown {
  if (block === null || typeof block !== 'object') return block;
  const out: Messages = {};
  for (const [k, v] of Object.entries(block as Messages)) {
    out[k] = typeof v === 'string' ? v.replace(/\$\d+(?:\.\d+)?/g, m => prices[m] ?? m) : v;
  }
  return out;
}

/** Returns `messages` with the org's prices, copying only the touched branches. */
export function applyOrgPrices<T extends Messages>(messages: T, slug: string | null): T {
  const prices = slug ? ORG_PRICES[slug] : undefined;
  if (!prices) return messages;
  const out: Messages = { ...messages };
  for (const [ns, key] of PRICE_BLOCKS) {
    const parent = out[ns] as Messages | undefined;
    if (!parent || !(key in parent)) continue;
    out[ns] = { ...parent, [key]: replacePrices(parent[key], prices) };
  }
  return out as T;
}
