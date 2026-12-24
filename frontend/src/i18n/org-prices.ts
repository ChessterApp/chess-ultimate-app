// Plan price lists. The message files carry price tokens (`{priceWeekly}` …) in
// the price blocks; each request picks one hand-set list (no exchange rates) by
// org and visitor country and fills the tokens in at request-config time (next
// to `{appName}` substitution), so server `getTranslations` and client
// `useTranslations` both see it. `access.planPrice.*` carries the bare
// per-plan price that the WhatsApp subscribe message quotes, so the page and
// the message cannot diverge.
//
// To add a third list (e.g. RUB, EUR): add its id to `PriceListId`, its row to
// `PRICE_LISTS`, and the countries that see it to `COUNTRY_PRICE_LISTS`.

import type { PlanKey } from '@/lib/whatsapp-contact';

type Messages = Record<string, unknown>;

export type PriceListId = 'kzt' | 'usd';

interface PriceList {
  weekly: string;
  monthly: string;
  yearly: string;
  /** Yearly price per month, shown under the yearly plan. */
  perMonth: string;
  /** Trial button ("Try for $0"). */
  free: string;
}

const NBSP = '\u00a0';

/** `2900` → `2 900 ₸` (U+00A0 between thousands and before the sign). */
export function formatKzt(amount: number): string {
  return `${String(amount).replace(/\B(?=(\d{3})+(?!\d))/g, NBSP)}${NBSP}₸`;
}

// Alex, 2026-12-24. Checkout is a WhatsApp chat, so these are display prices.
const PRICE_LISTS: Record<PriceListId, PriceList> = {
  kzt: {
    weekly: formatKzt(2900),
    monthly: formatKzt(9800),
    yearly: formatKzt(95000),
    perMonth: formatKzt(Math.round(95000 / 12)),
    free: formatKzt(0),
  },
  usd: {
    weekly: '$5.99',
    monthly: '$19',
    yearly: '$199',
    perMonth: '$16.58',
    free: '$0',
  },
};

/** Orgs with one list for every visitor. */
const ORG_PRICE_LISTS: Record<string, PriceListId> = {
  'chess-empire': 'kzt',
};

/** ISO 3166-1 alpha-2 → list; every other country gets the default. */
const COUNTRY_PRICE_LISTS: Record<string, PriceListId> = {
  KZ: 'kzt',
};

const DEFAULT_PRICE_LIST: PriceListId = 'usd';

/** `country` is the raw `x-vercel-ip-country` value (may be missing or junk). */
export function resolvePriceList(slug: string | null, country: string | null | undefined): PriceListId {
  const orgList = slug ? ORG_PRICE_LISTS[slug] : undefined;
  if (orgList) return orgList;
  const code = (country ?? '').trim().toUpperCase();
  return COUNTRY_PRICE_LISTS[code] ?? DEFAULT_PRICE_LIST;
}

export function planPrice(plan: PlanKey, list: PriceListId): string {
  return PRICE_LISTS[list][plan];
}

const PRICE_BLOCKS = [
  ['access', 'upgrade'],
  ['onboarding', 'paywall'],
  ['onboarding', 'paywall1'],
  ['access', 'planPrice'],
];

const TOKENS: Record<string, keyof PriceList> = {
  '{priceWeekly}': 'weekly',
  '{priceMonthly}': 'monthly',
  '{priceYearly}': 'yearly',
  '{pricePerMonth}': 'perMonth',
  '{priceFree}': 'free',
};

function fillPrices(value: unknown, prices: PriceList): unknown {
  if (typeof value === 'string') {
    return value.replace(/\{price[A-Za-z]+\}/g, m => (m in TOKENS ? prices[TOKENS[m]] : m));
  }
  if (value === null || typeof value !== 'object') return value;
  const out: Messages = {};
  for (const [k, v] of Object.entries(value as Messages)) out[k] = fillPrices(v, prices);
  return out;
}

/** Returns `messages` with the list's prices, copying only the touched branches. */
export function applyPriceList<T extends Messages>(messages: T, list: PriceListId): T {
  const prices = PRICE_LISTS[list];
  const out: Messages = { ...messages };
  for (const [ns, key] of PRICE_BLOCKS) {
    const parent = out[ns] as Messages | undefined;
    if (!parent || !(key in parent)) continue;
    out[ns] = { ...parent, [key]: fillPrices(parent[key], prices) };
  }
  return out as T;
}
