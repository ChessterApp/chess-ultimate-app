/**
 * Chess Empire tournaments — server view.
 *
 * The shared schedule (branches + rosters, cached across viewers) and the
 * viewer's own part (membership, family, registrations) load in parallel. The
 * schedule renders as soon as it is there; when the viewer part is still
 * running it streams in afterwards as a promise the client view resolves, so a
 * signed-in visitor never waits on their CE lookups to see the schedule. All CE
 * calls (and the service key) stay server-side.
 */
import 'server-only';
import {
  loadCEPublicSchedule,
  loadCEViewer,
  mergeCESnapshot,
  resolveCEViewerUserId,
  type CEViewerSnapshot,
} from '@/lib/ce-tournaments-data';
import CETournamentsView, {
  type CEStreamedViewer,
  type CEViewer,
} from './CETournamentsView';

function toViewer(s: CEViewerSnapshot): CEViewer {
  return s.membership === 'verified'
    ? { state: 'verified', studentName: s.studentName, members: s.members }
    : s.membership === 'unverified'
      ? { state: 'unverified' }
      : { state: 'logged_out' };
}

function toStreamed(s: CEViewerSnapshot): CEStreamedViewer {
  return {
    viewer: toViewer(s),
    registrationsByTournament: s.registrationsByTournament,
    primaryRegistrationByTournament: s.primaryRegistrationByTournament,
  };
}

const NO_VIEWER: CEViewerSnapshot = {
  membership: 'logged_out',
  studentName: null,
  members: [],
  registrationsByTournament: {},
  primaryRegistrationByTournament: {},
};

export default async function ChessEmpireTournaments({
  deepLinkTournamentId = null,
}: {
  deepLinkTournamentId?: string | null;
} = {}) {
  const userId = await resolveCEViewerUserId();
  // Start the viewer lookups before awaiting the (usually cached) schedule.
  const ready: { viewer?: CEViewerSnapshot } = {};
  const viewerPromise = loadCEViewer(userId).then((v) => (ready.viewer = v));
  const schedule = await loadCEPublicSchedule();

  // Viewer already there (or signed out, which needs no lookup): render whole.
  if (ready.viewer || !userId) {
    const viewer = ready.viewer ?? (await viewerPromise);
    const { tournaments, branches } = mergeCESnapshot(schedule, viewer);
    return (
      <CETournamentsView
        tournaments={tournaments}
        branches={branches}
        viewer={toViewer(viewer)}
        deepLinkTournamentId={deepLinkTournamentId}
      />
    );
  }

  const { tournaments, branches } = mergeCESnapshot(schedule, NO_VIEWER);
  return (
    <CETournamentsView
      tournaments={tournaments}
      branches={branches}
      viewer={{ state: 'pending' }}
      viewerPromise={viewerPromise.then(toStreamed)}
      deepLinkTournamentId={deepLinkTournamentId}
    />
  );
}
