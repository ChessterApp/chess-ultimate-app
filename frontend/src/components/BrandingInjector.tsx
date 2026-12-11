'use client';

import { useEffect } from 'react';
import { useBranding } from '@/contexts/OrganizationContext';
import { useSiteTheme } from '@/theme/SiteThemeContext';

/**
 * Injects CSS custom properties from organization branding config onto :root.
 * Falls back to Chesster defaults when no org context is present.
 * On the Chess Empire theme globals.css defines these from code, so the DB row must not repaint them.
 */
export default function BrandingInjector() {
  const branding = useBranding();
  const codeThemed = useSiteTheme() === 'chess-empire';

  useEffect(() => {
    if (codeThemed) return;
    const root = document.documentElement;
    root.style.setProperty('--brand-primary', branding.primaryColor);
    root.style.setProperty('--brand-secondary', branding.secondaryColor);
    root.style.setProperty('--brand-accent', branding.accentColor);

    return () => {
      root.style.removeProperty('--brand-primary');
      root.style.removeProperty('--brand-secondary');
      root.style.removeProperty('--brand-accent');
    };
  }, [codeThemed, branding.primaryColor, branding.secondaryColor, branding.accentColor]);

  return null;
}
