/**
 * GET /api/chess-empire/link/members
 *
 * The caller's family allowlist — every VERIFIED Chess Empire link the signed-in
 * Clerk user owns, with each member's display name, relationship tag
 * (self/child/other), link status and onboarding source (chess_empire/online).
 * Backs the Family card on the profile page (a client component that can't call
 * the server-only membership lib directly).
 *
 * Also returns `branchToken`: a currently-valid branch invite token resolved
 * server-side from the primary verified member (student → CE branch → active
 * `branch_invite_tokens` row). This lets the "add family member" panel scope its
 * student search on any signed-in device, not just the one that stashed the
 * branch-welcome URL during onboarding. `null` when no active token is found.
 *
 * Never reveals other users' links — every row is scoped to the caller's own
 * Clerk user id by the underlying membership lib.
 */
import 'server-only';
import { NextResponse } from 'next/server';
import { auth } from '@clerk/nextjs/server';
import { getVerifiedMembersForUser } from '@/lib/chess-empire-member';
import { getFamilyLinkedStudentIds } from '@/lib/family-link-invite';
import {
  getActiveBranchToken,
  getStudentBranchCached,
  getStudentDisplayNameCached,
} from '@/lib/ce-read-cache';

/**
 * Resolve a currently-valid, non-online branch invite token for the branch the
 * given student belongs to. Best-effort: returns null on any failure so the
 * add-member panel simply falls back to its "open your invite link" copy. Both
 * steps read through the shared CE caches (`ce-read-cache.ts`).
 */
async function resolveBranchTokenForStudent(
  studentId: string,
): Promise<string | null> {
  try {
    const branchId = await getStudentBranchCached(studentId);
    if (!branchId) return null;
    return await getActiveBranchToken(branchId);
  } catch {
    return null;
  }
}

/**
 * Rounds (Nav speed P4): owned links ∥ family edges, then every name ∥ the
 * branch token. CE names, the student's branch and the branch's tokens come
 * from shared caches, so a warm call is one Supabase round.
 */
export async function GET() {
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const [members, familyLinked] = await Promise.all([
      getVerifiedMembersForUser(userId),
      // Students reached via accepted cross-branch family invites. Best-effort.
      getFamilyLinkedStudentIds(userId).catch(
        () => [] as Awaited<ReturnType<typeof getFamilyLinkedStudentIds>>,
      ),
    ]);

    // Server-side branch resolution for the cross-device add-member flow: derive
    // the branch from the primary verified member ('self' wins, else the first).
    const primary = members.find((m) => m.relationship === 'self') ?? members[0];

    // Edge-linked students are real linked accounts, shown so the tournament
    // picker can register them too. De-duped against owned rows.
    const ownedIds = new Set(members.map((m) => m.studentId as string));
    const edges = familyLinked.filter((f) => !ownedIds.has(f.studentId));

    const [owned, linked, branchToken] = await Promise.all([
      Promise.all(
        members.map(async (m) => ({
          studentId: m.studentId as string,
          name: m.studentId ? await getStudentDisplayNameCached(m.studentId) : null,
          relationship: m.relationship,
          status: m.state,
          // Onboarding track — the client forks the add-member UI on the primary
          // member's source ('online' → invite form; 'chess_empire' → roster search).
          source: m.source,
        })),
      ),
      Promise.all(
        edges.map(async (f) => ({
          studentId: f.studentId,
          name: (await getStudentDisplayNameCached(f.studentId)) ?? f.name,
          relationship: f.relationship,
          status: 'verified' as const,
          source: 'chess_empire' as const,
        })),
      ),
      primary?.studentId ? resolveBranchTokenForStudent(primary.studentId) : Promise.resolve(null),
    ]);

    return NextResponse.json({ members: [...owned, ...linked], branchToken });
  } catch (err) {
    console.error('[chess-empire/link/members] lookup failed', err);
    return NextResponse.json({ error: 'server_error' }, { status: 500 });
  }
}
