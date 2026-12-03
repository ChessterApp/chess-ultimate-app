# Mobile keyboard overlap audit (2026-12-03)

Trigger: Alex's iPhone screenshot of `/welcome/[branchToken]` on chess-empire.chesster.io. When the search field is focused, the bottom nav sits right on top of the keyboard and covers it.

Both domains (chesster.io and chess-empire.chesster.io) run from this one Next.js app. The middleware only sets org headers; it doesn't rewrite any routes.

## Root causes (global)
1. **The bottom nav doesn't hide when the keyboard opens.** `ClientShell.tsx` renders `BottomNavigation` (`fixed bottom-0 z-50`) on every route except `HIDE_NAV_PATHS`. iOS scrolls the focused field to just above the keyboard, and the nav lands on top of it. Only `/coach` and `/play` (during a game) hide it, via `setChromeHidden`.
2. **Bottom sheets are anchored to the layout viewport.** iOS doesn't shrink the layout viewport when the keyboard opens, so `fixed bottom-0` sheets end up under the keyboard.
3. **Fields smaller than 16px.** iOS zooms in on focus and the field slides out of view. There's no global 16px rule.
4. **No global keyboard handling.** `interactiveWidget: 'resizes-content'` and `useOnScreenKeyboard` are used only on `/coach`.

## Affected screens
### HIGH
- `/welcome/[branchToken]`: `WelcomeFlow.tsx:386` (cause 1)
- `/learn/[course]/[lesson]`: AI tutor input at `page.tsx:753`, below an `h-[400px]` scroll box (causes 1, 3)
- `/game`, `/position`, `/puzzle` AI Chat: `ChatTab.tsx:1454`, 14px by default, inside an `80vh overflow-hidden` card (causes 1, 3)
- `/profile` family section (empire): `empire/AddFamilyMember.tsx:321,330,417`, 0.9rem (causes 1, 3)
- `/editor`: FEN input at `BoardEditor.tsx:375`, 13px (causes 1, 3)
- `/games/wheel`: `ConfigEditor.tsx:119,158,168`, `text-sm`, inside a 40vh inner scroll (causes 1, 3)
- `/database` on mobile: `MoveActionSheet.tsx:53`, bottom Drawer with autoFocus (cause 2)
- `/review/[id]`: `CoachDrawer.tsx:137` with the Composer, a fixed-bottom vh sheet (cause 2)
- `/coach` + `/review`: `FeedbackSheet.tsx:108`, portaled `items-end` sheet (cause 2)
- `/database`: `MyGamesMoveList.tsx:247` (11px) and `GameViewerPanel.tsx:228` (13px), both autoFocus (causes 1, 3)

### MED
- `/delete-account:114`
- `/tournaments/[id]/register:131,144`
- `/dashboard/analysis:199`
- `/game` load cards (LoadLichessGameUrl, LoadPGNGame, LoadStudy, User*Games, GameDownloader) and `GameReviewTab:356`
- `/database` filters (MasterGamesFilter, Explorer tabs, DatabasePillRow)
- `/opponent`: the PlayerSearch results dropdown ends up under the keyboard
- super-admin school/user detail textareas
- `/onboarding:509`: `min-h-screen overflow-hidden` with centred content
- Dialogs: AiChessboard FEN dialog, AddGameModal and EditGameModal (12px)
- Clerk "add-family" page (`AddFamilyMember.tsx:194`, 0.9rem)
- z-index ties with the nav (z-50): `ChatSidebar` drawer, `FoxReveal` (fox is banned, so FoxReveal should probably be deleted)

### LOW (zoom only, or nav already hidden)
- `/admin/*` forms (`text-sm`)
- `/for-schools/start/*` (`text-sm`)
- super-admin search boxes
- SaveGameReviewDialog, PgnView dialog, DeleteSchoolCard
- sign-in/sign-up (already OK)
- tug-of-war setup (OK)

## Fix plan
**P0 Remove the bottom nav from registration screens (Alex, 2026-12-03; ships first, 1 file + test)**
- `ClientShell.tsx`: add a separate `HIDE_BOTTOM_NAV_PATHS = ['/register', '/welcome', '/family/join']`. On these routes hide only `BottomNavigation` and drop `<main>`'s `pb-[calc(4rem+…)]` padding.
- Keep the top NavBar on these routes. It's the "Chess Empire" logo + RU/KZ language switcher in the screenshot, and parents need the language switch during registration. Don't add these paths to `HIDE_NAV_PATHS`, because that would remove the header too.
- Screens covered: `/register` (branch picker), `/welcome/[branchToken]` (incl. online branch), `/welcome/[branchToken]/registered`, `/family/join/[token]`.
- Already without nav: `/sign-in`, `/sign-up`, `/onboarding` (+ `/complete`), `/for-schools/start/*`.
- Not included: `/tournaments/[id]/register`. It's an in-app action for signed-in users, so the menu stays; P1 handles its keyboard issue.
- Test: extend `ClientShell.test.tsx` so the bottom nav is absent and the top NavBar is present on each path, and `/dashboard` still shows both.
- Hiding the nav alone does NOT guarantee the field is visible (Alex, 2026-12-03: "the actual field must be visible"). So P0 also includes:

**P0b Pin the `/welcome` search field above the keyboard (`WelcomeFlow.tsx` + small hook)**
- Don't rely on iOS auto-scroll. On `focus` of `#welcome-search`, listen to `visualViewport` `resize`/`scroll` until the keyboard has finished animating (~600 ms). Then scroll the window so the field's top sits 12px below the top of the visible area: `scrollTo(0, rect.top + scrollY - vv.offsetTop - 12)`. Results list then shows below it, keyboard below that.
- Keyboard spacer: while the field is focused and the keyboard is open, add `padding-bottom = innerHeight - vv.height` to the page wrapper. The page is only `min-h-screen`, so without the spacer there is nothing to scroll when the results list is empty, and the field stays low.
- Re-pin on every `query` change (results load, the list grows or shrinks), so the field never drifts back under the keyboard.
- Field stays `text-base` (16px), so iOS doesn't zoom. Already true; add a test so it isn't regressed.
- Tests (Vitest, mocked `visualViewport` with a 387px visible height on an 844px window): after focus + resize, the input's `getBoundingClientRect().top` is within `[vv.offsetTop, vv.offsetTop + vv.height - inputHeight]`; the spacer is removed on blur.
- Manual check after deploy: Alex's iPhone (Chrome iOS) + Safari + one Android phone, on the Halyk Arena link. Pass condition: the typed text is visible above the keyboard.
- Approval mockup: `/tmp/p0mock2/mock_field_visible.jpg`. The real Halyk Arena page is rendered at the 387px visible height measured from Alex's screenshot.
- P1 later generalises this pin logic app-wide (`ClientShell`). P0b is the per-screen version so registration can ship first.

**P1 Global keyboard handling (fixes most remaining HIGH/MED inline screens; about 3 files)**
- `ClientShell.tsx`: call `useOnScreenKeyboard()`. While `open` is true, unmount or hide `BottomNavigation` and drop `<main>`'s bottom padding.
- Same place: on `focusin`, once the keyboard has opened, if the field sits below `vv.offsetTop + vv.height`, call `scrollIntoView({ block: 'center' })`.
- `globals.css`: under `@media (max-width: 767px)`, set `input, textarea, select, .MuiInputBase-input { font-size: max(16px, 1em) }` so iOS stops zooming.
- Root `layout.tsx` viewport: add `interactiveWidget: 'resizes-content'` for Android Chrome. Check `/play` and the board pages for reflow before committing to it.

**P2 Bottom sheets**
- Make MoveActionSheet, CoachDrawer and FeedbackSheet follow the visual viewport: set `bottom: innerHeight - (vv.offsetTop + vv.height)`, or reuse the CoachShell pin pattern, and cap the height to `vv.height`.

**P3 Per-screen leftovers**
- ChatTab: default chat font to 16px on mobile and check the composer stays visible.
- Learn tutor input.
- PlayerSearch dropdown: cap `max-h` to the visible height.
- ChatSidebar: raise z-index above the nav.
- FoxReveal: delete.

**Verification**
- Vitest for the ClientShell nav hiding and the scroll-into-view logic (mock `visualViewport`).
- Playwright can't open a real iOS keyboard, so the HIGH list needs a manual pass on a real iPhone (Safari) and an Android phone (Chrome).
