import { checkoutMode, planWhatsAppLink, type PlanKey } from '@/lib/whatsapp-contact';

/**
 * Start checkout for a personal plan (PlanPicker, onboarding paywall). In
 * WhatsApp mode this opens the Chess Empire chat; in Whop mode it POSTs to
 * `/api/whop/checkout` and follows the returned URL (signed-out → sign-in).
 * `price` is the plan price the visitor was shown (`access.planPrice.*`); the
 * WhatsApp message quotes it. Resolves true when the page is navigating away.
 */
export async function startPlanCheckout(plan: PlanKey, price?: string): Promise<boolean> {
  if (checkoutMode() === 'whatsapp') {
    window.location.href = planWhatsAppLink(plan, window.location.host, price);
    return true;
  }

  const planIds: Record<PlanKey, string | undefined> = {
    weekly: process.env.NEXT_PUBLIC_WHOP_WEEKLY_PLAN,
    monthly: process.env.NEXT_PUBLIC_WHOP_MONTHLY_PLAN,
    yearly: process.env.NEXT_PUBLIC_WHOP_YEARLY_PLAN,
  };
  const planId = planIds[plan];
  if (!planId) return false;

  const res = await fetch('/api/whop/checkout', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ planId }),
  });
  if (res.status === 401) {
    // Checkout needs the Clerk id — sign in, then come back here.
    const back = window.location.pathname + window.location.search;
    window.location.href = `/sign-in?redirect_url=${encodeURIComponent(back)}`;
    return true;
  }
  const data = await res.json();
  if (data.checkoutUrl) {
    window.location.href = data.checkoutUrl;
    return true;
  }
  return false;
}
