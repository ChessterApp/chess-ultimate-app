/**
 * sRGB mirror of the brand variables in src/app/globals.css, for places that can't read CSS
 * variables: the web manifest, <meta theme-color>, Clerk `colorPrimary`, MUI palette maths,
 * canvas confetti, HTML email and hex+alpha string building. Everywhere else, use the CSS
 * variables (`var(--brand-hex-600)`) or Tailwind `*-brand-*` utilities.
 * Kept in sync with globals.css by src/__tests__/no-raw-purple.test.ts.
 */

/** `--brand-hex-{step}` (Tailwind v3 purple). */
export const BRAND_HEX = {
  50: '#faf5ff',
  100: '#f3e8ff',
  200: '#e9d5ff',
  300: '#d8b4fe',
  400: '#c084fc',
  500: '#a855f7',
  600: '#9333ea',
  700: '#7e22ce',
  800: '#6b21a8',
  900: '#581c87',
  950: '#3b0764',
} as const;

/** `--brand-alt-{step}` (Tailwind v3 violet). */
export const BRAND_ALT = {
  50: '#f5f3ff',
  100: '#ede9fe',
  200: '#ddd6fe',
  300: '#c4b5fd',
  400: '#a78bfa',
  500: '#8b5cf6',
  600: '#7c3aed',
  700: '#6d28d9',
  800: '#5b21b6',
  900: '#4c1d95',
  950: '#2e1065',
} as const;

/** `--brand-md-{step}` (Material purple). */
export const BRAND_MD = {
  200: '#ce93d8',
  400: '#ab47bc',
  500: '#9c27b0',
  800: '#6a1b9a',
  900: '#4a148c',
} as const;

/** `--brand-meta`: the default <meta theme-color>. */
export const BRAND_META = '#8209a3';
