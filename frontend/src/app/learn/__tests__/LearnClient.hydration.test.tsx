/** @vitest-environment jsdom */
import { describe, it, expect, vi } from 'vitest';
import React, { act } from 'react';
import { renderToString } from 'react-dom/server';
import { hydrateRoot } from 'react-dom/client';

const auth = vi.hoisted(() => ({ isSignedIn: false, isLoaded: false }));

vi.mock('@clerk/nextjs', () => ({
  useAuth: () => auth,
  SignInButton: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => `[${key}]`,
  useLocale: () => 'en',
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn() }) }));
vi.mock('next/image', () => ({
  __esModule: true,
  // eslint-disable-next-line @next/next/no-img-element
  default: (props: { alt?: string }) => <img alt={props.alt || ''} />,
}));
vi.mock('@/lib/cache/localCourses', () => ({
  useLocalCourses: () => ({ data: [], error: null, isLoading: false }),
}));
vi.mock('@/components/ToastProvider', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock('@/hooks/useCourseProgress', () => ({ useCourseProgress: () => ({ courseProgress: {} }) }));
vi.mock('@/components/gamification/LessonPath', () => ({ LessonPath: () => null }));
vi.mock('@/components/mascot/SpeechBubble', () => ({
  SpeechBubble: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

import LearnClient from '../LearnClient';

// The server renders the loading skeleton (Clerk is not loaded there). On a
// slow load Clerk can finish before this boundary hydrates; hydration must
// still render the skeleton, not the sign-in card (React #418).
describe('LearnClient hydration', () => {
  it('does not mismatch when Clerk is already loaded at hydration', async () => {
    Object.assign(auth, { isSignedIn: false, isLoaded: false });
    const container = document.createElement('div');
    container.innerHTML = renderToString(<LearnClient />);
    expect(container.textContent).not.toContain('[learn.startJourney]');

    Object.assign(auth, { isSignedIn: false, isLoaded: true });
    const errors: unknown[] = [];
    await act(async () => {
      hydrateRoot(container, <LearnClient />, { onRecoverableError: (e) => errors.push(e) });
    });
    expect(errors).toEqual([]);
    expect(container.textContent).toContain('[learn.startJourney]');
  });
});
