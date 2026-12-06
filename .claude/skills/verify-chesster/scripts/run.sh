#!/usr/bin/env bash
# Drives one verify-chesster journey and saves evidence.
# Usage: run.sh <feature> [target-url]     e.g. run.sh puzzle-rush https://chesster.io
# Evidence: /var/tmp/verify-chesster/<YYYYMMDD-HHMM>-<feature>/ (result.json, PNGs, trace.zip on failure)
set -uo pipefail
export HOME=/root

FEATURE=${1:?usage: run.sh <feature> [target-url]}
TARGET=${2:-${VERIFY_TARGET:-http://localhost:3000}}
TARGET=${TARGET%/}
SKILL_DIR=$(cd "$(dirname "$0")/.." && pwd)
REPO=$(git -C "$SKILL_DIR" rev-parse --show-toplevel)
ROOT=/var/tmp/verify-chesster
CAP_BYTES=$((20 * 1024 * 1024))

SPEC=$(ls "$SKILL_DIR"/journeys/"$FEATURE".*.spec.ts 2>/dev/null | head -1)
if [ -z "$SPEC" ]; then
  echo "unknown feature '$FEATURE' — have: $(ls "$SKILL_DIR"/journeys/*.spec.ts | xargs -n1 basename | cut -d. -f1 | tr '\n' ' ')"
  exit 2
fi

mkdir -p "$ROOT"
# Prune runs older than 7 days (only evidence dirs this script names).
find "$ROOT" -mindepth 1 -maxdepth 1 -type d -name '[0-9]*-[0-9]*-*' -mtime +7 -exec rm -rf {} +

node "$SKILL_DIR/scripts/doctor.mjs" "$TARGET" || { echo "doctor failed — not driving $TARGET"; exit 2; }

EVIDENCE="$ROOT/$(date +%Y%m%d-%H%M)-$FEATURE"
n=2; base=$EVIDENCE
while [ -e "$EVIDENCE" ]; do EVIDENCE="$base-$n"; n=$((n + 1)); done
mkdir -p "$EVIDENCE"
TMP=$(mktemp -d /tmp/verify-chesster.XXXXXX)
trap 'rm -rf "$TMP"' EXIT

export VERIFY_TARGET=$TARGET VERIFY_TMP=$TMP VERIFY_EVIDENCE_DIR=$EVIDENCE
export SMOKE_OUT=$TMP/smoke   # e2e-bot storage state lives here, never in evidence
export VERIFY_HEAD_SHA=$(git -C "$REPO" rev-parse HEAD)
export VERIFY_SERVED_SHA=$(curl -sf --max-time 10 "$TARGET/api/version" | jq -r '.sha // empty' 2>/dev/null)
# Modules imported by journeys (chess.js, @playwright/test) resolve from the frontend.
export NODE_PATH=$REPO/frontend/node_modules

case "$SPEC" in
  *.bot.spec.ts) PROJECT=(--project=bot "$(basename "$SPEC")" auth.setup) ;;
  *) PROJECT=(--project=guest "$(basename "$SPEC")") ;;
esac

echo "driving $FEATURE on $TARGET → $EVIDENCE"
(cd "$REPO/frontend" && npx playwright test -c "$SKILL_DIR/journeys/playwright.config.ts" "${PROJECT[@]}")
CODE=$?

[ -f "$EVIDENCE/result.json" ] || echo "{\"feature\":\"$FEATURE\",\"status\":\"fail\",\"error\":\"journey never started (see output above)\"}" > "$EVIDENCE/result.json"
# Trace only for real failures; a `blocked` run (missing precondition) doesn't need one.
if [ "$(jq -r .status "$EVIDENCE/result.json")" = fail ]; then
  TRACE=$(find "$TMP/pw" -name trace.zip -path "*$FEATURE*" 2>/dev/null | head -1)
  [ -z "$TRACE" ] && TRACE=$(find "$TMP/pw" -name trace.zip 2>/dev/null | head -1)
  [ -n "$TRACE" ] && cp "$TRACE" "$EVIDENCE/trace.zip"
fi

# Never let a storage state into evidence; enforce the size cap (trace goes first).
find "$EVIDENCE" -name '.auth' -prune -exec rm -rf {} +
if [ "$(du -sb "$EVIDENCE" | cut -f1)" -gt $CAP_BYTES ] && [ -f "$EVIDENCE/trace.zip" ]; then
  rm -f "$EVIDENCE/trace.zip"
  jq '.traceDropped = "over 20 MB cap"' "$EVIDENCE/result.json" > "$TMP/r.json" && mv "$TMP/r.json" "$EVIDENCE/result.json"
fi
SIZE=$(du -sb "$EVIDENCE" | cut -f1)
[ "$SIZE" -gt $CAP_BYTES ] && echo "WARNING: evidence is $((SIZE / 1024)) KB, over the 20 MB cap"
[ -f "$EVIDENCE/trace.zip" ] && jq '.trace = "trace.zip"' "$EVIDENCE/result.json" > "$TMP/r.json" && mv "$TMP/r.json" "$EVIDENCE/result.json"

echo "$FEATURE: $(jq -r .status "$EVIDENCE/result.json") — $EVIDENCE ($((SIZE / 1024)) KB)"
exit $CODE
