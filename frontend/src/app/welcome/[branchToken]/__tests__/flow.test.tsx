/**
 * @vitest-environment jsdom
 *
 * Client state-machine tests for WelcomeFlow. Mocks `fetch` and the Next
 * router; walks the search → confirm happy path and the failure branches
 * (no results, generic error on confirm, 409 already-registered).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';

const routerReplace = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: routerReplace, push: vi.fn() }),
}));

const authStore = { isSignedIn: false as boolean };
vi.mock('@clerk/nextjs', () => ({
  useAuth: () => ({ isSignedIn: authStore.isSignedIn }),
}));

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string, opts?: Record<string, unknown>) =>
    opts ? `${key}:${Object.values(opts).join(',')}` : key,
}));

vi.mock('next/image', () => ({
  default: ({ alt, src }: { alt: string; src: string }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img alt={alt} src={src} />
  ),
}));

vi.mock('@/contexts/OrganizationContext', () => ({
  useBranding: () => ({
    name: 'Chess Empire',
    logoUrl: null,
    primaryColor: '#9333ea',
  }),
  useOrganization: () => ({ org: null, isWhiteLabel: false }),
}));

import WelcomeFlow from '../WelcomeFlow';

const sampleResults = [
  { studentId: 'stu-1', firstName: 'Aiman', lastName: 'Kassymova', branchName: 'Debut', coachName: 'Anna' },
  { studentId: 'stu-2', firstName: 'Aida', lastName: 'Bekova', branchName: 'Debut', coachName: null },
];

interface MockResponse {
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
}

function jsonResponse(body: unknown, status = 200): MockResponse {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

interface FetchCall {
  url: string;
  init?: RequestInit;
}

let fetchCalls: FetchCall[];
let fetchHandler: (call: FetchCall) => Promise<MockResponse>;

beforeEach(() => {
  fetchCalls = [];
  fetchHandler = async () => jsonResponse({ results: [] });
  authStore.isSignedIn = false;
  routerReplace.mockReset();
  global.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();
    fetchCalls.push({ url, init });
    return (await fetchHandler({ url, init })) as unknown as Response;
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function renderFlow() {
  return render(
    <WelcomeFlow branchToken="tok-abc" branchName="Debut" organizationId="org-1" />,
  );
}

async function flushDebounce() {
  // Wait through the 250 ms debounce + a small buffer for fetch microtasks.
  // We use real timers in the flow tests because `findByTestId` / `waitFor`
  // poll with `setTimeout` and would deadlock under `vi.useFakeTimers()`.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 320));
  });
}

describe('WelcomeFlow', () => {
  it('renders heading with branch name on initial render', () => {

    const { getByRole, container } = renderFlow();
    expect(getByRole('heading').textContent).toContain('Debut');
    expect(container.querySelector('#welcome-search')).not.toBeNull();
  });

  it('keeps the search field at 16px (text-base) so iOS does not zoom on focus', () => {
    const { container } = renderFlow();
    const input = container.querySelector('#welcome-search');
    expect(input?.classList.contains('text-base')).toBe(true);
    // No keyboard → no spacer padding on the page wrapper.
    expect((container.firstElementChild as HTMLElement).style.paddingBottom).toBe('');
  });

  it('persists the welcome URL in sessionStorage on mount', () => {
    sessionStorage.clear();
    renderFlow();
    expect(sessionStorage.getItem('ce_welcome_url')).toBe(
      window.location.pathname + window.location.search,
    );
  });

  it('does not search for query shorter than 2 chars', async () => {

    const { container } = renderFlow();
    const input = container.querySelector('#welcome-search') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'a' } });
    await flushDebounce();
    expect(fetchCalls).toHaveLength(0);
  });

  it('searches with debounced query and shows results', async () => {

    fetchHandler = async () => jsonResponse({ results: sampleResults });
    const { container, queryByTestId } = renderFlow();
    const input = container.querySelector('#welcome-search') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'ai' } });
    await flushDebounce();
    await waitFor(() => expect(queryByTestId('welcome-search-results')).not.toBeNull());
    const list = queryByTestId('welcome-search-results')!;
    expect(list.children.length).toBe(2);
    expect(fetchCalls[0].url).toContain('/api/chess-empire/students/search');
    expect(fetchCalls[0].url).toContain('branchToken=tok-abc');
    expect(fetchCalls[0].url).toContain('q=ai');
  });

  it('shows empty state when API returns no results', async () => {

    fetchHandler = async () => jsonResponse({ results: [] });
    const { container } = renderFlow();
    const input = container.querySelector('#welcome-search') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'zz' } });
    await flushDebounce();
    await waitFor(() => {
      expect(container.textContent).toContain('noResults');
    });
  });

  it('happy path: search → confirm → /sign-up?invite', async () => {

    fetchHandler = async (call) => {
      if (call.url.includes('/search')) return jsonResponse({ results: sampleResults });
      if (call.url.includes('/verify')) return jsonResponse({ inviteJwt: 'jwt.token.sig' });
      return jsonResponse({});
    };
    const { container, findByTestId } = renderFlow();
    const input = container.querySelector('#welcome-search') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'ai' } });
    await flushDebounce();
    const list = await findByTestId('welcome-search-results');
    fireEvent.click(list.querySelectorAll('button')[0]);

    // Confirm step.
    await waitFor(() => expect(container.textContent).toContain('confirmTitle'));
    const yesButton = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('confirmYes'),
    ) as HTMLButtonElement;
    expect(yesButton.disabled).toBe(false);
    await act(async () => {
      fireEvent.click(yesButton);
    });

    await waitFor(() => {
      const verifyCall = fetchCalls.find((c) => c.url.includes('/verify'));
      expect(verifyCall).toBeDefined();
      const body = JSON.parse(verifyCall!.init!.body as string);
      expect(body).toEqual({
        branchToken: 'tok-abc',
        studentId: 'stu-1',
      });
    });
    await waitFor(() => {
      expect(routerReplace).toHaveBeenCalledWith('/sign-up?invite=jwt.token.sig');
    });
  });

  it('already signed-in: claims server-side and redirects to /dashboard (never /sign-up)', async () => {
    authStore.isSignedIn = true;
    fetchHandler = async (call) => {
      if (call.url.includes('/search')) return jsonResponse({ results: sampleResults });
      if (call.url.includes('/verify')) return jsonResponse({ inviteJwt: 'jwt.token.sig' });
      if (call.url.includes('/link/claim')) return jsonResponse({ ok: true, state: 'verified' });
      return jsonResponse({});
    };
    const { container, findByTestId } = renderFlow();
    const input = container.querySelector('#welcome-search') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'ai' } });
    await flushDebounce();
    const list = await findByTestId('welcome-search-results');
    fireEvent.click(list.querySelectorAll('button')[0]);

    await waitFor(() => expect(container.textContent).toContain('confirmTitle'));
    const yesButton = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('confirmYes'),
    ) as HTMLButtonElement;
    await act(async () => {
      fireEvent.click(yesButton);
    });

    await waitFor(() => {
      const claimCall = fetchCalls.find((c) => c.url.includes('/link/claim'));
      expect(claimCall).toBeDefined();
      const body = JSON.parse(claimCall!.init!.body as string);
      expect(body).toEqual({ inviteJwt: 'jwt.token.sig' });
    });
    await waitFor(() => {
      expect(routerReplace).toHaveBeenCalledWith('/dashboard');
    });
    // Must NOT bounce an already-authenticated user through sign-up.
    expect(
      routerReplace.mock.calls.some(([url]) => String(url).startsWith('/sign-up')),
    ).toBe(false);
  });

  it('already signed-in: still redirects to /dashboard even if the claim request fails', async () => {
    authStore.isSignedIn = true;
    fetchHandler = async (call) => {
      if (call.url.includes('/search')) return jsonResponse({ results: sampleResults });
      if (call.url.includes('/verify')) return jsonResponse({ inviteJwt: 'jwt.token.sig' });
      if (call.url.includes('/link/claim')) throw new Error('network');
      return jsonResponse({});
    };
    const { container, findByTestId } = renderFlow();
    const input = container.querySelector('#welcome-search') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'ai' } });
    await flushDebounce();
    const list = await findByTestId('welcome-search-results');
    fireEvent.click(list.querySelectorAll('button')[0]);

    await waitFor(() => expect(container.textContent).toContain('confirmTitle'));
    const yesButton = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('confirmYes'),
    ) as HTMLButtonElement;
    await act(async () => {
      fireEvent.click(yesButton);
    });

    await waitFor(() => {
      expect(routerReplace).toHaveBeenCalledWith('/dashboard');
    });
  });

  it('renders a Coach badge on coach results and the confirm card, and sends type:coach', async () => {
    const coachResults = [
      { studentId: 'co-1', firstName: 'Anna', lastName: 'Petrova', branchName: 'Debut', coachName: null, type: 'coach' as const },
    ];
    fetchHandler = async (call) => {
      if (call.url.includes('/search')) return jsonResponse({ results: coachResults });
      if (call.url.includes('/verify')) return jsonResponse({ inviteJwt: 'jwt.token.sig' });
      return jsonResponse({});
    };
    const { container, findByTestId, queryByTestId } = renderFlow();
    const input = container.querySelector('#welcome-search') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'an' } });
    await flushDebounce();
    const list = await findByTestId('welcome-search-results');
    // Badge in the search list.
    expect(list.querySelector('[data-testid="welcome-coach-badge"]')).not.toBeNull();

    fireEvent.click(list.querySelectorAll('button')[0]);
    await waitFor(() => expect(container.textContent).toContain('confirmTitle'));
    // Badge on the confirm card.
    expect(queryByTestId('welcome-confirm-coach-badge')).not.toBeNull();

    const yesButton = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('confirmYes'),
    ) as HTMLButtonElement;
    await act(async () => {
      fireEvent.click(yesButton);
    });
    await waitFor(() => {
      const verifyCall = fetchCalls.find((c) => c.url.includes('/verify'));
      expect(verifyCall).toBeDefined();
      const body = JSON.parse(verifyCall!.init!.body as string);
      expect(body).toEqual({ branchToken: 'tok-abc', studentId: 'co-1', type: 'coach' });
    });
  });

  it('does not render a Coach badge for student results', async () => {
    fetchHandler = async () => jsonResponse({ results: sampleResults });
    const { container, findByTestId } = renderFlow();
    const input = container.querySelector('#welcome-search') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'ai' } });
    await flushDebounce();
    const list = await findByTestId('welcome-search-results');
    expect(list.querySelector('[data-testid="welcome-coach-badge"]')).toBeNull();
  });

  it('shows a generic error when verify fails', async () => {

    fetchHandler = async (call) => {
      if (call.url.includes('/search')) return jsonResponse({ results: sampleResults });
      if (call.url.includes('/verify')) return jsonResponse({ error: 'upstream_error' }, 502);
      return jsonResponse({});
    };
    const { container, findByTestId } = renderFlow();
    const input = container.querySelector('#welcome-search') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'ai' } });
    await flushDebounce();
    const list = await findByTestId('welcome-search-results');
    fireEvent.click(list.querySelectorAll('button')[0]);

    await waitFor(() => expect(container.textContent).toContain('confirmTitle'));
    const yesButton = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('confirmYes'),
    ) as HTMLButtonElement;
    await act(async () => {
      fireEvent.click(yesButton);
    });

    await waitFor(() => expect(container.textContent).toContain('genericError'));
    // Not redirected on failure.
    expect(routerReplace).not.toHaveBeenCalled();
  });

  it('redirects to /registered on 409 ALREADY_REGISTERED', async () => {

    fetchHandler = async (call) => {
      if (call.url.includes('/search')) return jsonResponse({ results: sampleResults });
      if (call.url.includes('/verify')) return jsonResponse({ error: 'ALREADY_REGISTERED' }, 409);
      return jsonResponse({});
    };
    const { container, findByTestId } = renderFlow();
    const input = container.querySelector('#welcome-search') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'ai' } });
    await flushDebounce();
    const list = await findByTestId('welcome-search-results');
    fireEvent.click(list.querySelectorAll('button')[0]);

    await waitFor(() => expect(container.textContent).toContain('confirmTitle'));
    const yesButton = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('confirmYes'),
    ) as HTMLButtonElement;
    await act(async () => {
      fireEvent.click(yesButton);
    });

    await waitFor(() => {
      expect(routerReplace).toHaveBeenCalledWith('/welcome/tok-abc/registered');
    });
  });
});
