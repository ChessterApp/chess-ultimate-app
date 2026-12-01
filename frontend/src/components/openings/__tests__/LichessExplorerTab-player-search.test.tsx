// @vitest-environment jsdom
/**
 * Lichess player search feedback (QA 30.11 #7): the username is verified via
 * /api/onboarding/verify-player before the slow explorer query. While pending
 * the Search button shows a spinner and is disabled; a 404 shows "not found",
 * a network failure shows a distinct error.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import React from 'react';

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));

const { explorerCalls } = vi.hoisted(() => ({ explorerCalls: [] as any[] }));
vi.mock('@/hooks/useLichessExplorer', () => ({
  useLichessExplorer: (opts: any) => {
    explorerCalls.push(opts);
    return { data: null, loading: false, error: null, upstreamDown: false, retry: vi.fn() };
  },
}));
vi.mock('../GameTable', () => ({ default: () => null }));
vi.mock('../EmptyState', () => ({ default: () => null }));

import LichessExplorerTab from '../LichessExplorerTab';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

function setup() {
  render(<LichessExplorerTab fen={START} database="lichess" onDatabaseChange={() => {}} />);
  fireEvent.change(screen.getByPlaceholderText('lichessPlayer.usernamePlaceholder'), {
    target: { value: 'DrNykterstein' },
  });
}

const searchButton = () => screen.getByRole('button', { name: /lichessPlayer\.(search|searching)/ });

describe('LichessExplorerTab — player search feedback', () => {
  beforeEach(() => { explorerCalls.length = 0; });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it('shows a spinner and disables Search while the lookup is pending (no double submit)', async () => {
    let resolve!: (r: Response) => void;
    const fetchMock = vi.fn(() => new Promise<Response>((r) => { resolve = r; }));
    vi.stubGlobal('fetch', fetchMock);
    setup();

    await act(async () => { fireEvent.click(searchButton()); });
    expect(searchButton().textContent).toContain('lichessPlayer.searching');
    expect((searchButton() as HTMLButtonElement).disabled).toBe(true);
    expect(searchButton().querySelector('.MuiCircularProgress-root')).toBeTruthy();

    await act(async () => { fireEvent.click(searchButton()); });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toContain('platform=lichess&username=DrNykterstein');

    await act(async () => { resolve(new Response(JSON.stringify({ found: true }), { status: 200 })); });
    expect(searchButton().textContent).toContain('lichessPlayer.search');
    expect(explorerCalls.at(-1)?.player).toBe('DrNykterstein');
  });

  it('shows "player not found" when Lichess has no such user', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ found: false }), { status: 200 })));
    setup();

    await act(async () => { fireEvent.click(searchButton()); });
    expect(screen.getByRole('alert').textContent).toBe('lichessPlayer.notFound');
    expect(explorerCalls.at(-1)?.player).toBe('');
  });

  it('shows a distinct error on network failure', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    setup();

    await act(async () => { fireEvent.click(searchButton()); });
    expect(screen.getByRole('alert').textContent).toBe('lichessPlayer.searchError');
  });

  it('treats an upstream 502 as an error, not as "not found"', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 502 })));
    setup();

    await act(async () => { fireEvent.click(searchButton()); });
    expect(screen.getByRole('alert').textContent).toBe('lichessPlayer.searchError');
  });
});
