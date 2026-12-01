// @vitest-environment jsdom
/**
 * Game picker (Lichess tab) feedback: spinner while games load, a translated
 * "player not found" on a Lichess 404, and a distinct error on network failure.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import React from 'react';

vi.mock('next-intl', () => {
  const t = (key: string) => key;
  (t as any).has = () => false;
  return { useTranslations: () => t, useFormatter: () => ({ dateTime: () => '' }) };
});

const { apiFetchMock } = vi.hoisted(() => ({ apiFetchMock: vi.fn() }));
vi.mock('@/lib/api', async () => {
  const actual: any = await vi.importActual('@/lib/api');
  return { ...actual, apiFetch: apiFetchMock };
});

import UserLichessGames from '../UserLichessGames';
import { ApiError } from '@/lib/api';

describe('UserLichessGames — search feedback', () => {
  beforeEach(() => {
    apiFetchMock.mockReset();
    window.localStorage.setItem('lichess-username', JSON.stringify('someone'));
  });
  afterEach(() => {
    cleanup();
    window.localStorage.clear();
  });

  it('shows a spinner while the search is pending', async () => {
    apiFetchMock.mockReturnValue(new Promise(() => {}));
    render(<UserLichessGames loadPGN={() => {}} setOpen={() => {}} />);
    expect(screen.getByLabelText('searching')).toBeTruthy();
  });

  it('shows "player not found" when Lichess answers 404', async () => {
    apiFetchMock.mockRejectedValue(new ApiError('Request failed: 404', 404));
    render(<UserLichessGames loadPGN={() => {}} setOpen={() => {}} />);
    expect((await screen.findByRole('alert')).textContent).toBe('playerNotFound');
  });

  it('shows a distinct error on network failure', async () => {
    apiFetchMock.mockRejectedValue(new ApiError('Network error', 0));
    render(<UserLichessGames loadPGN={() => {}} setOpen={() => {}} />);
    expect((await screen.findByRole('alert')).textContent).toBe('searchError');
  });

  it('keeps "no games" for an existing player with no games', async () => {
    apiFetchMock.mockResolvedValue('');
    render(<UserLichessGames loadPGN={() => {}} setOpen={() => {}} />);
    expect(await screen.findByText('noGames')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
