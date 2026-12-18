# CE pattern cards deck (/cards) — report (E5, 2026-12-18)

Committed locally on `main`, not pushed and not deployed. No DB writes: all 190 rows in `public.pattern_cards` are still `draft`.

## What was built
| Piece | File |
|---|---|
| Route (server component; reads `?level=`, `?lang=` and the next-intl locale) | `frontend/src/app/cards/page.tsx`, `loading.tsx` |
| Data loader: `pattern_cards` with `status='published'`, cached through `cachedShared` (tag `pattern-cards`, TTL 1 h) | `frontend/src/lib/pattern-cards.ts` |
| Row → card shape, ordering (level ivory→gold→royal→noir, then group_code, then seq), drops drafts / incomplete rows | `frontend/src/components/pattern-cards/types.ts` (`toDeck`) |
| Deck: level chips with counts, EN/RU/KK `SegmentedControl`, grid (1 col <640px, 2 cols sm, 3 cols lg) | `PatternCardDeck.tsx` |
| Card: front and back, 3D flip, per-level colourways | `PatternCard.tsx`, `pattern-cards.module.css` |
| Static SVG board (squares, coords, Cburnett pieces, arrows, framed marks) | `CardBoard.tsx` |
| Hero glyphs (python-chess outlines, same as `render_cards.py`) + CE crown mark (from `ce-cards-designs/mark-gold.svg`), drawn in `currentColor` | `glyphs.ts` (generated once) |
| i18n `patternCards.*` | `frontend/messages/{en,ru,kz}.json` |
| Nav: back target and compact title | `src/lib/screen-routes.ts` (`/cards` → `/profile`) |
| Nav entry: a tile on the linked-student profile, next to Legion/Cup (that is the only place /legion and /cup are linked from) | `src/app/profile/page.tsx` |

### Design port (source: `render_cards.py`)
- **Front:** crest top-left, code top-right ("A1" large, "·3" small), big outlined hero piece, rule line, title in the light display font, category in letterspaced caps.
- **Back:** title + code header, then the board, or the quote block (crest plus quote, with «» for RU/KK) for the 6 board-less cards. Then idea, body, and finally the tips (2 columns) or the opening move list.
- **Colourways:** BG/BACK/INK/TXT/BODY/BOARD values are copied from the template. Ivory has the inner gold frame. Gold text never sits on white: Ivory and Gold use burgundy ink.
- **Fonts:** CE theme families `Chess Empire Heading` (Unbounded) and `Chess Empire Sans` (Fira). Fira is used instead of the template's Clear Sans because Clear Sans has no Kazakh letters; it is the same body face the CE theme already uses.
- **Sizing:** sizes are the 630px print card scaled with container units, with minimum sizes for phones. The back grows taller than the print ratio when needed, so text is never shrunk below 14px.
- **Flip:** the card is `role="button"`, `tabIndex=0`, with `aria-pressed` and an aria-label ("title, A1·3. Front side / Back side…"). Click, Enter or Space flips it with a 600 ms rotateY. Under `prefers-reduced-motion` it is a 150 ms opacity crossfade instead.
- **URL state:** level and language are mirrored to the URL with `history.replaceState`, so switching language or level makes no server round trip (verified in Playwright: zero navigation/RSC requests during the language switch).
- **Hallmark:** this is an existing app with locked tokens, so it was run as a component-scope pass. Inferred: audience = CE students, use = browse and flip, tone = austere. The chrome reuses the app header, `SegmentedControl` and brand-scale chips; there are no italic headings, focus rings show instantly, and nothing scrolls horizontally at 390px. No `.hallmark/log.json` or `tokens.css` files were added, to keep the repo footprint minimal.

## Gating (same as /coins, /cup, /legion, /shop)
- **Middleware:** those pages have no host-specific rule; they are simply not in `isPublicRoute`. `/cards` is also not added there, so:
  - **Apex (chesster.io):** `auth.protect()` runs. Verified on the local build: signed-out `curl /cards` and `/coins` both return 404 (Clerk's signed-out protect response for non-browser requests).
  - **chess-empire / staging-ce:** tenant pass-through. The page is reachable and the data is public (published-only), so it renders.
- **Pages:** coins/cup/legion/shop are client pages that show a "not linked" state because their APIs need a linked student. The deck has no per-student data, so it needs no link check.
- **Tests:** `src/__tests__/middleware.test.ts`, new describe block "middleware CE-only pages". Apex `/coins /cup /legion /shop /cards` → 307 to sign-in; on `chess-empire.chesster.io` and `staging-ce.chesster.io`, `/coins` and `/cards` → 200 with `x-org-slug: chess-empire`.

## Tests
New tests (all pass):
- `src/components/pattern-cards/__tests__/PatternCard.test.tsx`:
  - title, code and level for en/ru/kk
  - flip on click
  - flip on Enter/Space, card is focusable
  - board with arrow and mark
  - board-less card: quote shown, no board
- `.../PatternCardDeck.test.tsx`:
  - counts per level
  - filter + `?level=` in the URL
  - initial level from the URL
  - language switch swaps text + `?lang=`
  - empty state
- `.../types.test.ts`:
  - ordering level/group/seq (numeric seq: B2·2 before B2·10)
  - drops draft/review/null-level/incomplete rows
  - locale → lang (`kz`→`kk`)
  - param parsing
- `src/lib/__tests__/pattern-cards.test.ts`:
  - loader queries `pattern_cards` with `eq('status','published')` and orders the result
  - a failed read throws (never cached)
- Extended:
  - `middleware.test.ts` (above)
  - `screen-routes.test.ts` (`/cards` → `/profile`, title key in all 3 locales)
  - `section-loading.test.ts` (`cards/loading.tsx` exists)

## Verification
| Check | Result |
|---|---|
| `npx vitest run`, baseline (before changes) | 670 files / 5978 tests, **1 failed** |
| `npx vitest run`, after | 674 files / 5997 tests, **1 failed**, the same one: `src/__tests__/no-raw-purple.test.ts` flags `src/components/xmas/Snowfall.tsx:54,142 rgba(30,20,50` (pre-existing, not touched) |
| `npx tsc --noEmit` | exit 0 |
| `npx eslint src/app/cards src/components/pattern-cards src/lib/pattern-cards.ts` (+ touched files) | clean |
| `NODE_OPTIONS=--max-old-space-size=2048 npm run build` | exit 0, `ƒ /cards` in the route table. Built in a `/var/tmp` git worktree (an in-place build wipes the PM2 standalone); worktree removed afterwards. PM2 :3000 untouched (200). |

## Visual proof — /tmp/ce-cards-deck/
**How the shots were made:**
- Production build, `standalone/server.js` on `PORT=3100`, CE tenant via `?org=chess-empire` (the e2e smoke CE path, with the Clerk origin shim from `e2e/smoke/helpers.ts`).
- **FIXTURE:** every DB row is still `draft`, so the server ran with a `--require` preload (`/tmp/ce-cards-deck/fetch-mock.cjs`) that answers the `pattern_cards` REST read with the 190 real rows exported read-only from the DB, status set to `published` in the fixture file only. App code is unchanged. The spec is saved as `/tmp/ce-cards-deck/cards-shots.ce.spec.ts`.

**Shots** (every `390-*` file also exists as `1440-*`):
- `390-01-front-grid-en.png`: front grid, EN
- `390-02-board-card-back-en.png`: board card flipped (A1·1)
- `390-03-level-{ivory,gold,royal,noir}.png`: each level filter. Chip counts asserted: All 190, Ivory 32, Gold 47, Royal 67, Noir 44.
- `390-04-boardless-card-back-en.png`: board-less card flipped (D4·1, quote block)
- `390-05-front-grid-{ru,kk}.png`, `390-06-board-card-back-{ru,kk}.png`: RU and KK
- `390-07-boardless-back-kk-locale-reduced-motion.png` (390 only): `NEXT_LOCALE=kz` cookie → KK selected by default; reduced-motion crossfade

**The Playwright run is reported "failed", for one reason only:** the smoke fixture's console-error check saw `404 /fonts/chess-empire/montserrat-kazakh.woff2`. Every functional assertion passed, including card counts, URL params, flip state, and no navigation on language switch.
- This 404 is **pre-existing at HEAD**: `src/theme/chess-empire-fonts.ts` references `montserrat-kazakh.woff2`, but the file was never committed. Production `https://chess-empire.chesster.io/fonts/chess-empire/montserrat-kazakh.woff2` → 404 today.
- The uncommitted font WIP in the tree (someone else's, left untouched) is what removes that reference. Because my build was from HEAD, the KK shots render Kazakh-only letters in the heading font through the HEAD font stack.

## Open points for the main session / Alex
1. **Level crowns.** The brief asks for "level crowns on the front", but the approved template `render_cards.py` has none (colour = level); crowns only appear in the earlier draft `ce-cards-designs/build4.py`. I added a small row of 4 king outlines bottom-right (filled = level 1–4, label "Ivory/Gold/…"). It is one `<div className={styles.crowns}>` in `PatternCard.tsx`, easy to delete if Alex wants the print look exactly.
2. **Level names** stay in English (Ivory/Gold/Royal/Noir) in all locales, matching the print deck footers. The RU/KK titles follow the print: «Карточки паттернов» / «Паттерн карталары».
3. **To go live:** publish the cards (`status='published'`). The page shows an empty state until then. Cache: the deck is cached 1 h (tag `pattern-cards`); after publishing, either wait out the TTL or call `invalidateSharedCache('pattern-cards')` / redeploy.
4. The missing `montserrat-kazakh.woff2` (pre-existing, above) is resolved by the pending font WIP.
