#!/usr/bin/env bash
# Weekly fix:feat report (gate phase 4). Cron: see frontend/e2e/README.md.
# Counts conventional commits by type on origin/main over the last 7 days, lists the fixes, and
# adds the nightly-check pass rate for the 7 UTC nights before today. Parsing: nightly-report.mjs.
# Writes /var/tmp/nightly-check/weekly-<UTC date>.md and sends the short version via openclaw.
set -uo pipefail
export HOME=/root
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:$PATH

REPO=$(cd "$(dirname "$0")/.." && pwd)
ROOT=/var/tmp/nightly-check
TODAY=$(date -u +%F)
OUT=$ROOT/weekly-$TODAY.md
mkdir -p "$ROOT"
LOG=$(mktemp /tmp/weekly-fix-feat.XXXXXX)
trap 'rm -f "$LOG"' EXIT

# A stale origin/main would undercount; report it but still use what we have.
FETCH_NOTE=""
timeout 60 git -C "$REPO" fetch --quiet origin main || FETCH_NOTE=" (git fetch failed: origin/main may be stale)"
SINCE=$(date -u -d "$TODAY 7 days ago" +%FT%TZ)
git -C "$REPO" log origin/main --since="$SINCE" --format='%H%x1f%P%x1f%s%x1e' > "$LOG" || {
  echo "$(date -u +%FT%TZ) weekly-fix-feat: git log failed"; exit 1; }

SHORT=$(node "$REPO/scripts/nightly-report.mjs" weekly "$LOG" "$ROOT" "$TODAY" "$OUT") || {
  echo "$(date -u +%FT%TZ) weekly-fix-feat: report failed"; exit 1; }
[ -n "$FETCH_NOTE" ] && echo "> $FETCH_NOTE" >> "$OUT"

echo "$(date -u +%FT%TZ) $SHORT$FETCH_NOTE → $OUT"
openclaw system event --text "$SHORT$FETCH_NOTE (full: $OUT)" --mode now || true
