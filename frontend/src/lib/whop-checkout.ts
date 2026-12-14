/**
 * Create a Whop v1 checkout configuration server-side so the checkout carries
 * our metadata (clerk_user_id, org id …) through to the payment and webhook.
 * Returns its `purchase_url`. If the API call fails, falls back to the plain
 * `whop.com/checkout/<plan>` URL with metadata query params so checkout never
 * breaks.
 */

const WHOP_CHECKOUT_CONFIGURATIONS_URL =
  'https://api.whop.com/api/v1/checkout_configurations';

export async function createWhopCheckoutUrl({
  planId,
  metadata,
  redirectUrl,
}: {
  planId: string;
  metadata: Record<string, string>;
  redirectUrl: string;
}): Promise<string> {
  const apiKey = process.env.WHOP_API_KEY;
  if (apiKey) {
    try {
      const res = await fetch(WHOP_CHECKOUT_CONFIGURATIONS_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          plan_id: planId,
          metadata,
          redirect_url: redirectUrl,
        }),
      });
      const json = res.ok ? ((await res.json()) as { purchase_url?: unknown }) : null;
      if (typeof json?.purchase_url === 'string' && json.purchase_url) {
        return json.purchase_url;
      }
      console.warn('[whop-checkout] checkout configuration failed', res.status);
    } catch (err) {
      console.warn('[whop-checkout] checkout configuration threw', err);
    }
  } else {
    console.warn('[whop-checkout] WHOP_API_KEY not set — using plain checkout URL');
  }

  let url = `https://whop.com/checkout/${planId}?d=${encodeURIComponent(redirectUrl)}`;
  for (const [key, value] of Object.entries(metadata)) {
    url += `&metadata[${key}]=${encodeURIComponent(value)}`;
  }
  return url;
}
