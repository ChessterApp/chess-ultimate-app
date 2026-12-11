// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import React from 'react';
import LearnClient from '../LearnClient';

vi.mock('@clerk/nextjs', () => ({
  useAuth: () => ({ isSignedIn: true, isLoaded: true }),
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

afterEach(cleanup);

describe('Learn page', () => {
  it('links to the Database, which has no tab of its own', () => {
    const { container } = render(<LearnClient />);
    const link = container.querySelector('a[href="/database"]');
    expect(link).toBeTruthy();
    expect(link!.textContent).toContain('[learn.databaseEntry.title]');
  });
});
