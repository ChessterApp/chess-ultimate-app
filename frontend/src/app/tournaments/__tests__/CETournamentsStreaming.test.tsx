/**
 * @vitest-environment jsdom
 *
 * Nav speed P4 — the CE tournaments viewer part streams in after the shared
 * schedule. The server view renders the schedule with a `pending` viewer when
 * the viewer lookups are still running, and the client view applies the
 * streamed registrations without losing the accordion state.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { render, screen, cleanup, fireEvent, waitFor, act } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
}));

const data = vi.hoisted(() => ({
  userId: 'user-1' as string | null,
  viewer: null as null | (() => Promise<unknown>),
}));
const SCHEDULE = {
  branches: [{ id: 'br-1', name: 'Almaty Arena' }],
  tournaments: [
    {
      id: 't-1', name: 'Spring Open', info: null, tournament_date: '2026-03-14', start_time: '10:30:00',
      time_format: 'Blitz', registration_fee: 0, rounds: 7, capacity: 20, status: 'open',
      registered_count: 1, branch_id: 'br-1', branch_name: 'Almaty Arena', registration_deadline: null,
      roster: ['Aru'],
    },
  ],
};
const VERIFIED = {
  membership: 'verified',
  studentName: 'Aru',
  members: [{ studentId: 's-1', name: 'Aru', relationship: 'self', source: 'chess_empire' }],
  registrationsByTournament: { 't-1': [{ studentId: 's-1', registrationId: 'reg-1' }] },
  primaryRegistrationByTournament: { 't-1': 'reg-1' },
};
vi.mock('@/lib/ce-tournaments-data', async (orig) => {
  const real = await orig<typeof import('@/lib/ce-tournaments-data')>();
  return {
    mergeCESnapshot: real.mergeCESnapshot,
    resolveCEViewerUserId: async () => data.userId,
    loadCEPublicSchedule: async () => SCHEDULE,
    loadCEViewer: (uid: string | null) =>
      uid ? data.viewer!() : Promise.resolve({ ...VERIFIED, membership: 'logged_out', members: [],
        studentName: null, registrationsByTournament: {}, primaryRegistrationByTournament: {} }),
  };
});

import en from '../../../../messages/en.json';
import ChessEmpireTournaments from '../ChessEmpireTournaments';
import CETournamentsView from '../CETournamentsView';

type ViewProps = React.ComponentProps<typeof CETournamentsView>;

function mount(node: React.ReactElement) {
  return render(
    <NextIntlClientProvider locale="en" messages={en as Record<string, unknown>}>
      {node}
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  data.userId = 'user-1';
  data.viewer = () => Promise.resolve(VERIFIED);
  vi.stubGlobal('fetch', vi.fn());
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('ChessEmpireTournaments (server) — viewer streaming', () => {
  it('renders whole when the viewer is ready with the schedule', async () => {
    const el = (await ChessEmpireTournaments()) as React.ReactElement<ViewProps>;
    expect(el.props.viewer).toEqual({ state: 'verified', studentName: 'Aru', members: VERIFIED.members });
    expect(el.props.viewerPromise).toBeUndefined();
    expect(el.props.tournaments[0].is_registered).toBe(true);
  });

  it('signed out: no viewer lookup to wait on', async () => {
    data.userId = null;
    const el = (await ChessEmpireTournaments()) as React.ReactElement<ViewProps>;
    expect(el.props.viewer).toEqual({ state: 'logged_out' });
    expect(el.props.viewerPromise).toBeUndefined();
  });

  it('slow viewer: schedule first with a pending viewer, the rest streams', async () => {
    let release!: () => void;
    data.viewer = () => new Promise((r) => (release = () => r(VERIFIED)));
    const el = (await ChessEmpireTournaments()) as React.ReactElement<ViewProps>;
    expect(el.props.viewer).toEqual({ state: 'pending' });
    expect(el.props.tournaments[0].is_registered).toBe(false);
    expect(el.props.tournaments[0].roster).toEqual(['Aru']);
    release();
    const streamed = await el.props.viewerPromise!;
    expect(streamed.viewer.state).toBe('verified');
    expect(streamed.primaryRegistrationByTournament).toEqual({ 't-1': 'reg-1' });
  });
});

describe('CETournamentsView — streamed viewer', () => {
  it('applies streamed registrations and keeps the expanded branch', async () => {
    let release!: () => void;
    const viewerPromise = new Promise<NonNullable<ViewProps['viewerPromise']> extends Promise<infer V> ? V : never>(
      (r) =>
        (release = () =>
          r({
            viewer: { state: 'verified', studentName: 'Aru', members: VERIFIED.members as never },
            registrationsByTournament: VERIFIED.registrationsByTournament,
            primaryRegistrationByTournament: VERIFIED.primaryRegistrationByTournament,
          })),
    );
    const cards = SCHEDULE.tournaments.map((t) => ({
      ...t, registration_id: null, is_registered: false, registrations: [],
    }));
    mount(
      <CETournamentsView
        tournaments={cards}
        branches={SCHEDULE.branches}
        viewer={{ state: 'pending' }}
        viewerPromise={viewerPromise}
      />,
    );
    fireEvent.click(screen.getByText('Almaty Arena'));
    // Pending: no logged-out / unverified banner, and a click does nothing.
    expect(screen.queryByText(en.ceTournaments.signInToRegister, { exact: false })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: en.ceTournaments.register }));
    expect(fetch).not.toHaveBeenCalled();

    await act(async () => release());
    await waitFor(() => expect(screen.getByText(en.ceTournaments.registered)).toBeTruthy());
    // Still expanded: the cancel action is visible without re-clicking the branch.
    expect(screen.getByRole('button', { name: en.ceTournaments.cancelRegistration })).toBeTruthy();
  });
});
