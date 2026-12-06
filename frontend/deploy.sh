#!/usr/bin/env bash
# Chesster Frontend Deploy Script
# Usage: bash deploy.sh [--dry-run | --skip-gate]
#
# Production is Vercel (chesster.io, chess-empire.chesster.io), built from GitHub main. A build
# only reaches production after the smoke suite passes against that exact build on staging:
#   [0]  git push                     [0b] restart the Flask backend (VPS, not gated)
#   [1]  wait for Vercel READY on HEAD (one no-cache redeploy on the Turbopack font error)
#   [2]  point staging.chesster.io + staging-ce.chesster.io at that deployment, wait for HEAD
#   [3]  npm run smoke against staging (retries=1)          — fail: production NOT changed
#   [4]  promote the deployment, wait until both prod domains serve HEAD
#   [5-9] VPS mirror: build, assets, .env.local, PM2 restart, HTTP 200, Maia cache headers
# The gate only holds while the Vercel project's auto-assign of production domains is OFF
# (scripts/vercel-auto-assign.sh status); while it is ON every main build goes live at READY.
#
#   --dry-run    no push, no backend restart; runs [1]-[3] (HEAD, or origin's tip if HEAD is
#                unpushed), then stops before promote and the VPS mirror.
#   --skip-gate  EMERGENCIES ONLY: skips [2]-[3] and promotes without smoke.
set -euo pipefail

FRONTEND_DIR="/root/chess-app/frontend"
STANDALONE_DIR="$FRONTEND_DIR/.next/standalone"
# Next.js standalone now emits a flat layout — server.js sits directly in STANDALONE_DIR.
# (Older builds nested under chess-app/frontend/; that path is gone.)
SERVER_DIR="$STANDALONE_DIR"
GATE="node $FRONTEND_DIR/scripts/vercel-gate.mjs"
PROD_ORIGINS="https://chesster.io https://chess-empire.chesster.io"
STAGING_APEX="staging.chesster.io"
STAGING_CE="staging-ce.chesster.io"
# One fixed dir so failed runs' traces don't pile up on the (~91% full) disk.
SMOKE_OUT="/var/tmp/smoke-gate"

export HOME=/root

DRY_RUN=0
SKIP_GATE=0
for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=1 ;;
    --skip-gate) SKIP_GATE=1 ;;
    *) echo "usage: bash deploy.sh [--dry-run | --skip-gate]"; exit 2 ;;
  esac
done
if [ "$DRY_RUN" = 1 ] && [ "$SKIP_GATE" = 1 ]; then
  echo "ERROR: --dry-run and --skip-gate together make no sense."
  exit 2
fi

echo "=== Chesster Frontend Deploy$([ "$DRY_RUN" = 1 ] && echo ' (DRY RUN)') ==="

# 0. Push first — chesster.io / chess-empire.chesster.io are served by VERCEL,
# which deploys from GitHub. An unpushed commit means production never changes
# no matter what this script does on the VPS.
AHEAD=$(cd "$FRONTEND_DIR" && git rev-list --count @{upstream}..HEAD 2>/dev/null || echo 0)
if [ "$DRY_RUN" = 1 ]; then
  echo "[0/9] DRY RUN — not pushing ($AHEAD local commit(s) ahead of origin)."
elif [ "$AHEAD" -gt 0 ]; then
  echo "[0/9] Local branch is $AHEAD commit(s) ahead of origin — pushing (Vercel deploys from GitHub)..."
  if ! (cd "$FRONTEND_DIR" && git push origin HEAD); then
    echo "ERROR: git push failed. Vercel-served domains would silently keep the old"
    echo "       build. Fix the push (auth/conflict) and re-run deploy.sh."
    exit 1
  fi
else
  echo "[0/9] Branch in sync with origin — nothing to push."
fi

# 0b. Restart the Flask backend so any committed backend changes go live.
# The backend runs on the VPS (systemd chess-backend.service, gunicorn :5001,
# proxied by api.chesster.io) — it is NOT on Vercel. A commit that only touches
# backend/ would otherwise ship dark: the source has the change but the running
# gunicorn process never restarts. This exact miss left /api/courses/progress
# 404ing in production for hours. Always restart + health-check here.
if [ "$DRY_RUN" = 1 ]; then
  echo "[0b/9] DRY RUN — not restarting the backend."
else
  echo "[0b/9] Restarting Flask backend (chess-backend.service)..."
  # NOTE: check the unit file on disk — do NOT pipe `systemctl list-unit-files`
  # into `grep -q`. Under `set -o pipefail`, grep -q exits on first match and
  # SIGPIPEs systemctl (exit 141), so the pipeline returns non-zero even when the
  # service exists — silently skipping the restart (the exact bug that let this
  # guard no-op on 2026-09-01).
  if [ -f /etc/systemd/system/chess-backend.service ] || [ -f /lib/systemd/system/chess-backend.service ]; then
    systemctl restart chess-backend.service
    sleep 3
    if ! systemctl is-active --quiet chess-backend.service; then
      echo "ERROR: chess-backend.service is not active after restart — backend is DOWN."
      exit 1
    fi
    # A live authed route must answer (401 = alive+auth-gated), not 000 (process down).
    BE_CODE=$(curl -s -o /dev/null -w "%{http_code}" http://localhost:5001/api/courses/progress)
    if [ "$BE_CODE" = "000" ]; then
      echo "ERROR: backend not responding on :5001 after restart."
      exit 1
    fi
    echo "Backend restarted and responding (HTTP $BE_CODE on /api/courses/progress)."
  else
    echo "WARNING: chess-backend.service not found — skipping backend restart."
  fi
fi

# 1. Wait for Vercel READY on the commit being shipped. Token lives OUTSIDE the repo (this file
# is committed). The helper prints "<deploymentId> <url>" of the newest production build of SHA
# and retries the Turbopack font/cache ERROR once without build cache; any other ERROR fails.
VERCEL_ENV_FILE="/root/.secrets/vercel.env"
if [ ! -f "$VERCEL_ENV_FILE" ]; then
  echo "ERROR: $VERCEL_ENV_FILE missing — cannot reach Vercel. Production NOT changed."
  exit 1
fi
# shellcheck disable=SC1090
source "$VERCEL_ENV_FILE"
export VERCEL_TOKEN
SHA=$(cd "$FRONTEND_DIR" && git rev-parse HEAD)
if [ "$DRY_RUN" = 1 ] && [ "$AHEAD" -gt 0 ]; then
  SHA=$(cd "$FRONTEND_DIR" && git rev-parse @{upstream})
  echo "NOTE: HEAD is not pushed, so Vercel has no build of it — dry-run gates origin's tip ${SHA:0:7}."
fi
PROD_SHA_BEFORE=$($GATE served-sha https://chesster.io)
AUTO_ASSIGN=$($GATE auto-assign status)
if [ "$AUTO_ASSIGN" = "on" ]; then
  echo "WARNING: Vercel auto-assigns production domains on every main build — this gate is ADVISORY"
  echo "         (production moves at READY, before smoke). Turn it off: bash scripts/vercel-auto-assign.sh off"
fi

echo "[1/9] Waiting for Vercel READY on ${SHA:0:7}..."
if ! READY=$($GATE wait-ready "$SHA"); then
  echo "ERROR: no READY Vercel build for $SHA. Production NOT changed by this script (serving ${PROD_SHA_BEFORE:0:7})."
  exit 1
fi
read -r DEPLOYMENT_ID DEPLOYMENT_URL <<< "$READY"
echo "Vercel READY: $DEPLOYMENT_ID ($DEPLOYMENT_URL)"

# Says what production serves NOW — with auto-assign ON a failing build may already be live.
production_state() {
  local now
  now=$($GATE served-sha https://chesster.io)
  if [ "$now" = "$SHA" ] && [ "$PROD_SHA_BEFORE" != "$SHA" ]; then
    echo "!!! auto-assign is ON: chesster.io ALREADY serves the failing build ${SHA:0:7}. Roll back in Vercel."
  else
    echo "Production NOT changed, still on ${now:0:7}."
  fi
}

if [ "$SKIP_GATE" = 1 ]; then
  echo ""
  echo "!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!"
  echo "!!! --skip-gate: promoting ${SHA:0:7} to production WITHOUT the smoke suite !!!"
  echo "!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!"
  echo ""
else
  # 2. Staging: same project, explicit aliases (not production domains), so promotes never move them.
  echo "[2/9] Pointing $STAGING_APEX + $STAGING_CE at $DEPLOYMENT_ID..."
  if ! $GATE alias "$DEPLOYMENT_ID" "$STAGING_APEX" "$STAGING_CE" \
     || ! $GATE wait-version "$SHA" "https://$STAGING_APEX" "https://$STAGING_CE"; then
    echo "ERROR: staging does not serve ${SHA:0:7}. $(production_state)"
    exit 1
  fi

  # 3. Smoke against that exact build.
  echo "[3/9] Smoke suite against https://$STAGING_APEX (report: $SMOKE_OUT/report.json)..."
  if ! (cd "$FRONTEND_DIR" && SMOKE_BASE_URL="https://$STAGING_APEX" SMOKE_CE_BASE_URL="https://$STAGING_CE" \
        SMOKE_OUT="$SMOKE_OUT" SMOKE_WORKERS=4 npm run smoke -- --retries=1); then
    echo ""
    echo "SMOKE FAILED on ${SHA:0:7} ($DEPLOYMENT_ID). $(production_state)"
    echo "Playwright report: $SMOKE_OUT/report.json (traces + screenshots of failures in $SMOKE_OUT)"
    exit 1
  fi
  echo "Smoke passed on ${SHA:0:7}."
fi

if [ "$DRY_RUN" = 1 ]; then
  echo ""
  echo "DRY RUN complete: $DEPLOYMENT_ID (${SHA:0:7}) passed smoke on staging."
  echo "Stopping before promote and the VPS mirror. Production unchanged (${PROD_SHA_BEFORE:0:7})."
  exit 0
fi

# 4. Promote, then wait until the real domains serve it.
echo "[4/9] Promoting $DEPLOYMENT_ID to production..."
if ! $GATE promote "$DEPLOYMENT_ID"; then
  echo "ERROR: promote failed. $(production_state)"
  exit 1
fi
if ! $GATE wait-version "$SHA" $PROD_ORIGINS; then
  echo "ERROR: promoted, but production does not serve ${SHA:0:7} yet. Production state UNKNOWN — do NOT report deployed."
  exit 1
fi
echo "Production serves ${SHA:0:7} on chesster.io + chess-empire.chesster.io."

# 5-9. VPS mirror (localhost:3000) — only after production is on the gated build.
# 5. Build
echo "[5/9] Building Next.js standalone..."
cd "$FRONTEND_DIR"
NODE_OPTIONS="--max-old-space-size=2048" npm run build

# Sanity check: server.js must live at the flat path.
if [ ! -f "$SERVER_DIR/server.js" ]; then
  echo "ERROR: expected $SERVER_DIR/server.js — standalone layout changed?"
  exit 1
fi

# 6. Copy static assets into standalone (flat path where server.js lives)
# Use -p to preserve mtimes so mtime-based ETags stay stable across deploys —
# otherwise the 24MB Maia model re-validates (and often re-downloads) every deploy.
echo "[6/9] Copying static assets..."
cp -rp .next/static "$SERVER_DIR/.next/"
cp -rp public "$SERVER_DIR/"

# 7. Copy .env.local into standalone (so PM2/server.js can read it)
echo "[7/9] Copying .env.local..."
cp .env.local "$SERVER_DIR/.env.local"

# 8. Restart PM2
echo "[8/9] Restarting PM2..."
PORT=3000 pm2 restart chess-frontend --update-env

# Wait for server to start
sleep 3

# 9. Verify
echo "[9/9] Verifying..."
HTTP_CODE=$(curl -s -o /dev/null -w "%{http_code}" http://localhost:3000)
if [ "$HTTP_CODE" = "200" ]; then
  echo "Deploy successful (HTTP $HTTP_CODE)"
else
  echo "WARNING: HTTP $HTTP_CODE — check pm2 logs chess-frontend"
  exit 1
fi

# 9b. Verify the Maia model is served immutable — a missing 'immutable' means the
# 24MB model would re-validate/re-download on every visit (persistence regressed).
echo "[9b/9] Checking Maia model cache headers..."
MODEL_URL="http://localhost:3000/maia3/maia3_simplified_int8.onnx"
CACHE_CONTROL=$(curl -sI "$MODEL_URL" | grep -i '^cache-control:' || true)
if echo "$CACHE_CONTROL" | grep -qi 'immutable'; then
  echo "Maia model cache headers OK ($CACHE_CONTROL)"
else
  echo "ERROR: Maia model is not served 'immutable' — got: '${CACHE_CONTROL:-<none>}'"
  echo "       The ~24MB model would re-download on every visit. Aborting."
  exit 1
fi
