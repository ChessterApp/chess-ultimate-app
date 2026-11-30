/**
 * Shared-cache tags for org-level gamification reads (Nav speed P4). The data
 * behind them is the same for every student of the org (rank ladder, config,
 * legions, seasons, season standings), so it is cached across viewers; every
 * write path in this app drops the org's tags. Writes made elsewhere (Flask
 * direct, SQL) are bounded by the TTLs in store.ts / standings-store.ts.
 */
import 'server-only';
import { invalidateSharedCache } from '@/lib/shared-cache';

/** Rank ladder, settings/config, legions, seasons. */
export const gamificationOrgTag = (orgId: string) => `gamification-org:${orgId}`;
/** Live season standings (ledger aggregate). */
export const gamificationStandingsTag = (orgId: string) => `gamification-standings:${orgId}`;
/** CE student → branch (one entry per student id). */
export const CE_STUDENT_BRANCH_TAG = 'ce-student-branch';

/** Admin edit of ranks/settings/legions/seasons: structure and standings both change. */
export function invalidateGamificationOrg(orgId: string): void {
  invalidateSharedCache(gamificationOrgTag(orgId), gamificationStandingsTag(orgId));
}

/** Ledger changed (sync, reversal, trophy grant, season close). */
export function invalidateGamificationStandings(orgId: string): void {
  invalidateSharedCache(gamificationStandingsTag(orgId));
}

/** For the admin proxies: drop the org's cached structure once the write succeeded. */
export function invalidateGamificationOrgOnOk<R extends Response>(res: R, orgId: string): R {
  if (res.ok) invalidateGamificationOrg(orgId);
  return res;
}
