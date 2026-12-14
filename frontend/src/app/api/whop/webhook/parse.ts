/**
 * Pure helpers that read a Whop v1 webhook body. v1 bodies look like
 * `{ id, type, timestamp, data }` where `data` is a membership (membership.*)
 * or a payment (payment.*) object.
 */

type Obj = Record<string, unknown>;

const obj = (v: unknown): Obj =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {};
const str = (v: unknown): string | undefined =>
  typeof v === 'string' && v ? v : undefined;

export type WhopEvent = {
  type: string;
  data: Obj;
  membershipId?: string;
  planId?: string;
  status?: string;
  whopUserId?: string;
  email?: string;
  /** data.metadata over checkout_configuration.metadata over payment.metadata */
  metadata: Obj;
};

export function parseWhopEvent(body: Obj): WhopEvent {
  const type = str(body.type) || str(body.action) || 'unknown';
  const data = obj(body.data);
  const isPayment = type.startsWith('payment.');
  const membership = obj(data.membership);
  const user = obj(data.user);

  return {
    type,
    data,
    membershipId: isPayment
      ? str(membership.id) || str(data.membership_id)
      : str(data.id),
    planId:
      str(data.variant_id) || str(obj(data.plan).id) || str(data.plan_id),
    // A succeeded payment means the membership is paid up even if the
    // embedded membership snapshot predates the charge.
    status: isPayment ? 'active' : str(data.status),
    whopUserId: str(user.id) || str(data.user_id),
    email: str(user.email),
    metadata: {
      ...obj(obj(data.payment).metadata),
      ...obj(obj(data.checkout_configuration).metadata),
      ...obj(data.metadata),
    },
  };
}

const STATUS_MAP: Record<string, string> = {
  active: 'active',
  trialing: 'trialing',
  past_due: 'past_due',
  completed: 'active',
  expired: 'expired',
  canceled: 'canceled',
  cancelled: 'canceled',
};

export function mapStatus(type: string, status: string | undefined): string {
  if (status && STATUS_MAP[status]) return STATUS_MAP[status];
  if (type === 'membership.deactivated') return 'expired';
  return status || 'inactive';
}

const FALLBACK_PLAN_IDS: Record<'weekly' | 'monthly' | 'yearly', string> = {
  weekly: 'plan_2PeIExuNwZt4h',
  monthly: 'plan_wLEg6HdpROrne',
  yearly: 'plan_U4dKEGLY0rEzs',
};

export function planTypeFor(planId: string | undefined): string {
  if (!planId) return 'unknown';
  const envIds = {
    weekly: process.env.NEXT_PUBLIC_WHOP_WEEKLY_PLAN,
    monthly: process.env.NEXT_PUBLIC_WHOP_MONTHLY_PLAN,
    yearly: process.env.NEXT_PUBLIC_WHOP_YEARLY_PLAN,
  };
  for (const type of ['weekly', 'monthly', 'yearly'] as const) {
    if (planId === envIds[type] || planId === FALLBACK_PLAN_IDS[type]) {
      return type;
    }
  }
  return 'unknown';
}
