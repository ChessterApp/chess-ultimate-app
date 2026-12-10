import type { ReactNode } from 'react';
import { Inter, Manrope } from 'next/font/google';

// Light theme uses Inter throughout; dark theme uses Manrope for headings
// (Space Grotesk in the prototype has no Cyrillic).
const inter = Inter({
  subsets: ['latin', 'cyrillic'],
  weight: ['400', '600', '700', '800'],
  variable: '--font-review-inter',
  display: 'swap',
});

const headingFont = Manrope({
  subsets: ['latin', 'cyrillic'],
  weight: ['500', '700'],
  variable: '--font-review-heading',
  display: 'swap',
});

export default function ReviewLayout({ children }: { children: ReactNode }) {
  return <div className={`${inter.variable} ${headingFont.variable}`}>{children}</div>;
}
