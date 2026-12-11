# Chess Empire fonts (chess-empire host only)

Loaded only when `<html data-theme="chess-empire">` (see `src/theme/chess-empire-fonts.ts`).
Subset with fontTools `pyftsubset` to a latin and a cyrillic file per face (`unicode-range`
lets the browser fetch only what a page uses). `src/__tests__/chess-empire-fonts.test.ts`
checks the Kazakh letters.

| Files | Face | Source | Licence |
|---|---|---|---|
| `fira-sans-{regular,medium,semibold,bold}-{latin,cyrillic}.woff2` | Fira Sans 400/500/600/700 (body) | github.com/google/fonts `ofl/firasans` @ 97b86ff | OFL-1.1, `OFL-FiraSans.txt` |
| `unbounded-{latin,cyrillic}.woff2` | Unbounded variable 200–900 (headings) | github.com/google/fonts `ofl/unbounded/Unbounded[wght].ttf` @ 97b86ff | OFL-1.1, `OFL-Unbounded.txt` |
| `montserrat-kazakh.woff2` | Montserrat variable, only Ғғ Ққ Ңң Үү Ұұ Һһ Әә Өө | github.com/google/fonts `ofl/montserrat/Montserrat[wght].ttf` @ 97b86ff | OFL-1.1, `OFL-Montserrat.txt` |

Why not Clear Sans (the brand book's body font): the official files
(github.com/intel/clear-sans @ 1993725, Apache-2.0) lack 16 of the 18 Kazakh letters
(only І і are present). Unbounded lacks the same 16, so headings fall back to Montserrat
for exactly those letters.
