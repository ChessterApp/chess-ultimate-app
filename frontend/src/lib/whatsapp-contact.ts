/**
 * Sales go through the Chess Empire manager on WhatsApp instead of Whop
 * self-checkout. This module owns the number, the prefilled messages and the
 * checkout-mode switch: WhatsApp by default, `NEXT_PUBLIC_CHECKOUT_MODE=whop`
 * restores the Whop checkout.
 */

import { slugFromHost } from './org-name-from-host';

export type CheckoutMode = 'whatsapp' | 'whop';
export type PlanKey = 'weekly' | 'monthly' | 'yearly';

// Same number chessempire.kz uses.
const WHATSAPP_NUMBER = '77077872210';

// Russian regardless of UI locale — the manager reads these.
const PLAN_LABELS: Record<PlanKey, string> = {
  weekly: 'Неделя',
  monthly: 'Месяц',
  yearly: 'Год',
};

export function checkoutMode(): CheckoutMode {
  return process.env.NEXT_PUBLIC_CHECKOUT_MODE === 'whop' ? 'whop' : 'whatsapp';
}

export function whatsappLink(text: string): string {
  return `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(text)}`;
}

/** Brand the subscriber sees on this host: Chess Empire on its host, else Chesster. */
function brandForHost(host?: string | null): string {
  return slugFromHost(host) === 'chess-empire' ? 'Chess Empire' : 'Chesster';
}

/** `price` is the quoted plan price (`access.planPrice.*`), so the manager sees it. */
export function subscriptionMessage(plan?: PlanKey, host?: string | null, price?: string): string {
  const label = plan ? ` (план: ${PLAN_LABELS[plan]}${price ? `, ${price}` : ''})` : '';
  return `Здравствуйте! Хочу оформить подписку ${brandForHost(host)}${label}.`;
}

export function planWhatsAppLink(plan?: PlanKey, host?: string | null, price?: string): string {
  return whatsappLink(subscriptionMessage(plan, host, price));
}

export function schoolWhatsAppLink(): string {
  return whatsappLink('Здравствуйте! Хочу подключить школу к Chesster.');
}

/** Map a Whop plan id (as sent by already-deployed clients) back to its plan. */
export function planKeyForWhopPlanId(planId: unknown): PlanKey | undefined {
  if (typeof planId !== 'string' || !planId) return undefined;
  if (planId === process.env.NEXT_PUBLIC_WHOP_WEEKLY_PLAN) return 'weekly';
  if (planId === process.env.NEXT_PUBLIC_WHOP_MONTHLY_PLAN) return 'monthly';
  if (planId === process.env.NEXT_PUBLIC_WHOP_YEARLY_PLAN) return 'yearly';
  return undefined;
}
