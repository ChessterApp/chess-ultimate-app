import { NextRequest, NextResponse } from "next/server";
import { auth } from '@clerk/nextjs/server';
import { createWhopCheckoutUrl } from '@/lib/whop-checkout';
import { checkoutMode, planKeyForWhopPlanId, planWhatsAppLink } from '@/lib/whatsapp-contact';
import { planPrice, resolvePriceList } from '@/i18n/org-prices';

const VALID_PLANS = new Set([
  process.env.NEXT_PUBLIC_WHOP_WEEKLY_PLAN,
  process.env.NEXT_PUBLIC_WHOP_MONTHLY_PLAN,
  process.env.NEXT_PUBLIC_WHOP_YEARLY_PLAN,
]);

export async function POST(req: NextRequest) {
  // Checkout must carry the Clerk id so the webhook can link the membership.
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { planId } = await req.json();

    // Sales moved to WhatsApp: stale clients follow `checkoutUrl` to the chat.
    if (checkoutMode() === 'whatsapp') {
      const plan = planKeyForWhopPlanId(planId);
      // Same list the page was rendered with (i18n/request.ts).
      const list = resolvePriceList(req.headers.get('x-org-slug'), req.headers.get('x-vercel-ip-country'));
      return NextResponse.json({
        checkoutUrl: planWhatsAppLink(plan, req.headers.get('host'), plan && planPrice(plan, list)),
      });
    }

    if (!planId || !VALID_PLANS.has(planId)) {
      return NextResponse.json({ error: "Invalid plan" }, { status: 400 });
    }

    const checkoutUrl = await createWhopCheckoutUrl({
      planId,
      metadata: { clerk_user_id: userId },
      redirectUrl: "https://chesster.io/upgrade/success",
    });

    return NextResponse.json({ checkoutUrl });
  } catch {
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}
