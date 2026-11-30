/**
 * Nav-perf fixtures (NAV_SPEED_PLAN Phase 4, task 0): what the seed creates and
 * the cleanup removes, so the nav-perf harness can measure tournament detail
 * and the school-admin pages.
 *
 *  - Clerk user `perf-admin@chesster.io` (second perf user).
 *  - Org `nav-perf` (tenant host nav-perf.chesster.io) — a dedicated empty test
 *    school, so the admin perf user never sees a real school's students.
 *  - organization_members row: perf-admin → `admin` of `nav-perf`.
 *  - One apex tournament organised by `nav-perf`, spanning a year so the
 *    month calendar always shows it. NOTE: apex tournaments are public.
 *
 * Everything is found by fixed markers (email, slug, tournament name), so the
 * seed is idempotent and the cleanup removes exactly what the seed made.
 * Pure planning lives here (unit-tested); the scripts do the I/O.
 */

export const PERF_ADMIN_EMAIL = 'perf-admin@chesster.io';
export const PERF_ORG_SLUG = 'nav-perf';
export const PERF_ORG_NAME = 'Nav Perf (test school)';
export const PERF_TOURNAMENT_NAME = '[nav-perf] Benchmark tournament — test only, do not register';

const day = (d) => d.toISOString().slice(0, 10);

/** The tournament row (dates relative to `now` so a re-run keeps it current). */
export function tournamentRow({ orgId, createdBy, now = new Date() }) {
  const end = new Date(now.getTime() + 365 * 86_400_000);
  return {
    name: PERF_TOURNAMENT_NAME,
    description: 'Synthetic tournament used by the nav-perf benchmark. Not a real event.',
    location: 'Online',
    city: 'Almaty',
    country: 'KZ',
    start_date: day(now),
    end_date: day(end),
    registration_deadline: end.toISOString(),
    time_control: '10+0',
    format: 'swiss',
    entry_fee: 0,
    organizer_org_id: orgId,
    created_by: createdBy,
    status: 'upcoming',
  };
}

/**
 * Seed plan from the current state. `state` = { adminUserId|null, org|null,
 * membership|null, tournament|null }. Returns the ordered list of operations.
 */
export function planSeed(state) {
  const ops = [];
  if (!state.adminUserId) ops.push({ op: 'clerk.createUser', email: PERF_ADMIN_EMAIL });
  if (!state.org) ops.push({ op: 'org.insert', slug: PERF_ORG_SLUG, name: PERF_ORG_NAME });
  if (!state.membership) ops.push({ op: 'member.insert', role: 'admin' });
  else if (state.membership.role !== 'admin') ops.push({ op: 'member.setRole', role: 'admin' });
  ops.push(state.tournament ? { op: 'tournament.refreshDates' } : { op: 'tournament.insert' });
  return ops;
}

/** Cleanup plan: delete only what carries our markers. */
export function planCleanup(state, { deleteUser = true } = {}) {
  const ops = [];
  if (state.tournament) ops.push({ op: 'tournament.delete', id: state.tournament.id });
  if (state.membership) ops.push({ op: 'member.delete', id: state.membership.id });
  if (state.org) ops.push({ op: 'org.delete', id: state.org.id });
  if (deleteUser && state.adminUserId) ops.push({ op: 'clerk.deleteUser', id: state.adminUserId });
  return ops;
}

// ------------------------------------------------------------------ I/O

/** Read `KEY=value` lines from an env file (values never printed). */
export function readEnv(text) {
  const out = {};
  for (const line of text.split('\n')) {
    const m = line.match(/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  return out;
}

export function makeClients(env) {
  const supaUrl = env.SUPABASE_URL;
  const supaKey = env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_KEY;
  const clerkKey = env.CLERK_SECRET_KEY;
  if (!supaUrl || !supaKey || !clerkKey) throw new Error('SUPABASE_URL, service key and CLERK_SECRET_KEY are required');

  async function rest(method, path, body) {
    const res = await fetch(`${supaUrl}/rest/v1/${path}`, {
      method,
      headers: {
        apikey: supaKey,
        Authorization: `Bearer ${supaKey}`,
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = await res.json().catch(() => null);
    if (!res.ok) throw new Error(`Supabase ${method} ${path.split('?')[0]} -> ${res.status}`);
    return json;
  }

  async function clerk(method, path, body) {
    const res = await fetch(`https://api.clerk.com/v1${path}`, {
      method,
      headers: { Authorization: `Bearer ${clerkKey}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = await res.json().catch(() => null);
    if (!res.ok) throw new Error(`Clerk ${method} ${path.split('?')[0]} -> ${res.status}`);
    return json;
  }

  return { rest, clerk };
}

/** Current fixture state (read-only). */
export async function readState({ rest, clerk }) {
  const users = await clerk('GET', `/users?email_address=${encodeURIComponent(PERF_ADMIN_EMAIL)}`);
  const adminUserId = users[0]?.id ?? null;
  const [org] = await rest('GET', `organizations?slug=eq.${PERF_ORG_SLUG}&select=id,slug`);
  let membership = null;
  let tournament = null;
  if (org) {
    if (adminUserId) {
      [membership = null] = await rest(
        'GET',
        `organization_members?organization_id=eq.${org.id}&user_id=eq.${adminUserId}&select=id,role`,
      );
    }
    [tournament = null] = await rest(
      'GET',
      `tournaments?organizer_org_id=eq.${org.id}&name=eq.${encodeURIComponent(PERF_TOURNAMENT_NAME)}&select=id`,
    );
  }
  return { adminUserId, org: org ?? null, membership, tournament };
}
