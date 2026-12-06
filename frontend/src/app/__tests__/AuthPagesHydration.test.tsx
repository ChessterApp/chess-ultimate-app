/** @vitest-environment jsdom */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, type ComponentType } from 'react';
import { renderToString } from 'react-dom/server';
import { hydrateRoot } from 'react-dom/client';

// Clerk's <SignIn>/<SignUp> read the mutable `clerk.loaded` during render:
// null until clerk-js has loaded, then a mount <div>. The server always
// renders null; on a slow hydration clerk-js can finish first (React #418).
const clerk = vi.hoisted(() => ({ loaded: false }));
vi.mock('@clerk/nextjs', () => ({
  SignIn: () => (clerk.loaded ? <div data-testid="clerk-signin" /> : null),
  SignUp: () => (clerk.loaded ? <div data-testid="clerk-signup" /> : null),
}));

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
  useLocale: () => 'ru',
}));
vi.mock('@/components/LocaleProvider', () => ({
  useLocaleSwitch: () => ({ switchLocale: vi.fn(), prefetchLocale: vi.fn(), isSwitching: false }),
}));
vi.mock('next/image', () => ({
  // eslint-disable-next-line @next/next/no-img-element
  default: ({ alt, src }: { alt: string; src: string }) => <img alt={alt} src={src} />,
}));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => '/sign-up',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

import SignInPage from '@/app/sign-in/[[...sign-in]]/page';
import SignUpPage from '@/app/sign-up/[[...sign-up]]/page';

/** Server-render before clerk-js loads, then hydrate after it has loaded. */
async function hydrateWithClerkLoaded(Page: ComponentType) {
  clerk.loaded = false;
  const container = document.createElement('div');
  container.innerHTML = renderToString(<Page />);

  clerk.loaded = true;
  const errors: unknown[] = [];
  await act(async () => {
    hydrateRoot(container, <Page />, { onRecoverableError: (e) => errors.push(e) });
  });
  return { container, errors };
}

describe('auth pages hydration', () => {
  beforeEach(() => {
    clerk.loaded = false;
  });

  it('/sign-in does not mismatch when clerk-js loads before hydration', async () => {
    const { container, errors } = await hydrateWithClerkLoaded(SignInPage);
    expect(errors).toEqual([]);
    expect(container.querySelector('[data-testid="clerk-signin"]')).not.toBeNull();
  });

  it('/sign-up does not mismatch when clerk-js loads before hydration', async () => {
    const { container, errors } = await hydrateWithClerkLoaded(SignUpPage);
    expect(errors).toEqual([]);
    expect(container.querySelector('[data-testid="clerk-signup"]')).not.toBeNull();
  });
});
