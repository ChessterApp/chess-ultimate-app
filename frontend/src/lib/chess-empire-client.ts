/**
 * Chess Empire API client (TypeScript, server-side).
 *
 * Phase 1 of the Chess Empire → Chesster onboarding arc (plan:
 * /root/.claude/plans/ancient-greeting-thimble.md). Used by the server-side
 * search + verify routes and the branch-invite generator script.
 *
 * Two interfaces are wrapped:
 *  - The CE Supabase Edge Functions (`/functions/v1/analytics-students`,
 *    `/functions/v1/tournaments-api/students/search`) authenticated via the
 *    legacy `x-api-key` header.
 *  - The CE Supabase REST API (`/rest/v1/students|branches`) authenticated
 *    via `Authorization: Bearer <service_role_key>` for branch+name filter
 *    queries the analytics endpoint can't express. Both creds live in
 *    `CHESS_EMPIRE_SERVICE_KEY` — read on each method call so tests can
 *    patch the env without re-importing this module.
 *
 * 10-second timeout, no retries. Throws ChessEmpireAPIError on non-2xx.
 */
import 'server-only';

const CE_DEFAULT_BASE = 'https://papgcizhfkngubwofjuo.supabase.co';

const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_SEARCH_LIMIT = 20;

function ceBaseUrl(): string {
  return process.env.CHESS_EMPIRE_SUPABASE_URL || CE_DEFAULT_BASE;
}

function ceFunctionsBase(): string {
  return `${ceBaseUrl()}/functions/v1`;
}

function ceRestBase(): string {
  return `${ceBaseUrl()}/rest/v1`;
}

export interface CEStudent {
  id: string;
  first_name: string;
  last_name: string;
  branch_id: string;
  status: 'active' | 'frozen' | 'left' | string;
  date_of_birth: string | null;
  coach_id?: string | null;
  photo_url?: string | null;
}

export interface CEBranch {
  id: string;
  name: string;
}

export interface CECoach {
  id: string;
  first_name: string;
  last_name: string;
  /** Derived `${first_name} ${last_name}` — the CE table has no `full_name`. */
  full_name: string;
  branch_id?: string | null;
}

export interface CECoachProfile {
  id: string;
  first_name: string;
  last_name: string;
  branch_id: string;
  email?: string | null;
  photo_url?: string | null;
  bio?: string | null;
}

/** Join first + last into a trimmed display name (CE coaches have no full_name column). */
function coachFullName(first?: string | null, last?: string | null): string {
  return `${(first ?? '').trim()} ${(last ?? '').trim()}`.trim();
}

export interface CEActiveStudent {
  id: string;
  first_name: string;
  last_name: string;
  date_of_birth?: string | null;
  status: string;
  branch_id: string;
  coach_id?: string | null;
  current_razryad?: string | null;
  current_league?: string | null;
}

export interface CEBestBot {
  name: string;
  rating: number;
}

export interface CEStudentProfile extends CEStudent {
  coach_name?: string | null;
  branch_name?: string | null;
  current_level?: number | null;
  current_lesson?: number | null;
  total_lessons?: number | null;
  current_rating?: number | null;
  razryad?: string | null;
  current_league?: string | null;
  league_tier?: string | null;
  joined_at?: string | null;
  /** Highest value across the profile's `survival_scores` array, or null. */
  best_survival_score?: number | null;
  /** Highest-rated bot the student has beaten, or null if none recorded. */
  best_defeated_bot?: CEBestBot | null;
}

/**
 * CE leagues are event-driven (promotions/demotions with hysteresis recorded
 * in `student_league_events`), so the stored league in
 * `student_current_ratings` is the source of truth — it is NOT derivable from
 * the rating alone. `normalizeLeagueName` maps the stored "League A" form to
 * the bare letter the UI renders.
 */
export function normalizeLeagueName(
  raw: string | null | undefined,
): string | null {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return null;
  return trimmed.replace(/^league\s+/i, '');
}

export interface CECurrentLeague {
  rating: number | null;
  rating_date: string | null;
  league: string | null;
  league_tier: string | null;
}

export interface CERatingPoint {
  date: string;
  rating: number;
  source?: string;
}

export interface CEAchievement {
  id: string;
  name: string;
  description?: string | null;
  icon_url?: string | null;
  earned_at: string;
}

export interface CEStudentRank {
  branch_rank: number | null;
  school_rank: number | null;
  branch_size: number | null;
  school_size: number | null;
}

export class ChessEmpireAPIError extends Error {
  public readonly statusCode: number;
  public readonly body: unknown;

  constructor(statusCode: number, body: unknown) {
    super(`Chess Empire API ${statusCode}: ${JSON.stringify(body)}`);
    this.statusCode = statusCode;
    this.body = body;
    this.name = 'ChessEmpireAPIError';
  }
}

function getServiceKey(): string {
  const key = process.env.CHESS_EMPIRE_SERVICE_KEY;
  if (!key) {
    throw new ChessEmpireAPIError(500, 'CHESS_EMPIRE_SERVICE_KEY not configured');
  }
  return key;
}

/**
 * Key for the `tournaments-api` edge function's `x-api-key` header. This is
 * the `ce-api-…` analytics key, NOT the Supabase service key — the two are
 * incompatible auth systems, which is why they live in separate env vars
 * (sharing CHESS_EMPIRE_SERVICE_KEY broke registrations both ways, Aug 2026).
 * Falls back to CHESS_EMPIRE_SERVICE_KEY for environments not yet migrated.
 */
function getTournamentsApiKey(): string {
  const key =
    process.env.CHESS_EMPIRE_TOURNAMENTS_API_KEY ||
    process.env.CHESS_EMPIRE_SERVICE_KEY;
  if (!key) {
    throw new ChessEmpireAPIError(
      500,
      'CHESS_EMPIRE_TOURNAMENTS_API_KEY not configured',
    );
  }
  return key;
}

async function ceFetch(
  url: string,
  init: RequestInit,
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') {
      throw new ChessEmpireAPIError(504, 'Chess Empire API timeout');
    }
    throw new ChessEmpireAPIError(502, (err as Error)?.message ?? String(err));
  } finally {
    clearTimeout(timer);
  }
}

async function expectJson<T>(resp: Response): Promise<T> {
  if (resp.status < 200 || resp.status >= 300) {
    let body: unknown;
    try {
      body = await resp.json();
    } catch {
      body = await resp.text().catch(() => '');
    }
    throw new ChessEmpireAPIError(resp.status, body);
  }
  return (await resp.json()) as T;
}

/**
 * Search students by branch with a name (first OR last) ILIKE filter.
 *
 * Uses the CE Supabase REST API directly — the analytics endpoints don't
 * expose a branch+name combined filter, and the public
 * `/tournaments-api/students/search` is school-wide (no branch scope).
 * Returns up to `limit` rows, default 20.
 */
export async function searchStudentsByBranch(
  branchId: string,
  query: string,
  limit: number = DEFAULT_SEARCH_LIMIT,
): Promise<CEStudent[]> {
  const key = getServiceKey();
  const safeLimit = Math.min(Math.max(1, limit), 50);
  const params = new URLSearchParams({
    branch_id: `eq.${branchId}`,
    status: 'eq.active',
    select: 'id,first_name,last_name,branch_id,status,date_of_birth,coach_id,photo_url',
    limit: String(safeLimit),
    order: 'first_name.asc',
  });
  const trimmed = query.trim();
  if (trimmed) {
    // PostgREST `or=` with comma-separated predicates. ILIKE wildcards are `*`.
    const escaped = trimmed.replace(/[,()*]/g, ' ').trim();
    if (escaped) {
      // Match on name OR parent_email — parent_email is the only email column in
      // CE (used for Online students). Deliberately NOT added to `select`, so the
      // email is used for matching but never returned to the client.
      params.append(
        'or',
        `(first_name.ilike.*${escaped}*,last_name.ilike.*${escaped}*,parent_email.ilike.*${escaped}*)`,
      );
    }
  }
  const url = `${ceRestBase()}/students?${params.toString()}`;
  const resp = await ceFetch(url, {
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      Accept: 'application/json',
    },
  });
  return expectJson<CEStudent[]>(resp);
}

/**
 * Search coaches by branch with a name (first OR last) ILIKE filter.
 *
 * Mirror of `searchStudentsByBranch` for the CE `coaches` table. Coaches have
 * no `status` column, so there is no active-only filter — every coach in the
 * branch is a valid result. Returns up to `limit` rows with a derived
 * `full_name`.
 */
export async function searchCoachesByBranch(
  branchId: string,
  query: string,
  limit: number = DEFAULT_SEARCH_LIMIT,
): Promise<CECoach[]> {
  const key = getServiceKey();
  const safeLimit = Math.min(Math.max(1, limit), 50);
  const params = new URLSearchParams({
    branch_id: `eq.${branchId}`,
    select: 'id,first_name,last_name,branch_id',
    limit: String(safeLimit),
    order: 'first_name.asc',
  });
  const trimmed = query.trim();
  if (trimmed) {
    const escaped = trimmed.replace(/[,()*]/g, ' ').trim();
    if (escaped) {
      params.append(
        'or',
        `(first_name.ilike.*${escaped}*,last_name.ilike.*${escaped}*)`,
      );
    }
  }
  const url = `${ceRestBase()}/coaches?${params.toString()}`;
  const resp = await ceFetch(url, {
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      Accept: 'application/json',
    },
  });
  const rows = await expectJson<
    Array<{ id: string; first_name?: string | null; last_name?: string | null; branch_id?: string | null }>
  >(resp);
  return rows.map((r) => ({
    id: r.id,
    first_name: r.first_name ?? '',
    last_name: r.last_name ?? '',
    full_name: coachFullName(r.first_name, r.last_name),
    branch_id: r.branch_id ?? null,
  }));
}

/**
 * Fetch a single coach's profile by id from the CE REST API. Used by the
 * verify route for the branch-match check. PostgREST returns a (possibly
 * empty) array; an empty result is surfaced as a 404 ChessEmpireAPIError to
 * mirror `getStudentProfile`'s not-found behavior.
 */
export async function getCoachProfile(coachId: string): Promise<CECoachProfile> {
  const key = getServiceKey();
  const params = new URLSearchParams({
    id: `eq.${coachId}`,
    select: 'id,first_name,last_name,branch_id,email,photo_url,bio',
    limit: '1',
  });
  const url = `${ceRestBase()}/coaches?${params.toString()}`;
  const resp = await ceFetch(url, {
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      Accept: 'application/json',
    },
  });
  const rows = await expectJson<Array<Record<string, unknown>>>(resp);
  const row = Array.isArray(rows) ? rows[0] : undefined;
  if (!row) {
    throw new ChessEmpireAPIError(404, `coach ${coachId} not found`);
  }
  return {
    id: String(row.id),
    first_name: (row.first_name as string | null) ?? '',
    last_name: (row.last_name as string | null) ?? '',
    branch_id: (row.branch_id as string | null) ?? '',
    email: (row.email as string | null | undefined) ?? null,
    photo_url: (row.photo_url as string | null | undefined) ?? null,
    bio: (row.bio as string | null | undefined) ?? null,
  };
}

/**
 * Look up CE `coaches` rows by `email` (exact, case-insensitive).
 *
 * The webhook email fallback tries this so a coach who signs up bare on the
 * white-label welcome flow (their OWN `coaches.email` matching the sign-up
 * email) gets soft-linked instead of being stranded on `no_match`. Students
 * are never matched by email — a branch-link signup uses any email, so the
 * address carries no signal about which student was picked.
 *
 * PostgREST `ilike` without wildcards is a case-insensitive exact compare, but
 * a `%`/`_` embedded in the address would be treated as a wildcard — the JS
 * `toLowerCase()` filter re-checks equality so only true exact matches survive.
 *
 * `orgId` is accepted for symmetry but not filtered on — CE data doesn't carry
 * a Chesster org id; the webhook only calls this for Chess Empire signups, so
 * scoping is enforced upstream.
 */
export async function findCoachesByEmail(
  _orgId: string,
  email: string,
): Promise<CECoachProfile[]> {
  const key = getServiceKey();
  const trimmed = (email || '').trim();
  if (!trimmed) return [];
  const params = new URLSearchParams({
    email: `ilike.${trimmed}`,
    select: 'id,first_name,last_name,branch_id,email,photo_url,bio',
    limit: '10',
  });
  const url = `${ceRestBase()}/coaches?${params.toString()}`;
  const resp = await ceFetch(url, {
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      Accept: 'application/json',
    },
  });
  const rows = await expectJson<Array<Record<string, unknown>>>(resp);
  const lower = trimmed.toLowerCase();
  return rows
    .map((row) => ({
      id: String(row.id),
      first_name: (row.first_name as string | null) ?? '',
      last_name: (row.last_name as string | null) ?? '',
      branch_id: (row.branch_id as string | null) ?? '',
      email: (row.email as string | null | undefined) ?? null,
      photo_url: (row.photo_url as string | null | undefined) ?? null,
      bio: (row.bio as string | null | undefined) ?? null,
    }))
    .filter((c) => (c.email ?? '').trim().toLowerCase() === lower);
}

function toFiniteNumber(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
}

/**
 * Best (max) survival score across the CE profile's `survival_scores` array.
 *
 * Tolerant of shape: entries may be plain numbers/numeric strings or objects
 * carrying the value under `score` / `survival_score` / `value`. Returns null
 * for a missing, non-array, empty, or all-invalid input — no throws.
 */
export function bestSurvivalScore(survivalScores: unknown): number | null {
  if (!Array.isArray(survivalScores)) return null;
  let best: number | null = null;
  for (const entry of survivalScores) {
    let val: number | null = null;
    if (typeof entry === 'number' || typeof entry === 'string') {
      val = toFiniteNumber(entry);
    } else if (entry && typeof entry === 'object') {
      const rec = entry as Record<string, unknown>;
      val = toFiniteNumber(rec.score ?? rec.survival_score ?? rec.value);
    }
    if (val !== null && (best === null || val > best)) best = val;
  }
  return best;
}

/**
 * Highest-rated bot the student has beaten, from the CE profile's
 * `bot_battles` array. Every row in `bot_battles` already represents a
 * defeated bot (the table has no win/loss field), so all entries are
 * considered; among them the one with the greatest `bot_rating` wins
 * (first-seen on a tie). Bot name is read from `bot_name` / `name` and rating
 * from `bot_rating` / `rating`. Returns null when the input is missing, empty,
 * or no entry carries both a name and a finite rating — no throws.
 */
export function bestDefeatedBot(botBattles: unknown): CEBestBot | null {
  if (!Array.isArray(botBattles)) return null;
  let best: CEBestBot | null = null;
  for (const entry of botBattles) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    const rating = toFiniteNumber(rec.bot_rating ?? rec.rating);
    if (rating === null) continue;
    const nameRaw = rec.bot_name ?? rec.name;
    const name = typeof nameRaw === 'string' && nameRaw.trim() ? nameRaw.trim() : null;
    if (!name) continue;
    if (best === null || rating > best.rating) best = { name, rating };
  }
  return best;
}

/**
 * Fetch a single student's full profile by id. Wraps the CE analytics Edge
 * Function which returns `{success, data: {student: {...}, ratings, achievements}}`
 * and requires `Authorization: Bearer <service_role_key>` (the `x-api-key`
 * header is rejected with 401).
 *
 * The nested student has `branches: {name}` and `coaches: {first_name, last_name}`
 * expansions — we flatten those into `branch_name` / `coach_name` so callers see
 * a single flat `CEStudentProfile`.
 */
export async function getStudentProfile(studentId: string): Promise<CEStudentProfile> {
  const key = getServiceKey();
  const url = `${ceFunctionsBase()}/analytics-students?action=profile&student_id=${encodeURIComponent(studentId)}`;
  // The profile Edge Function does not expose league data, so the current
  // rating/league row is fetched in parallel from `student_current_ratings`.
  const currentLeaguePromise = getStudentCurrentLeague(studentId);
  const resp = await ceFetch(url, {
    headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
  });
  const body = await expectJson<{ success?: boolean; data?: Record<string, unknown> } | Record<string, unknown>>(resp);
  // Wrapped shape: `{ data: { student, survival_scores, bot_battles, ... } }`
  // where the arrays are siblings of `student`. Flat/unwrapped fallback: the
  // body itself is the student, so `data` and `student` collapse to the same
  // object and the arrays (if any) are read directly off it.
  const data =
    body && typeof body === 'object' && 'data' in body && body.data && typeof body.data === 'object'
      ? (body.data as Record<string, unknown>)
      : (body as Record<string, unknown>);
  const student =
    'student' in data && data.student && typeof data.student === 'object'
      ? (data.student as Record<string, unknown>)
      : data;
  const branches = student.branches as { name?: string } | undefined;
  const coaches = student.coaches as { first_name?: string; last_name?: string } | undefined;
  const coachName = coaches && (coaches.first_name || coaches.last_name)
    ? `${coaches.first_name ?? ''} ${coaches.last_name ?? ''}`.trim()
    : null;
  const currentLeague = await currentLeaguePromise;
  return {
    ...(student as unknown as CEStudentProfile),
    branch_name: branches?.name ?? null,
    coach_name: coachName,
    current_rating:
      (student.current_rating as number | null | undefined) ??
      currentLeague?.rating ??
      null,
    current_league:
      normalizeLeagueName(currentLeague?.league) ??
      normalizeLeagueName(student.current_league as string | null | undefined),
    league_tier: currentLeague?.league_tier ?? null,
    best_survival_score: bestSurvivalScore(data.survival_scores ?? student.survival_scores),
    best_defeated_bot: bestDefeatedBot(data.bot_battles ?? student.bot_battles),
  };
}

export interface CEStudentBranch {
  branch_id: string;
  branch_name: string | null;
}

/**
 * Lightweight branch lookup for a single student — just `branch_id` + branch
 * name, via ONE PostgREST call with a `branches(name)` FK embed (~0.35s).
 *
 * This is the fast path for branch-scoped search. It replaces the heavy
 * `getStudentProfile` (analytics Edge Function + a parallel `student_current_
 * ratings` fetch, ~0.85s, pulling ratings/leagues/survival/bot-battles) when the
 * caller only needs the branch — cutting per-request resolution to a single REST
 * round-trip. Throws `ChessEmpireAPIError` on a non-2xx response.
 */
export async function getStudentBranch(
  studentId: string,
): Promise<CEStudentBranch> {
  const key = getServiceKey();
  const params = new URLSearchParams({
    id: `eq.${studentId}`,
    select: 'branch_id,branches(name)',
    limit: '1',
  });
  const url = `${ceRestBase()}/students?${params.toString()}`;
  const resp = await ceFetch(url, {
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      Accept: 'application/json',
    },
  });
  const rows = await expectJson<
    Array<{ branch_id?: string | null; branches?: { name?: string | null } | null }>
  >(resp);
  const row = rows[0];
  return {
    branch_id: row?.branch_id ?? '',
    branch_name: row?.branches?.name ?? null,
  };
}

/**
 * Fetch the student's current rating/league row from
 * `student_current_ratings`. Best-effort: returns null on any failure so
 * profile rendering degrades to a league-less hero instead of blowing up.
 */
export async function getStudentCurrentLeague(
  studentId: string,
): Promise<CECurrentLeague | null> {
  try {
    const key = getServiceKey();
    const params = new URLSearchParams({
      student_id: `eq.${studentId}`,
      select: 'rating,rating_date,league,league_tier',
    });
    const resp = await ceFetch(
      `${ceRestBase()}/student_current_ratings?${params.toString()}`,
      {
        headers: {
          apikey: key,
          Authorization: `Bearer ${key}`,
          Accept: 'application/json',
        },
      },
    );
    if (resp.status < 200 || resp.status >= 300) return null;
    const rows = (await resp.json()) as CECurrentLeague[];
    return Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
  } catch {
    return null;
  }
}

/**
 * List all branches in Chess Empire. Used by the one-shot generator script.
 */
export async function getBranches(): Promise<CEBranch[]> {
  const key = getServiceKey();
  const params = new URLSearchParams({
    select: 'id,name',
    order: 'name.asc',
  });
  const url = `${ceRestBase()}/branches?${params.toString()}`;
  const resp = await ceFetch(url, {
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      Accept: 'application/json',
    },
  });
  return expectJson<CEBranch[]>(resp);
}

/**
 * Count active students in a branch. Used by the generator to skip empty
 * branches (e.g. НИШ has 0 active students as of 2026-06-30).
 */
export async function countActiveStudentsInBranch(branchId: string): Promise<number> {
  const key = getServiceKey();
  const params = new URLSearchParams({
    branch_id: `eq.${branchId}`,
    status: 'eq.active',
    select: 'id',
  });
  const url = `${ceRestBase()}/students?${params.toString()}`;
  const resp = await ceFetch(url, {
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      Accept: 'application/json',
      // Supabase exact count header.
      Prefer: 'count=exact',
      Range: '0-0',
    },
  });
  if (resp.status < 200 || resp.status >= 300) {
    let body: unknown;
    try {
      body = await resp.json();
    } catch {
      body = '';
    }
    throw new ChessEmpireAPIError(resp.status, body);
  }
  const contentRange = resp.headers.get('content-range') || '';
  const match = contentRange.match(/\/(\d+|\*)$/);
  if (match && match[1] !== '*') {
    return Number(match[1]);
  }
  // Fallback: count returned rows. With Range 0-0 + select=id this is at most 1,
  // which is sufficient for the boolean "has any active students" check.
  const body = (await resp.json()) as unknown[];
  return Array.isArray(body) ? body.length : 0;
}

/**
 * Phase 3 — Personalized homepage.
 *
 * Fetch a student's recent rating history (last `days` days) for the sparkline
 * on the Empire homepage. The analytics endpoint returns either a wrapped
 * `{ ratings: [...] }` envelope or a flat array — we tolerate both. A 404 is
 * treated as "no data yet" and returns an empty array so the homepage can show
 * an empty state rather than blowing up.
 */
export async function getStudentRatings(
  studentId: string,
  days: number = 30,
): Promise<CERatingPoint[]> {
  const key = getServiceKey();
  const url = `${ceFunctionsBase()}/analytics-students?action=ratings&student_id=${encodeURIComponent(
    studentId,
  )}&days=${encodeURIComponent(String(days))}`;
  const resp = await ceFetch(url, {
    headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
  });
  if (resp.status === 404) return [];
  const body = await expectJson<{ success?: boolean; data?: unknown } | unknown[]>(resp);
  const rows: unknown[] = Array.isArray(body)
    ? body
    : body && typeof body === 'object' && 'data' in body && Array.isArray((body as { data: unknown }).data)
      ? ((body as { data: unknown[] }).data)
      : [];
  return rows.map((r) => {
    const row = r as Record<string, unknown>;
    return {
      date: (row.rating_date as string) ?? (row.date as string) ?? '',
      rating: Number(row.rating) || 0,
      source: (row.source as string | undefined) ?? undefined,
    };
  });
}

/**
 * Phase 3 — Personalized homepage.
 *
 * Fetch the student's earned achievements. Same envelope tolerance + 404
 * fallback as ratings.
 */
export async function getStudentAchievements(
  studentId: string,
): Promise<CEAchievement[]> {
  const key = getServiceKey();
  const url = `${ceFunctionsBase()}/analytics-students?action=achievements&student_id=${encodeURIComponent(
    studentId,
  )}`;
  const resp = await ceFetch(url, {
    headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
  });
  if (resp.status === 404) return [];
  const body = await expectJson<{ success?: boolean; data?: unknown } | unknown[]>(resp);
  const rows: unknown[] = Array.isArray(body)
    ? body
    : body && typeof body === 'object' && 'data' in body && Array.isArray((body as { data: unknown }).data)
      ? ((body as { data: unknown[] }).data)
      : [];
  return rows.map((r) => r as CEAchievement);
}

const EMPTY_RANK: CEStudentRank = {
  branch_rank: null,
  school_rank: null,
  branch_size: null,
  school_size: null,
};

/**
 * Phase 3 — Personalized homepage.
 *
 * Fetch the student's leaderboard position within their branch and school,
 * ranked by learning progress (level → lesson → name) over all active students
 * — matching the original CE leaderboard, not internal rating. Backed by the
 * `progress_ranking` action of the CE analytics edge function. This stays a
 * soft-fallback feature: a 404 / unknown shape / network error returns an
 * all-null record rather than throwing — the homepage gracefully omits the
 * rank chip when data is unavailable.
 */
export async function getStudentRank(studentId: string): Promise<CEStudentRank> {
  const key = getServiceKey();
  const url = `${ceFunctionsBase()}/analytics-students?action=progress_ranking&student_id=${encodeURIComponent(
    studentId,
  )}`;
  let resp: Response;
  try {
    resp = await ceFetch(url, {
      headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
    });
  } catch {
    return { ...EMPTY_RANK };
  }
  if (resp.status === 404) return { ...EMPTY_RANK };
  if (resp.status < 200 || resp.status >= 300) return { ...EMPTY_RANK };
  let body: unknown;
  try {
    body = await resp.json();
  } catch {
    return { ...EMPTY_RANK };
  }
  if (!body || typeof body !== 'object') return { ...EMPTY_RANK };
  const flat = body as Record<string, unknown>;
  const wrapped =
    'data' in flat && flat.data && typeof flat.data === 'object'
      ? (flat.data as Record<string, unknown>)
      : 'rank' in flat && flat.rank && typeof flat.rank === 'object'
        ? (flat.rank as Record<string, unknown>)
        : flat;
  const pick = (k: string): number | null => {
    const v = wrapped[k];
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
  };
  const result: CEStudentRank = {
    branch_rank: pick('branch_rank'),
    school_rank: pick('school_rank'),
    branch_size: pick('branch_size'),
    school_size: pick('school_size'),
  };
  return result;
}

/**
 * Phase 4 — admin panel roster helpers.
 *
 * The three helpers below back the Chess Empire admin tab on
 * `/admin/students`. They all degrade gracefully: a 404 or any unexpected
 * shape returns `[]` and logs a single warning, so the admin page still
 * renders if a CE endpoint is temporarily down or its contract drifts.
 */
let warnedListBranches = false;
let warnedListCoaches = false;
let warnedListActiveStudents = false;
let warnedListActiveStudentsByCoach = false;

function isCEBranchArray(x: unknown): x is CEBranch[] {
  return (
    Array.isArray(x) &&
    x.every(
      (r) =>
        r &&
        typeof r === 'object' &&
        typeof (r as { id?: unknown }).id === 'string' &&
        typeof (r as { name?: unknown }).name === 'string',
    )
  );
}

interface CECoachRow {
  id: string;
  first_name: string;
  last_name: string;
  branch_id?: string | null;
}

function isCECoachRowArray(x: unknown): x is CECoachRow[] {
  return (
    Array.isArray(x) &&
    x.every(
      (r) =>
        r &&
        typeof r === 'object' &&
        typeof (r as { id?: unknown }).id === 'string' &&
        typeof (r as { first_name?: unknown }).first_name === 'string' &&
        typeof (r as { last_name?: unknown }).last_name === 'string',
    )
  );
}

function isCEActiveStudentArray(x: unknown): x is CEActiveStudent[] {
  return (
    Array.isArray(x) &&
    x.every(
      (r) =>
        r &&
        typeof r === 'object' &&
        typeof (r as { id?: unknown }).id === 'string' &&
        typeof (r as { branch_id?: unknown }).branch_id === 'string',
    )
  );
}

export async function listBranches(): Promise<CEBranch[]> {
  let key: string;
  try {
    key = getServiceKey();
  } catch {
    return [];
  }
  const params = new URLSearchParams({
    select: 'id,name',
    order: 'name.asc',
  });
  const url = `${ceRestBase()}/branches?${params.toString()}`;
  let resp: Response;
  try {
    resp = await ceFetch(url, {
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        Accept: 'application/json',
      },
    });
  } catch {
    if (!warnedListBranches) {
      console.warn('[ce-admin] listBranches: network error, returning []');
      warnedListBranches = true;
    }
    return [];
  }
  if (resp.status === 404) return [];
  if (resp.status < 200 || resp.status >= 300) {
    if (!warnedListBranches) {
      console.warn(`[ce-admin] listBranches: HTTP ${resp.status}, returning []`);
      warnedListBranches = true;
    }
    return [];
  }
  let body: unknown;
  try {
    body = await resp.json();
  } catch {
    return [];
  }
  if (isCEBranchArray(body)) return body;
  if (!warnedListBranches) {
    console.warn('[ce-admin] listBranches: unexpected shape, returning []');
    warnedListBranches = true;
  }
  return [];
}

export async function listCoaches(): Promise<CECoach[]> {
  let key: string;
  try {
    key = getServiceKey();
  } catch {
    return [];
  }
  const params = new URLSearchParams({
    select: 'id,first_name,last_name,branch_id',
    order: 'first_name.asc',
  });
  const url = `${ceRestBase()}/coaches?${params.toString()}`;
  let resp: Response;
  try {
    resp = await ceFetch(url, {
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        Accept: 'application/json',
      },
    });
  } catch {
    if (!warnedListCoaches) {
      console.warn('[ce-admin] listCoaches: network error, returning []');
      warnedListCoaches = true;
    }
    return [];
  }
  if (resp.status === 404) return [];
  if (resp.status < 200 || resp.status >= 300) {
    if (!warnedListCoaches) {
      console.warn(`[ce-admin] listCoaches: HTTP ${resp.status}, returning []`);
      warnedListCoaches = true;
    }
    return [];
  }
  let body: unknown;
  try {
    body = await resp.json();
  } catch {
    return [];
  }
  if (isCECoachRowArray(body)) {
    return body.map((r) => ({
      id: r.id,
      first_name: r.first_name,
      last_name: r.last_name,
      full_name: coachFullName(r.first_name, r.last_name),
      branch_id: r.branch_id ?? null,
    }));
  }
  if (!warnedListCoaches) {
    console.warn('[ce-admin] listCoaches: unexpected shape, returning []');
    warnedListCoaches = true;
  }
  return [];
}

export async function listActiveStudentsByBranch(
  branchId: string,
): Promise<CEActiveStudent[]> {
  if (!branchId) return [];
  let key: string;
  try {
    key = getServiceKey();
  } catch {
    return [];
  }
  const params = new URLSearchParams({
    branch_id: `eq.${branchId}`,
    status: 'eq.active',
    // `students` has no razryad/league snapshot columns — razryad lives on the
    // row as `razryad` and the league comes embedded from
    // `student_current_ratings` (the source of truth for leagues).
    select:
      'id,first_name,last_name,date_of_birth,status,branch_id,coach_id,razryad,student_current_ratings(league,league_tier)',
    order: 'first_name.asc',
  });
  const url = `${ceRestBase()}/students?${params.toString()}`;
  let resp: Response;
  try {
    resp = await ceFetch(url, {
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        Accept: 'application/json',
      },
    });
  } catch {
    if (!warnedListActiveStudents) {
      console.warn(
        '[ce-admin] listActiveStudentsByBranch: network error, returning []',
      );
      warnedListActiveStudents = true;
    }
    return [];
  }
  if (resp.status === 404) return [];
  if (resp.status < 200 || resp.status >= 300) {
    if (!warnedListActiveStudents) {
      console.warn(
        `[ce-admin] listActiveStudentsByBranch: HTTP ${resp.status}, returning []`,
      );
      warnedListActiveStudents = true;
    }
    return [];
  }
  let body: unknown;
  try {
    body = await resp.json();
  } catch {
    return [];
  }
  if (isCEActiveStudentArray(body)) {
    type RawActiveStudent = CEActiveStudent & {
      razryad?: string | null;
      student_current_ratings?: Array<{
        league?: string | null;
        league_tier?: string | null;
      }> | null;
    };
    return (body as RawActiveStudent[])
      .filter((s) => s.status === 'active')
      .map(({ razryad, student_current_ratings, ...rest }) => ({
        ...rest,
        current_razryad: razryad ?? rest.current_razryad ?? null,
        current_league:
          normalizeLeagueName(student_current_ratings?.[0]?.league) ??
          normalizeLeagueName(rest.current_league),
      }));
  }
  if (!warnedListActiveStudents) {
    console.warn(
      '[ce-admin] listActiveStudentsByBranch: unexpected shape, returning []',
    );
    warnedListActiveStudents = true;
  }
  return [];
}

/**
 * Coach home — active roster helper.
 *
 * Mirror of `listActiveStudentsByBranch` but filtered by `coach_id` instead of
 * `branch_id`. `students.coach_id` is populated for every active student, so a
 * coach's own roster is the coach_id-scoped set (NOT their branch). Same
 * razryad + embedded `student_current_ratings` league shape, same graceful
 * degradation to `[]` on any failure.
 */
export async function listActiveStudentsByCoach(
  coachId: string,
): Promise<CEActiveStudent[]> {
  if (!coachId) return [];
  let key: string;
  try {
    key = getServiceKey();
  } catch {
    return [];
  }
  const params = new URLSearchParams({
    coach_id: `eq.${coachId}`,
    status: 'eq.active',
    select:
      'id,first_name,last_name,date_of_birth,status,branch_id,coach_id,razryad,student_current_ratings(league,league_tier)',
    order: 'first_name.asc',
  });
  const url = `${ceRestBase()}/students?${params.toString()}`;
  let resp: Response;
  try {
    resp = await ceFetch(url, {
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        Accept: 'application/json',
      },
    });
  } catch {
    if (!warnedListActiveStudentsByCoach) {
      console.warn(
        '[ce-admin] listActiveStudentsByCoach: network error, returning []',
      );
      warnedListActiveStudentsByCoach = true;
    }
    return [];
  }
  if (resp.status === 404) return [];
  if (resp.status < 200 || resp.status >= 300) {
    if (!warnedListActiveStudentsByCoach) {
      console.warn(
        `[ce-admin] listActiveStudentsByCoach: HTTP ${resp.status}, returning []`,
      );
      warnedListActiveStudentsByCoach = true;
    }
    return [];
  }
  let body: unknown;
  try {
    body = await resp.json();
  } catch {
    return [];
  }
  if (isCEActiveStudentArray(body)) {
    type RawActiveStudent = CEActiveStudent & {
      razryad?: string | null;
      student_current_ratings?: Array<{
        league?: string | null;
        league_tier?: string | null;
      }> | null;
    };
    return (body as RawActiveStudent[])
      .filter((s) => s.status === 'active')
      .map(({ razryad, student_current_ratings, ...rest }) => ({
        ...rest,
        current_razryad: razryad ?? rest.current_razryad ?? null,
        current_league:
          normalizeLeagueName(student_current_ratings?.[0]?.league) ??
          normalizeLeagueName(rest.current_league),
      }));
  }
  if (!warnedListActiveStudentsByCoach) {
    console.warn(
      '[ce-admin] listActiveStudentsByCoach: unexpected shape, returning []',
    );
    warnedListActiveStudentsByCoach = true;
  }
  return [];
}

// ---------------------------------------------------------------------------
// Gamification sync — tournament results ingestion (read-only).
// ---------------------------------------------------------------------------

/** One CE tournament result joined to its upload (kind + date). */
export interface CETournamentResultRow {
  id: string;
  student_id: string;
  score: number | null;
  created_at: string;
  upload: { kind: string | null; tournament_date: string | null } | null;
}

/**
 * Fetch tournament results created strictly after `sinceIso`, oldest-first,
 * joined to their upload for `kind` + `tournament_date`. Drives the zero-start
 * gamification sync cursor. Read-only; never writes to CE.
 */
export async function getTournamentResultsSince(
  sinceIso: string,
  limit = 500,
): Promise<CETournamentResultRow[]> {
  const key = getServiceKey();
  const safeLimit = Math.min(Math.max(1, limit), 1000);
  const params = new URLSearchParams({
    select: 'id,student_id,score,created_at,upload:tournaments_uploads(kind,tournament_date)',
    created_at: `gt.${sinceIso}`,
    order: 'created_at.asc',
    limit: String(safeLimit),
  });
  const resp = await ceFetch(`${ceRestBase()}/tournament_results?${params.toString()}`, {
    headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json' },
  });
  const rows = await expectJson<CETournamentResultRow[]>(resp);
  return Array.isArray(rows) ? rows : [];
}

/**
 * Fetch each student's CURRENT branch id (CE `students.branch_id`).
 *
 * Drives legion-standings scoring: a student's season score is grouped under
 * their current branch→legion mapping (D-11), refreshed live on every standings
 * read so a mid-season transfer moves the whole score. Read-only; chunked to
 * keep the `in.(...)` filter within URL limits. Missing/unknown ids are simply
 * absent from the returned map.
 */
export async function getStudentBranches(
  studentIds: string[],
): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>();
  if (studentIds.length === 0) return out;
  const key = getServiceKey();
  const CHUNK = 100;
  for (let i = 0; i < studentIds.length; i += CHUNK) {
    const chunk = studentIds.slice(i, i + CHUNK);
    const params = new URLSearchParams({
      select: 'id,branch_id',
      id: `in.(${chunk.join(',')})`,
      limit: String(chunk.length),
    });
    const resp = await ceFetch(`${ceRestBase()}/students?${params.toString()}`, {
      headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json' },
    });
    const rows = await expectJson<Array<{ id: string; branch_id: string | null }>>(resp);
    for (const r of rows) out.set(String(r.id), r.branch_id ?? null);
  }
  return out;
}

/**
 * Fetch a student's display name («first last») directly from CE `students` —
 * a lightweight single-row read (vs. the heavier profile edge fn). Best-effort:
 * returns null on any failure so callers can degrade to a generic label.
 */
export async function getStudentDisplayName(studentId: string): Promise<string | null> {
  try {
    return await fetchStudentDisplayName(studentId);
  } catch {
    return null;
  }
}

/** `getStudentDisplayName` that throws on a failed lookup (for caching callers). */
export async function fetchStudentDisplayName(studentId: string): Promise<string | null> {
  const key = getServiceKey();
  const params = new URLSearchParams({
    select: 'first_name,last_name',
    id: `eq.${studentId}`,
    limit: '1',
  });
  const resp = await ceFetch(`${ceRestBase()}/students?${params.toString()}`, {
    headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json' },
  });
  const rows = await expectJson<Array<{ first_name?: string | null; last_name?: string | null }>>(resp);
  const row = rows[0];
  if (!row) return null;
  const name = `${row.first_name ?? ''} ${row.last_name ?? ''}`.trim();
  return name || null;
}

// ---------------------------------------------------------------------------
// Public tournaments API (Supabase edge function `tournaments-api`).
//
// Backs the chess-empire tenant `/tournaments` registration gate. The
// list/detail reads are public (no key); register + cancel + the per-student
// registration lookup require the legacy `x-api-key` header
// (CHESS_EMPIRE_TOURNAMENTS_API_KEY). Response shapes mirror the deployed function
// source at supabase/functions/tournaments-api/index.ts.
// ---------------------------------------------------------------------------

export interface CETournamentBranch {
  id: string;
  name: string;
}

export interface CETournament {
  id: string;
  branch_id: string | null;
  branch: CETournamentBranch | null;
  name: string;
  info: string | null;
  tournament_date: string;
  start_time: string | null;
  time_format: string | null;
  registration_fee: number;
  rounds: number;
  capacity: number;
  /** 'open' | 'closed' | 'cancelled'. */
  status: string;
  registered_count: number;
}

export interface CETournamentRegistration {
  id: string;
  tournament_id: string;
  registered_at: string;
}

/** The RPC envelope returned by the register endpoint (`ok` + reason/details). */
export interface CERegisterResult {
  ok: boolean;
  reason?: string;
  registration_id?: string;
  registered_count?: number;
  capacity?: number;
  status?: string;
  [key: string]: unknown;
}

function tournamentsApiBase(): string {
  return `${ceFunctionsBase()}/tournaments-api`;
}

/**
 * List tournaments from the public endpoint. `upcoming=true` (default) returns
 * only tournaments dated today or later. No API key — this is a public read.
 */
export async function listTournaments(
  upcoming = true,
): Promise<CETournament[]> {
  const url = `${tournamentsApiBase()}/tournaments?upcoming=${upcoming ? 'true' : 'false'}`;
  const resp = await ceFetch(url, { headers: { Accept: 'application/json' } });
  const body = await expectJson<{ ok?: boolean; tournaments?: CETournament[] }>(
    resp,
  );
  return Array.isArray(body.tournaments) ? body.tournaments : [];
}

/**
 * Fetch the public roster (registered player display names, in registration
 * order) for a tournament. Public read — no key. The edge function returns
 * `{ ok, registrations: [{ id, source, registered_at, display_name }] }` and
 * deliberately omits contact fields. Best-effort: any non-2xx / network error /
 * unexpected shape degrades to `[]` so the schedule still renders.
 */
export async function getTournamentRoster(
  tournamentId: string,
): Promise<string[]> {
  const url = `${tournamentsApiBase()}/tournaments/${encodeURIComponent(tournamentId)}/registrations`;
  let resp: Response;
  try {
    resp = await ceFetch(url, { headers: { Accept: 'application/json' } });
  } catch {
    return [];
  }
  if (resp.status < 200 || resp.status >= 300) return [];
  let body: unknown;
  try {
    body = await resp.json();
  } catch {
    return [];
  }
  const regs =
    body && typeof body === 'object'
      ? (body as { registrations?: unknown }).registrations
      : null;
  if (!Array.isArray(regs)) return [];
  return regs
    .map((r) =>
      r && typeof r === 'object'
        ? String((r as { display_name?: unknown }).display_name ?? '').trim()
        : '',
    )
    .filter((name) => name.length > 0);
}

/**
 * Register a student for a tournament. Requires the tournaments API key (x-api-key).
 * The caller MUST resolve `studentId` from the verified member — it is never
 * accepted from an untrusted request. Returns the RPC envelope on success;
 * throws ChessEmpireAPIError (carrying `{ ok:false, reason }`) on a non-2xx so
 * the route can map the reason to human copy.
 */
export async function registerForTournament(
  tournamentId: string,
  studentId: string,
  source = 'web',
): Promise<CERegisterResult> {
  const key = getTournamentsApiKey();
  const url = `${tournamentsApiBase()}/tournaments/${encodeURIComponent(tournamentId)}/register`;
  const resp = await ceFetch(url, {
    method: 'POST',
    headers: {
      'x-api-key': key,
      'x-source': source,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ student_id: studentId }),
  });
  return expectJson<CERegisterResult>(resp);
}

/**
 * Cancel a registration by its id. Requires the service key. Throws
 * ChessEmpireAPIError on a non-2xx (e.g. 404 when the registration is gone).
 */
export async function cancelTournamentRegistration(
  registrationId: string,
): Promise<void> {
  const key = getTournamentsApiKey();
  const url = `${tournamentsApiBase()}/registrations/${encodeURIComponent(registrationId)}`;
  const resp = await ceFetch(url, {
    method: 'DELETE',
    headers: { 'x-api-key': key, Accept: 'application/json' },
  });
  await expectJson<{ ok?: boolean }>(resp);
}

/**
 * List a student's own tournament registrations. Requires the service key.
 *
 * This endpoint ships in parallel (Phase 3); until then it may 404 in dev — we
 * degrade to an empty list on 404 / any non-2xx / network error so the page can
 * still render "not registered" states rather than blowing up.
 */
export async function getStudentTournamentRegistrations(
  studentId: string,
): Promise<CETournamentRegistration[]> {
  let key: string;
  try {
    key = getTournamentsApiKey();
  } catch {
    return [];
  }
  const url = `${tournamentsApiBase()}/students/${encodeURIComponent(studentId)}/registrations`;
  let resp: Response;
  try {
    resp = await ceFetch(url, {
      headers: { 'x-api-key': key, Accept: 'application/json' },
    });
  } catch {
    return [];
  }
  if (resp.status < 200 || resp.status >= 300) return [];
  let body: unknown;
  try {
    body = await resp.json();
  } catch {
    return [];
  }
  const regs =
    body && typeof body === 'object'
      ? (body as { registrations?: unknown }).registrations
      : null;
  return Array.isArray(regs) ? (regs as CETournamentRegistration[]) : [];
}

/**
 * Fetch the set of tournament_results ids that currently exist for the given
 * upload ids — used to detect deleted/re-uploaded results for reversal.
 */
export async function getExistingResultIds(resultIds: string[]): Promise<Set<string>> {
  if (resultIds.length === 0) return new Set();
  const key = getServiceKey();
  const found = new Set<string>();
  // Chunk to keep the `in.(...)` filter within URL limits.
  const CHUNK = 100;
  for (let i = 0; i < resultIds.length; i += CHUNK) {
    const chunk = resultIds.slice(i, i + CHUNK);
    const params = new URLSearchParams({
      select: 'id',
      id: `in.(${chunk.join(',')})`,
      limit: String(chunk.length),
    });
    const resp = await ceFetch(`${ceRestBase()}/tournament_results?${params.toString()}`, {
      headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json' },
    });
    const rows = await expectJson<Array<{ id: string }>>(resp);
    for (const r of rows) found.add(r.id);
  }
  return found;
}
