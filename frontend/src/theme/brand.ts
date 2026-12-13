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

/** The colour theme a request renders in. Chosen per host (see src/theme/site-theme.ts). */
export type SiteTheme = 'chesster' | 'chess-empire';

/**
 * Chess Empire burgundy (brand book): 600 = #5F192B, 700 = #42111D (pressed / hover-dark).
 * Overrides every `--brand-*` set under `html[data-theme="chess-empire"]` in globals.css.
 */
export const CE_BRAND = {
  50: '#faf3f5',
  100: '#f3e4e8',
  200: '#e5c6ce',
  300: '#cc94a2',
  400: '#a65a6d',
  500: '#7d2c41',
  600: '#5f192b',
  700: '#42111d',
  800: '#360e18',
  900: '#2a0b13',
  950: '#1b060c',
} as const;

/**
 * Chess Empire gold: highlights only (XP, streaks, achievements, dividers on burgundy, the
 * dark-mode accent). Never as text on light backgrounds (2.3:1) — use CE_GOLD_TEXT there.
 */
export const CE_GOLD = '#c2a580';
export const CE_GOLD_TEXT = '#8a6e3e';

/** Chess Empire neutrals: secondary surfaces/borders and body text on light. */
export const CE_SURFACE = '#ebebeb';
export const CE_TEXT = '#101211';

/**
 * Chess Empire has no green: this gold scale replaces every Tailwind green / emerald / teal / lime
 * step on the host (`--ce-gold-*` in globals.css). 400 = CE_GOLD, 500 = CE_GOLD_TEXT.
 */
export const CE_GOLD_SCALE = {
  50: '#faf6ef',
  100: '#f4ecdc',
  200: '#e8d9bd',
  300: '#d7c09c',
  400: CE_GOLD,
  500: CE_GOLD_TEXT,
  600: '#7a6036',
  700: '#665030',
  800: '#4f3e25',
  900: '#3b2e1b',
  950: '#261d11',
} as const;

/** Dark mode: 500–700 take the luminance of the greens they replace (used as text and as fills). */
export const CE_GOLD_SCALE_DARK = { 500: CE_GOLD, 600: '#a88a5e', 700: CE_GOLD_TEXT } as const;

/** Success text that may sit on a gold tint, where CE_GOLD_TEXT is only ~4.1:1. */
export const CE_SUCCESS_INK = CE_GOLD_SCALE[700];

/** Border that keeps burgundy surfaces visible on the near-black dark-mode page. */
export const CE_DARK_SURFACE_BORDER = CE_GOLD_TEXT;

/** `--ce-neutral-{step}`: Tailwind gray / slate on the host (Tailwind's zero-chroma neutral scale). */
export const CE_NEUTRAL = {
  50: '#fafafa',
  100: '#f5f5f5',
  200: '#e5e5e5',
  300: '#d4d4d4',
  400: '#a1a1a1',
  500: '#737373',
  600: '#525252',
  700: '#404040',
  800: '#262626',
  900: '#171717',
  950: '#0a0a0a',
} as const;

/** Empire hero card gradient end (`--ce-hero-to`; it starts at CE_BRAND[600]). */
export const CE_HERO_TO = '#3e0f1c';

/**
 * S2 "Parchment & gold line" surfaces (Alex, 2026-12-13): `--ce-parchment`, `--ce-blush` and
 * `--ce-s2-muted` (body text on them) in globals.css, light and dark.
 */
export const CE_S2 = {
  parchment: '#f8f2e9',
  blush: '#f8ecee',
  muted: '#525252',
  darkParchment: '#1e0e13',
  darkBlush: '#2a1419',
  darkMuted: '#d6cbcd',
} as const;

/** Colours for surfaces that can't read CSS variables, by site theme. */
export function brandFor(theme: SiteTheme) {
  if (theme === 'chess-empire') {
    return {
      primary: CE_BRAND[600],
      meta: CE_BRAND[600],
      background: '#ffffff',
      confetti: [CE_BRAND[600], CE_BRAND[700], CE_GOLD, CE_BRAND[200], '#ffffff'],
    };
  }
  return {
    primary: BRAND_HEX[600],
    meta: BRAND_META,
    background: '#ffffff',
    confetti: [BRAND_HEX[600], BRAND_HEX[700], BRAND_HEX[400], BRAND_HEX[200], '#ffffff'],
  };
}
