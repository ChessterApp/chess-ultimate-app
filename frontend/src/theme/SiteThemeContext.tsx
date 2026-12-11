'use client';

import { createContext, useContext, type ReactNode } from 'react';
import type { SiteTheme } from './brand';

const SiteThemeContext = createContext<SiteTheme>('chesster');

/** Carries the server-resolved site theme to client components (Clerk, MUI, confetti). */
export function SiteThemeProvider({ theme, children }: { theme: SiteTheme; children: ReactNode }) {
  return <SiteThemeContext.Provider value={theme}>{children}</SiteThemeContext.Provider>;
}

export function useSiteTheme(): SiteTheme {
  return useContext(SiteThemeContext);
}
