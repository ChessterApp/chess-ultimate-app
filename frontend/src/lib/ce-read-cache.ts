/**
 * Cross-request caches for Chess Empire reads that are keyed by a CE id and do
 * not change per viewer (Nav speed P4): a student's display name and branch,
 * and a branch's active invite tokens. Callers only ever ask for ids they are
 * already authorized for (their own verified students), so the cache key is
 * the CE id. TTLs bound changes made in the CE app; token writes made here
 * drop the token cache.
 */
import 'server-only';
import { fetchStudentDisplayName, getStudentBranches } from '@/lib/chess-empire-client';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { cachedShared, invalidateSharedCache } from '@/lib/shared-cache';

export const CE_READ_TTL_S = 300;
export const CE_STUDENT_NAME_TAG = 'ce-student-name';
export const CE_STUDENT_BRANCH_TAG = 'ce-student-branch';
export const CE_BRANCH_TOKEN_TAG = 'ce-branch-token';

const nameCached = cachedShared('ce-student-name', (id: string) => fetchStudentDisplayName(id), {
  ttlS: CE_READ_TTL_S,
  tags: () => [CE_STUDENT_NAME_TAG],
});

/** «First Last» or null; a failed lookup is not cached and resolves null. */
export function getStudentDisplayNameCached(studentId: string): Promise<string | null> {
  return nameCached(studentId).catch(() => null);
}

/** A student's CE branch id (null when none); throws on a failed lookup. */
export const getStudentBranchCached = cachedShared(
  'ce-student-branch',
  async (studentId: string) => (await getStudentBranches([studentId])).get(studentId) ?? null,
  { ttlS: CE_READ_TTL_S, tags: () => [CE_STUDENT_BRANCH_TAG] },
);

interface TokenCandidate {
  token: string;
  expires_at: string | null;
  created_at: string | null;
}

/** Non-revoked, non-online tokens of a branch (expiry is checked at read time). */
const branchTokenCandidates = cachedShared(
  'ce-branch-tokens',
  async (branchId: string): Promise<TokenCandidate[]> => {
    const { data, error } = await supabaseAdmin
      .from('branch_invite_tokens')
      .select('token, kind, expires_at, revoked_at, created_at')
      .eq('external_branch_id', branchId);
    if (error || !data) throw new Error(error?.message ?? 'branch_invite_tokens read failed');
    return (data as Array<TokenCandidate & { kind: string | null; revoked_at: string | null }>)
      .filter((row) => !row.revoked_at && row.kind !== 'online')
      .map(({ token, expires_at, created_at }) => ({ token, expires_at, created_at }));
  },
  { ttlS: CE_READ_TTL_S, tags: () => [CE_BRANCH_TOKEN_TAG] },
);

/** The newest currently-valid (non-online) invite token of a branch, or null. */
export async function getActiveBranchToken(branchId: string): Promise<string | null> {
  const now = Date.now();
  const active = (await branchTokenCandidates(branchId)).filter(
    (row) => !row.expires_at || new Date(row.expires_at).getTime() >= now,
  );
  // Newest token per branch wins — mirrors the /register picker.
  active.sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
  return active[0]?.token ?? null;
}

/** After an invite token insert/rotate/revoke. */
export function invalidateBranchTokens(): void {
  invalidateSharedCache(CE_BRANCH_TOKEN_TAG);
}
