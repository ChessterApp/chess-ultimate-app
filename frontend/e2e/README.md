# Smoke suite (logged-out pages)

Fast Playwright pass over the public pages of a deployment. Read-only: no sign-ups,
no form submits — the only interaction is a move on the `/editor` board.

```bash
cd frontend
npm run smoke                                   # localhost:3000 (PM2 build)
SMOKE_BASE_URL=https://staging.chesster.io \
SMOKE_CE_BASE_URL=https://staging-ce.chesster.io \
SMOKE_WORKERS=4 npm run smoke                   # any remote deployment
```

Uses the Chromium already in `~/.cache/ms-playwright` (`@playwright/test` is pinned to
1.60.0 → chromium-1223); never run `playwright install`.

| Env var | Default | |
|---|---|---|
| `SMOKE_BASE_URL` | `http://localhost:3000` | apex host (`apex` project) |
| `SMOKE_CE_BASE_URL` | `http://localhost:3000/?org=chess-empire` | Chess Empire host (`ce` project); base-URL query params are kept on every page |
| `SMOKE_OUT` | `/tmp/smoke-local` | traces + screenshots of failures, `report.json` |
| `SMOKE_WORKERS` | `2` | parallel browsers; 4 saturates the VPS when the server is local |

## What each check catches

- **HTTP status < 400** — route missing, server error, broken redirect.
- **No page errors** — uncaught exceptions and `console.error` (hydration errors such as
  React #418 included) fail the test. Allowlist in `smoke/helpers.ts`, empty for now.
- **`main` landmark / heading visible** — page stuck on a loading state or blank.
- **`expectStyled`** — CSS silently not applied (the Turbopack bug): body font must not be
  the UA serif default and a probe `.hidden` element must compute to `display: none`.
- **Per page**: landing CTA, Clerk sign-in field, signed-out prompts on `/puzzle` and
  `/learn`, tug-of-war shell, editor board with a dragged e2-e4 updating the FEN, and the
  Chess Empire–branded sign-in on the CE host.

Off chesster.io (localhost) the production Clerk instance rejects the page's Origin, so
`helpers.ts` proxies Clerk's Frontend API with a chesster.io Origin for those runs only.
