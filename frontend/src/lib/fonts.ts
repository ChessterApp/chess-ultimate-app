import { Nunito, Rubik } from 'next/font/google'

// Display + body fonts for the playful "Hero Trading Cards" bot tiles.
// Both are variable fonts, so weight is controlled via CSS font-weight.
// Every UI font must carry the 'cyrillic' subset: the app is mostly read in
// Russian/Kazakh, and a Latin-only font drops those headings to a serif fallback.
export const displayFont = Rubik({
  subsets: ['latin', 'cyrillic'],
  display: 'swap',
  variable: '--font-rubik',
})

export const nunito = Nunito({
  subsets: ['latin', 'cyrillic'],
  display: 'swap',
  variable: '--font-nunito',
})
