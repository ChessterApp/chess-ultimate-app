import { NextRequest, NextResponse } from 'next/server';
import { clerkClient } from '@clerk/nextjs/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { invalidateAccessCache } from '@/lib/access-cache';
import { ACTIVE_STATUSES } from '@/lib/subscription-status';
import { verifyWhopSignature } from './verify';
import { mapStatus, parseWhopEvent, planTypeFor, type WhopEvent } from './parse';
import { isRefundEvent, processRefundPayload } from '@/lib/refunds';

// PRD §6.1 — Whop v1 webhook handler (Standard Webhooks signatures).
//
// We read the raw text body before parsing JSON so the signature check works
// on the exact bytes Whop signed. JSON.parse only after verification passes.

const SUBSCRIPTION_EVENTS = new Set([
  'membership.activated',
  'membership.deactivated',
  'membership.updated',
  'payment.succeeded',
]);

export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const verifyRes = verifyWhopSignature(
    rawBody,
    {
      id: req.headers.get('webhook-id'),
      timestamp: req.headers.get('webhook-timestamp'),
      signature: req.headers.get('webhook-signature'),
    },
    process.env.WHOP_WEBHOOK_SECRET,
  );

  if (!verifyRes.ok) {
    if (verifyRes.reason === 'no_secret') {
      // Fail closed — refuse to process anything until env is wired.
      console.error('[Whop Webhook] WHOP_WEBHOOK_SECRET not set — rejecting');
      return NextResponse.json(
        { ok: false, error: 'webhook_not_configured' },
        { status: 500 },
      );
    }
    console.warn('[Whop Webhook] signature rejected:', verifyRes.reason);
    return NextResponse.json(
      { ok: false, error: 'invalid_signature' },
      { status: 401 },
    );
  }

  let body: Record<string, unknown>;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ ok: false, error: 'bad_json' }, { status: 400 });
  }

  const event = parseWhopEvent(body);
  try {
    console.log(
      '[Whop Webhook]',
      event.type,
      'kind=',
      event.metadata.kind,
      JSON.stringify(body).slice(0, 300),
    );

    if (isRefundEvent(event.type)) {
      const res = await handleRefund(body);
      await logEvent(event.type, body, null);
      return res;
    }

    if (!SUBSCRIPTION_EVENTS.has(event.type)) {
      console.log('[Whop Webhook] ignoring unhandled event type', event.type);
      await logEvent(event.type, body, null);
      return NextResponse.json({ ok: true, ignored: event.type });
    }

    if (event.metadata.kind === 'org_subscription') {
      const res = await handleOrgSubscription(event, body);
      await logEvent(event.type, body, null);
      return res;
    }

    return await handleIndividualSubscription(event, body);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'unknown';
    console.error('[Whop Webhook] Error:', msg);
    await logEvent(event.type, body, null);
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}

/** Record every verified event. Never throws — logging must not 500 the hook. */
async function logEvent(
  eventType: string,
  body: Record<string, unknown>,
  subscriptionId: string | null,
) {
  try {
    const { error } = await supabaseAdmin.from('subscription_events').insert({
      subscription_id: subscriptionId,
      event_type: eventType,
      event_data: body,
    });
    if (error) console.error('[Whop Webhook] event log error:', error);
  } catch (err) {
    console.error('[Whop Webhook] event log threw:', err);
  }
}

// ─── Individual subscription path ───────────────────────────────────────────

type SubscriptionRow = { id: string; clerk_user_id: string | null };

const isLinked = (clerkUserId: string | null | undefined): clerkUserId is string =>
  !!clerkUserId && clerkUserId !== 'unknown';

async function findSubscription(
  column: 'whop_membership_id' | 'clerk_user_id',
  value: string,
): Promise<SubscriptionRow | null> {
  const { data } = await supabaseAdmin
    .from('subscriptions')
    .select('id, clerk_user_id')
    .eq(column, value)
    .maybeSingle();
  return (data as SubscriptionRow | null) ?? null;
}

async function handleIndividualSubscription(
  event: WhopEvent,
  body: Record<string, unknown>,
) {
  const { membershipId, planId } = event;
  if (!membershipId) {
    await logEvent(event.type, body, null);
    return NextResponse.json({ ok: true, message: 'No membership ID, skipped' });
  }

  const fields: Record<string, unknown> = {
    whop_membership_id: membershipId,
    status: mapStatus(event.type, event.status),
    updated_at: new Date().toISOString(),
  };
  if (event.whopUserId) fields.whop_user_id = event.whopUserId;
  if (planId) {
    fields.plan_id = planId;
    fields.plan_type = planTypeFor(planId);
  }
  if (fields.status === 'canceled') fields.canceled_at = fields.updated_at;

  // Renewals and status changes usually carry no clerk id: the existing row's
  // link is the source of truth and is never overwritten.
  let row = await findSubscription('whop_membership_id', membershipId);
  let clerkUserId = isLinked(row?.clerk_user_id) ? row.clerk_user_id : null;
  if (!clerkUserId) {
    clerkUserId = await resolveClerkUserId(event);
    if (clerkUserId) fields.clerk_user_id = clerkUserId;
  }

  if (!row && !clerkUserId) {
    console.error(
      '[Whop Webhook] UNLINKED membership — no clerk user resolved, no row written',
      membershipId,
      event.type,
    );
    await logEvent(event.type, body, null);
    return NextResponse.json({ ok: true, kind: 'individual', linked: false });
  }

  // A returning subscriber already owns a row (clerk_user_id is unique):
  // move it onto the new membership instead of inserting a duplicate — but
  // only for a live membership, so a stray deactivation of some other
  // membership can't take over the user's current plan.
  if (!row && clerkUserId) {
    row = await findSubscription('clerk_user_id', clerkUserId);
    if (row && !ACTIVE_STATUSES.has(fields.status as string)) {
      console.warn('[Whop Webhook] not moving user row onto inactive membership', membershipId);
      await logEvent(event.type, body, null);
      return NextResponse.json({ ok: true, kind: 'individual', linked: false });
    }
  }

  const { data: written, error } = row
    ? await supabaseAdmin
        .from('subscriptions')
        .update(fields)
        .eq('id', row.id)
        .select('id')
        .maybeSingle()
    : await supabaseAdmin
        .from('subscriptions')
        .insert({ plan_id: 'unknown', ...fields })
        .select('id')
        .maybeSingle();
  if (error) console.error('[Whop Webhook] subscription write error:', error);

  // A personal plan overrides a frozen/expired school membership.
  invalidateAccessCache(clerkUserId);

  const subscriptionId = (written as { id: string } | null)?.id ?? row?.id ?? null;
  await logEvent(event.type, body, subscriptionId);
  return NextResponse.json({ ok: true, kind: 'individual', linked: true });
}

/**
 * Event metadata → Whop user email → Clerk user with that email.
 * (The existing-row step happens in the caller.)
 */
async function resolveClerkUserId(event: WhopEvent): Promise<string | null> {
  const fromMetadata = event.metadata.clerk_user_id;
  if (typeof fromMetadata === 'string' && isLinked(fromMetadata)) return fromMetadata;

  const email = event.email || (await fetchWhopEmail(event));
  if (!email) return null;
  try {
    const clerk = await clerkClient();
    const { data } = await clerk.users.getUserList({ emailAddress: [email], limit: 2 });
    if (data.length === 1) return data[0].id;
    if (data.length > 1) console.error('[Whop Webhook] ambiguous Clerk email match', email);
  } catch (err) {
    console.error('[Whop Webhook] Clerk email lookup failed:', err);
  }
  return null;
}

async function fetchWhopEmail(event: WhopEvent): Promise<string | undefined> {
  const apiKey = process.env.WHOP_API_KEY;
  if (!apiKey) return undefined;
  const memberId = (event.data.member as Record<string, unknown> | undefined)?.id;
  const paths = [
    typeof memberId === 'string' ? `members/${memberId}` : null,
    event.whopUserId ? `users/${event.whopUserId}` : null,
  ];
  for (const path of paths) {
    if (!path) continue;
    try {
      const res = await fetch(`https://api.whop.com/api/v1/${path}`, {
        headers: { Authorization: `Bearer ${apiKey}` },
      });
      if (!res.ok) continue;
      const json = (await res.json()) as Record<string, unknown>;
      const email =
        json.email ?? (json.user as Record<string, unknown> | undefined)?.email;
      if (typeof email === 'string' && email) return email;
    } catch (err) {
      console.warn('[Whop Webhook] Whop user lookup failed:', path, err);
    }
  }
  return undefined;
}

// ─── Org subscription path (PRD §6.1) ───────────────────────────────────────

async function handleOrgSubscription(
  { type: event, metadata, membershipId, status, whopUserId, planId }: WhopEvent,
  body: Record<string, unknown>,
) {
  const orgId = metadata.org_id as string | undefined;
  const tier = (metadata.tier as string | undefined) || 'starter';
  const billingCycle =
    (metadata.billing_cycle as string | undefined) || 'monthly';

  if (!orgId || !membershipId) {
    console.warn('[Whop Webhook] org_subscription missing org_id/membership');
    return NextResponse.json(
      { ok: true, message: 'missing org_id or membership_id, skipped' },
    );
  }

  // PRD §11.2 #8 — annual prorate.
  // For `membership.updated` we honour the new plan + cycle and reflect the
  // prorated next-charge amount (when Whop sends it) into organization_billing.
  // On deactivation / cancel we keep the row (audit) but suspend the org.
  const isUpdated = event === 'membership.updated';
  const isCanceled =
    event === 'membership.deactivated' || mapStatus(event, status) === 'canceled';

  const orgStatus = computeOrgStatus(event, status);
  const proratedNextCharge = extractProratedAmount(body);

  const billingRow: Record<string, unknown> = {
    organization_id: orgId,
    plan: tier,
    billing_cycle: billingCycle,
    whop_membership_id: membershipId,
    whop_user_id: whopUserId,
    whop_plan_id: planId,
  };
  if (proratedNextCharge != null) {
    billingRow.next_charge_amount_cents = proratedNextCharge;
  }
  if (isCanceled) {
    billingRow.canceled_at = new Date().toISOString();
  }

  const { error: billErr } = await supabaseAdmin
    .from('organization_billing')
    .upsert(billingRow, { onConflict: 'organization_id' });
  if (billErr) {
    console.error('[Whop Webhook] org billing upsert error:', billErr);
  }

  const { error: orgErr } = await supabaseAdmin
    .from('organizations')
    .update({ status: orgStatus })
    .eq('id', orgId);
  if (orgErr) {
    console.error('[Whop Webhook] org status update error:', orgErr);
  }

  return NextResponse.json({
    ok: true,
    kind: 'org_subscription',
    event,
    updated: isUpdated,
    canceled: isCanceled,
    prorated_next_charge_cents: proratedNextCharge,
  });
}

export function computeOrgStatus(event: string, whopStatus?: string): string {
  if (event === 'membership.deactivated') return 'suspended';
  if (
    whopStatus === 'active' ||
    whopStatus === 'completed' ||
    whopStatus === 'trialing'
  ) {
    return 'active';
  }
  return 'suspended';
}

// ─── Refund path (PRD §11.3 #4) ─────────────────────────────────────────────

async function handleRefund(body: Record<string, unknown>) {
  const client = {
    selectExisting: async (eventId: string) => {
      const { data } = await supabaseAdmin
        .from('organization_refunds')
        .select('id, organization_id, amount_cents')
        .eq('whop_event_id', eventId)
        .maybeSingle();
      return data;
    },
    insertRefund: async (row: Record<string, unknown>) => {
      await supabaseAdmin
        .from('organization_refunds')
        .upsert(row, { onConflict: 'whop_event_id', ignoreDuplicates: true });
    },
    insertAudit: async (row: Record<string, unknown>) => {
      await supabaseAdmin
        .from('organization_billing_audit')
        .upsert(row, {
          onConflict: 'event_kind,event_source_id',
          ignoreDuplicates: true,
        });
    },
    stampBilling: async (orgId: string, amountCents: number, ts: string) => {
      await supabaseAdmin
        .from('organization_billing')
        .upsert(
          {
            organization_id: orgId,
            last_refund_at: ts,
            last_refund_amount_cents: amountCents,
          },
          { onConflict: 'organization_id' },
        );
    },
  };

  const result = await processRefundPayload(body, client);
  return NextResponse.json({ ok: true, kind: 'refund', ...result });
}

export function extractProratedAmount(body: Record<string, unknown>): number | null {
  // Whop's `subscription.updated` payload typically carries the next charge
  // amount under data.next_billing_amount_cents OR data.prorated_amount_cents
  // depending on plan type. Try both, fall back to null.
  const data = (body.data as Record<string, unknown>) || {};
  const candidates = [
    'prorated_next_charge_cents',
    'next_billing_amount_cents',
    'prorated_amount_cents',
  ];
  for (const k of candidates) {
    const raw = data[k];
    if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
    if (typeof raw === 'string') {
      const n = Number(raw);
      if (Number.isFinite(n)) return n;
    }
  }
  return null;
}
