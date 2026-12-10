import { Literata } from 'next/font/google';

// Display face for Chesster Native v2 titles (a heavy serif, weight 800). Kept
// local to Puzzle Rush so shared font modules (and their test mocks) are
// untouched. Literata over the mockup's Fraunces: Fraunces has no Cyrillic, so
// Russian titles fell back to the system serif.
export const rushDisplay = Literata({
  subsets: ['latin', 'cyrillic'],
  display: 'swap',
  weight: ['800'],
  variable: '--font-rush-display',
});
