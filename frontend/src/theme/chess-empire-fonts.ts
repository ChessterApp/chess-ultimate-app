/**
 * Chess Empire fonts, self-hosted in public/fonts/chess-empire (sources and licences in its
 * README). Emitted by the root layout only on the chess-empire host, so chesster.io downloads
 * nothing extra. Body: Fira Sans (Clear Sans has no Kazakh letters). Headings: Unbounded, with
 * Montserrat filling in the Kazakh letters Unbounded lacks.
 */
const DIR = '/fonts/chess-empire';

const LATIN =
  'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+20B8, U+2116, U+2122, U+2190-2193, U+2212, U+2215, U+FEFF, U+FFFD';
const CYRILLIC = 'U+0400-052F';
/** Ғғ Ққ Ңң Үү Ұұ Һһ Әә Өө — the Kazakh letters missing from Unbounded. */
export const KAZAKH_SUPPLEMENT =
  'U+0492-0493, U+049A-049B, U+04A2-04A3, U+04AE-04B1, U+04BA-04BB, U+04D8-04D9, U+04E8-04E9';

export const CE_BODY_FAMILY = 'Chess Empire Sans';
export const CE_HEADING_FAMILY = 'Chess Empire Heading';

const face = (family: string, file: string, weight: string, range: string) =>
  `@font-face{font-family:'${family}';src:url(${DIR}/${file}) format('woff2');font-weight:${weight};font-style:normal;font-display:swap;unicode-range:${range}}`;

const BODY_WEIGHTS = [
  ['regular', '400'],
  ['medium', '500'],
  ['semibold', '600'],
  ['bold', '700'],
] as const;

export const CE_FONT_FACES = [
  ...BODY_WEIGHTS.flatMap(([name, weight]) => [
    face(CE_BODY_FAMILY, `fira-sans-${name}-latin.woff2`, weight, LATIN),
    face(CE_BODY_FAMILY, `fira-sans-${name}-cyrillic.woff2`, weight, CYRILLIC),
  ]),
  face(CE_HEADING_FAMILY, 'unbounded-latin.woff2', '200 900', LATIN),
  face(CE_HEADING_FAMILY, 'unbounded-cyrillic.woff2', '200 900', CYRILLIC),
  // Declared last so it wins for its unicode-range over the Unbounded cyrillic file. Its weight
  // descriptor must equal Unbounded's: Chrome only merges faces with identical descriptors into one
  // family, and with `100 900` it picked this face alone, so headings fell back to the body font.
  face(CE_HEADING_FAMILY, 'montserrat-kazakh.woff2', '200 900', KAZAKH_SUPPLEMENT),
].join('\n');

/** Every font file the theme ships, for the coverage test. */
export const CE_FONT_FILES = {
  body: BODY_WEIGHTS.flatMap(([name]) => [`fira-sans-${name}-latin.woff2`, `fira-sans-${name}-cyrillic.woff2`]),
  heading: ['unbounded-latin.woff2', 'unbounded-cyrillic.woff2', 'montserrat-kazakh.woff2'],
};

/** Preloaded so the first paint already has the regular body face. */
export const CE_FONT_PRELOADS = [`${DIR}/fira-sans-regular-latin.woff2`, `${DIR}/fira-sans-regular-cyrillic.woff2`];
