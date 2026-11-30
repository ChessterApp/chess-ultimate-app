/**
 * Chess Empire tournaments — shared server-side snapshot.
 *
 * Single source of truth for the CE tournament schedule + rosters + the viewer's
 * own registration status. Consumed by both the SSR view
 * (`ChessEmpireTournaments`) and the polling API route
 * (`/api/chess-empire/tournaments`) so the initial paint and every 15s refresh
 * produce byte-identical card shapes. All CE calls (and the service key) stay
 * server-side.
 *
 * The design is a faithful port of the vanilla public schedule
 * (chess-empire-database/tournaments.js): branches (excluding EXCLUDED_BRANCHES)
 * with upcoming counts, per-tournament full-name rosters, capacity meters.
 */
import 'server-only';
import { auth } from '@clerk/nextjs/server';
import {
  getVerifiedMembersForUser,
  type MemberRelationship,
  type MemberSource,
} from '@/lib/chess-empire-member';
import { getFamilyLinkedStudentIds } from '@/lib/family-link-invite';
import {
  listTournaments,
  listBranches,
  getStudentTournamentRegistrations,
  getStudentDisplayName,
  getTournamentRoster,
} from '@/lib/chess-empire-client';
import { cachedShared, invalidateSharedCache } from '@/lib/shared-cache';

/** Branches hidden from the public schedule (mirrors the vanilla page). */
export const EXCLUDED_BRANCHES = ['НИШ', 'Online', 'Детский Дом'];

export interface CETournamentCard {
  id: string;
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
  branch_id: string | null;
  branch_name: string | null;
  /** ISO deadline for the flip-clock countdown, when the schedule exposes one. */
  registration_deadline: string | null;
  /** Registered players' full names, in registration order. */
  roster: string[];
  /**
   * Non-null when the PRIMARY member is already registered. Kept for byte
   * compatibility with single-link callers and the poll route; multi-member UI
   * reads `registrations` instead.
   */
  registration_id: string | null;
  is_registered: boolean;
  /**
   * Every family member registered for this tournament (studentId →
   * registrationId). Empty for a logged-out/unverified viewer. A single-link
   * account has at most one entry — mirroring `registration_id`.
   */
  registrations: CETournamentRegistration[];
}

export interface CETournamentRegistration {
  studentId: string;
  registrationId: string;
}

/** A verified family member the viewer may register/cancel. */
export interface CETournamentMember {
  studentId: string;
  name: string | null;
  relationship: MemberRelationship;
  /** Onboarding track — the tournaments view lowers the add gate for 'online'. */
  source: MemberSource;
}

export interface CEBranchRef {
  id: string;
  name: string;
}

export type CEMembership = 'logged_out' | 'unverified' | 'verified';

export interface CETournamentSnapshot {
  membership: CEMembership;
  /** Display name of the PRIMARY member (byte-compatible single-link field). */
  studentName: string | null;
  /** Every verified family member; empty unless `membership === 'verified'`. */
  members: CETournamentMember[];
  branches: CEBranchRef[];
  tournaments: CETournamentCard[];
}

/** A schedule card without the viewer's registration fields (shared by every viewer). */
export type CEPublicTournamentCard = Omit<
  CETournamentCard,
  'registration_id' | 'is_registered' | 'registrations'
>;

export interface CEPublicSchedule {
  branches: CEBranchRef[];
  tournaments: CEPublicTournamentCard[];
}

/** The viewer-specific half of the snapshot. */
export interface CEViewerSnapshot {
  membership: CEMembership;
  studentName: string | null;
  members: CETournamentMember[];
  /** tournament id → every family member registered for it. */
  registrationsByTournament: Record<string, CETournamentRegistration[]>;
  /** tournament id → the PRIMARY member's registration id. */
  primaryRegistrationByTournament: Record<string, string>;
}

/** Cache tag for the public schedule; dropped on every register/cancel. */
export const CE_TOURNAMENTS_TAG = 'ce-tournaments';
/** Rosters change on register/cancel made in the CE app too; the 15 s poll reads through this. */
export const CE_TOURNAMENTS_TTL_S = 30;

async function fetchCEPublicSchedule(): Promise<CEPublicSchedule> {
  // Schedule and branch directory in parallel; a failed schedule throws so the
  // empty answer is never cached. The branch directory is best-effort.
  const [rawTournaments, branchRows] = await Promise.all([
    listTournaments(true),
    listBranches().catch(() => [] as Awaited<ReturnType<typeof listBranches>>),
  ]);

  // Rosters for every upcoming tournament, in parallel. Each is best-effort —
  // a failed roster degrades to [] without sinking the whole snapshot.
  const rosterLists = await Promise.all(
    rawTournaments.map((t) => getTournamentRoster(t.id).catch(() => [])),
  );
  const rosterById = new Map<string, string[]>();
  rawTournaments.forEach((t, i) => rosterById.set(t.id, rosterLists[i] ?? []));

  // Branch accordion. Prefer the full CE branch directory so empty branches
  // still render (with a "No tournaments" badge) like the vanilla page; fall
  // back to branches derived from the tournament rows if the directory is
  // unavailable. Excludes EXCLUDED_BRANCHES either way.
  const branchMap = new Map<string, string>();
  for (const b of branchRows) {
    if (!EXCLUDED_BRANCHES.includes(b.name)) branchMap.set(b.id, b.name);
  }
  for (const t of rawTournaments) {
    if (
      t.branch &&
      !EXCLUDED_BRANCHES.includes(t.branch.name) &&
      !branchMap.has(t.branch.id)
    ) {
      branchMap.set(t.branch.id, t.branch.name);
    }
  }
  const branches: CEBranchRef[] = [...branchMap.entries()]
    .map(([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const tournaments: CEPublicTournamentCard[] = rawTournaments
    .filter((t) => !(t.branch && EXCLUDED_BRANCHES.includes(t.branch.name)))
    .map((t) => {
      const roster = rosterById.get(t.id) ?? [];
      return {
        id: t.id,
        name: t.name,
        info: t.info,
        tournament_date: t.tournament_date,
        start_time: t.start_time,
        time_format: t.time_format,
        registration_fee: t.registration_fee,
        rounds: t.rounds,
        capacity: t.capacity,
        status: t.status,
        // Roster is the source of truth for who's registered; fall back to the
        // list endpoint's count only when the roster fetch came back empty.
        registered_count: roster.length || t.registered_count,
        branch_id: t.branch_id,
        branch_name: t.branch?.name ?? null,
        registration_deadline:
          (t as { registration_deadline?: string | null }).registration_deadline ??
          null,
        roster,
      };
    });

  return { branches, tournaments };
}

const cachedCEPublicSchedule = cachedShared('ce-tournaments-public', fetchCEPublicSchedule, {
  ttlS: CE_TOURNAMENTS_TTL_S,
  tags: () => [CE_TOURNAMENTS_TAG],
});

/**
 * Tournaments, rosters and branches — identical for every viewer, so shared
 * across requests (`CE_TOURNAMENTS_TTL_S`, tag `CE_TOURNAMENTS_TAG`).
 */
export async function loadCEPublicSchedule(): Promise<CEPublicSchedule> {
  try {
    return await cachedCEPublicSchedule();
  } catch (err) {
    console.error('[ce-tournaments] schedule fetch failed', err);
    return { branches: [], tournaments: [] };
  }
}

/** Drop the shared schedule (rosters/counts) after a registration change. */
export function invalidateCETournaments(): void {
  invalidateSharedCache(CE_TOURNAMENTS_TAG);
}

const LOGGED_OUT: CEViewerSnapshot = {
  membership: 'logged_out',
  studentName: null,
  members: [],
  registrationsByTournament: {},
  primaryRegistrationByTournament: {},
};

/**
 * Viewer membership + every family member's registrations + display names.
 * Never cached (registrations are personal and change on every click). Two
 * rounds: owned links ∥ family edges, then names ∥ registrations. A family
 * account holds several verified links; each member's name and registration
 * set is fetched best-effort (a failure degrades that member to a null name /
 * no registrations without sinking the snapshot).
 */
export async function loadCEViewer(userId: string | null): Promise<CEViewerSnapshot> {
  if (!userId) return LOGGED_OUT;
  try {
    // Students reached ONLY through an accepted family edge (self-registered /
    // cross-branch kids) are unioned in below. The edge lookup is best-effort
    // ([] on failure) so it never blocks the owned members.
    const [verifiedRows, edgeRows] = await Promise.all([
      getVerifiedMembersForUser(userId),
      getFamilyLinkedStudentIds(userId).catch(
        () => [] as Awaited<ReturnType<typeof getFamilyLinkedStudentIds>>,
      ),
    ]);
    const verified = verifiedRows.filter(
      (m): m is typeof m & { studentId: string } => !!m.studentId,
    );
    // Deduped against owned rows — a member row always wins over an edge — so
    // an edge never double-lists a student already owned. Without the union
    // edge-linked kids are registerable by the API but invisible in the picker.
    const ownedIds = new Set(verified.map((m) => m.studentId));
    const familyEdges = edgeRows.filter(
      (f) => f.studentId && !ownedIds.has(f.studentId),
    );

    // One unified, resolvable member list: owned rows first (so 'self' /
    // ordering wins for the primary), then edge-only students.
    const resolvable: CETournamentMember[] = [
      ...verified.map((m) => ({
        studentId: m.studentId,
        name: null as string | null,
        relationship: m.relationship,
        source: m.source,
      })),
      ...familyEdges.map((f) => ({
        studentId: f.studentId,
        name: f.name,
        relationship: f.relationship as MemberRelationship,
        // Edge students are real branch players registered via the CE API.
        source: 'chess_empire' as MemberSource,
      })),
    ];

    if (resolvable.length === 0) return { ...LOGGED_OUT, membership: 'unverified' };

    // Deterministic primary — 'self' wins, else the first entry (owned rows
    // lead), matching `pickPrimaryState` in the member lib. Edge-only
    // students never take the primary slot unless nothing is owned.
    const primary =
      resolvable.find((m) => m.relationship === 'self') ?? resolvable[0];

    const [names, regLists] = await Promise.all([
      Promise.all(
        resolvable.map((m) =>
          getStudentDisplayName(m.studentId).catch(() => null),
        ),
      ),
      Promise.all(
        resolvable.map((m) =>
          getStudentTournamentRegistrations(m.studentId).catch(() => []),
        ),
      ),
    ]);

    const members = resolvable.map((m, i) => ({
      studentId: m.studentId,
      // Prefer a freshly-resolved display name; fall back to the edge's
      // stored name when the live lookup returns nothing.
      name: names[i] ?? m.name,
      relationship: m.relationship,
      source: m.source,
    }));

    const registrationsByTournament: Record<string, CETournamentRegistration[]> = {};
    const primaryRegistrationByTournament: Record<string, string> = {};
    resolvable.forEach((m, i) => {
      for (const r of regLists[i]) {
        (registrationsByTournament[r.tournament_id] ??= []).push({
          studentId: m.studentId,
          registrationId: r.id,
        });
        if (m.studentId === primary.studentId) {
          primaryRegistrationByTournament[r.tournament_id] = r.id;
        }
      }
    });

    return {
      membership: 'verified',
      studentName:
        members.find((m) => m.studentId === primary.studentId)?.name ?? null,
      members,
      registrationsByTournament,
      primaryRegistrationByTournament,
    };
  } catch (err) {
    console.error('[ce-tournaments] viewer resolution failed', err);
    // Same outcome as before: a failed lookup leaves the signed-in viewer
    // without membership rather than sinking the schedule.
    return LOGGED_OUT;
  }
}

/** Merge the shared schedule with one viewer's registrations. */
export function mergeCESnapshot(
  schedule: CEPublicSchedule,
  viewer: CEViewerSnapshot,
): CETournamentSnapshot {
  return {
    membership: viewer.membership,
    studentName: viewer.studentName,
    members: viewer.members,
    branches: schedule.branches,
    tournaments: schedule.tournaments.map((t) => ({
      ...t,
      registration_id: viewer.primaryRegistrationByTournament[t.id] ?? null,
      is_registered: t.id in viewer.primaryRegistrationByTournament,
      registrations: viewer.registrationsByTournament[t.id] ?? [],
    })),
  };
}

/** The viewer's Clerk id, or null when signed out / auth unavailable. */
export async function resolveCEViewerUserId(): Promise<string | null> {
  try {
    return (await auth()).userId ?? null;
  } catch (err) {
    console.error('[ce-tournaments] viewer resolution failed', err);
    return null;
  }
}

/** Shared schedule (cached) and the viewer's part (fresh), in parallel. */
export async function loadCETournamentSnapshot(): Promise<CETournamentSnapshot> {
  const userId = await resolveCEViewerUserId();
  const [schedule, viewer] = await Promise.all([
    loadCEPublicSchedule(),
    loadCEViewer(userId),
  ]);
  return mergeCESnapshot(schedule, viewer);
}
