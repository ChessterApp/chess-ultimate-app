#!/usr/bin/env bash
# Nightly regression check against production (gate phase 4). Cron: see frontend/e2e/README.md.
#   1-unit    frontend unit tests (`npm test`, vitest)
#   2-smoke   `npm run smoke` against https://chesster.io + https://chess-empire.chesster.io
#   3-doctor  verify-chesster doctor
#   4..7      verify-chesster journeys that are read-only: puzzle-rush, tug-of-war, play-vs-bot,
#             learn-course. Coach is skipped: e2e-bot has no subscription, it would always be `blocked`.
# Every step runs even when an earlier one failed. Output: /var/tmp/nightly-check/<UTC date>/
# summary.json + summary.md (+ logs, smoke report, journey result.json). 14 days kept, 50 MB/night.
# Exit 0 only if every step passed; on failure, one `openclaw system event`.
set -uo pipefail
export HOME=/root
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:$PATH

REPO=$(cd "$(dirname "$0")/.." && pwd)
FRONTEND=$REPO/frontend
SKILL=$REPO/.claude/skills/verify-chesster
REPORT="node $REPO/scripts/nightly-report.mjs"
TARGET=${NIGHTLY_TARGET:-https://chesster.io}
CE_TARGET=${NIGHTLY_CE_TARGET:-https://chess-empire.chesster.io}
JOURNEYS=(puzzle-rush tug-of-war play-vs-bot learn-course)
ROOT=/var/tmp/nightly-check
CAP_BYTES=$((50 * 1024 * 1024))
MIN_FREE_GB=5

mkdir -p "$ROOT"
exec 9>"$ROOT/.lock"
flock -n 9 || { echo "$(date -u +%FT%TZ) nightly-check: another run holds $ROOT/.lock"; exit 1; }

DATE=$(date -u +%F)
OUT=$ROOT/$DATE
START=$(date +%s)
# Hard budget: the whole run stays under 20 min; each step gets min(its cap, time left).
DEADLINE=$((START + ${NIGHTLY_BUDGET_S:-1140}))

# Keep 14 days of nights (dirs named by date; weekly-*.md reports are kept).
CUTOFF=$(date -u -d '14 days ago' +%F)
for d in "$ROOT"/20[0-9][0-9]-[0-9][0-9]-[0-9][0-9]; do
  [ -d "$d" ] && [[ $(basename "$d") < $CUTOFF ]] && rm -rf "$d"
done
rm -rf "$OUT"   # a re-run on the same UTC date replaces that night
mkdir -p "$OUT/steps" "$OUT/logs"
WORK=$(mktemp -d /tmp/nightly-check.XXXXXX)
trap 'rm -rf "$WORK"' EXIT

FREE_GB=$(df -B1G --output=avail /var/tmp | tail -1 | tr -d ' ')
SERVED_SHA=$(curl -sf --max-time 15 "$TARGET/api/version" | jq -r '.sha // empty' 2>/dev/null)

# record <order> <name> <status> <seconds> [counts-json] [failing-json] [note] [flaky-json]
record() {
  jq -n --arg name "$2" --arg status "$3" --argjson d "$4" --argjson counts "${5:-null}" \
    --argjson failing "${6:-[]}" --arg note "${7:-}" --argjson flaky "${8:-[]}" \
    '{name: $name, status: $status, durationS: $d}
     + (if $counts then {counts: $counts} else {} end)
     + (if ($failing | length) > 0 then {failing: $failing} else {} end)
     + (if ($flaky | length) > 0 then {flakyNames: $flaky} else {} end)
     + (if $note != "" then {note: $note} else {} end)' > "$OUT/steps/$1.json"
}

# budget <cap-seconds> → seconds this step may take (≤ 0 means out of time)
budget() {
  local left=$((DEADLINE - $(date +%s) - 15))
  [ "$left" -lt "$1" ] && echo "$left" || echo "$1"
}

# run_timed <log> <seconds> <cmd...> → sets RC and SECS; 124 = timed out
run_timed() {
  local log=$1 secs=$2 t0; shift 2
  t0=$(date +%s)
  timeout --kill-after=20 "$secs" "$@" > "$log" 2>&1
  RC=$?
  SECS=$(($(date +%s) - t0))
}

timeout_note() { { [ "$RC" -eq 124 ] || [ "$RC" -eq 137 ]; } && echo "timed out after ${1}s" || echo "exit $RC"; }

# ---- 1. unit tests --------------------------------------------------------------------------
T=$(budget 600)   # vitest takes ~7 min on this VPS
if [ "$T" -lt 30 ]; then
  record 1-unit unit skipped 0 null '[]' 'out of time'
else
  run_timed "$OUT/logs/unit.log" "$T" bash -c "cd '$FRONTEND' && npm test -- --reporter=default --reporter=json --outputFile.json='$WORK/vitest.json'"
  P=$($REPORT vitest "$WORK/vitest.json")
  COUNTS=$(jq -c 'if .error then null else {passed, failed, skipped} end' <<<"$P")
  FAILING=$(jq -c '.failing // []' <<<"$P")
  if [ "$RC" -eq 0 ]; then
    record 1-unit unit pass "$SECS" "$COUNTS"
  else
    record 1-unit unit fail "$SECS" "$COUNTS" "$FAILING" "$(timeout_note "$T"); log logs/unit.log"
  fi
fi

LOW_DISK=""
[ "$FREE_GB" -lt "$MIN_FREE_GB" ] && LOW_DISK="low disk: ${FREE_GB} GB free (< ${MIN_FREE_GB} GB), browser steps skipped"

# ---- 2. smoke against production ------------------------------------------------------------
T=$(budget 420)
if [ -n "$LOW_DISK" ] || [ "$T" -lt 30 ]; then
  record 2-smoke smoke skipped 0 null '[]' "${LOW_DISK:-out of time}"
else
  run_timed "$OUT/logs/smoke.log" "$T" bash -c "cd '$FRONTEND' && SMOKE_BASE_URL='$TARGET' SMOKE_CE_BASE_URL='$CE_TARGET' \
    SMOKE_OUT='$WORK/smoke' SMOKE_WORKERS=4 npm run smoke"
  # SMOKE_OUT holds e2e-bot's storage state (.auth): copy only the report and failure artifacts.
  mkdir -p "$OUT/smoke"
  [ -f "$WORK/smoke/report.json" ] && cp "$WORK/smoke/report.json" "$OUT/smoke/"
  find "$WORK/smoke" -path '*/.auth' -prune -o -type f \( -name '*.png' -o -name 'trace.zip' \) -print 2>/dev/null |
    while read -r f; do
      rel=${f#"$WORK/smoke/"}; mkdir -p "$OUT/smoke/$(dirname "$rel")"; cp "$f" "$OUT/smoke/$rel"
    done
  P=$($REPORT playwright "$OUT/smoke/report.json")
  COUNTS=$(jq -c 'if .error then null else {passed, failed, flaky, skipped} end' <<<"$P")
  FAILING=$(jq -c '.failing // []' <<<"$P")
  FLAKY=$(jq -c '.flakyNames // []' <<<"$P")
  if [ "$RC" -eq 0 ]; then
    record 2-smoke smoke pass "$SECS" "$COUNTS" '[]' '' "$FLAKY"
  else
    record 2-smoke smoke fail "$SECS" "$COUNTS" "$FAILING" "$(timeout_note "$T"); report smoke/report.json" "$FLAKY"
  fi
fi

# ---- 3. verify-chesster doctor ----------------------------------------------------------------
T=$(budget 90)
if [ -n "$LOW_DISK" ] || [ "$T" -lt 30 ]; then
  record 3-doctor doctor skipped 0 null '[]' "${LOW_DISK:-out of time}"
else
  run_timed "$OUT/logs/doctor.log" "$T" node "$SKILL/scripts/doctor.mjs" "$TARGET"
  FAILING=$(grep -E '^\s*FAIL' "$OUT/logs/doctor.log" | jq -Rsc 'split("\n") | map(select(length > 0))')
  WARNS=$(grep -cE '^\s*WARN' "$OUT/logs/doctor.log")
  if [ "$RC" -eq 0 ]; then
    record 3-doctor doctor pass "$SECS" null '[]' "$([ "$WARNS" -gt 0 ] && echo "$WARNS WARN, see logs/doctor.log")"
  else
    record 3-doctor doctor fail "$SECS" null "$FAILING" "$(timeout_note "$T"); log logs/doctor.log"
  fi
fi

# ---- 4-7. read-only journeys ------------------------------------------------------------------
mkdir -p "$OUT/verify"
i=4
for f in "${JOURNEYS[@]}"; do
  T=$(budget 180)
  if [ -n "$LOW_DISK" ] || [ "$T" -lt 30 ]; then
    record "$i-$f" "journey:$f" skipped 0 null '[]' "${LOW_DISK:-out of time}"
  else
    run_timed "$OUT/logs/$f.log" "$T" "$SKILL/scripts/run.sh" "$f" "$TARGET"
    EVIDENCE=$(grep -oE '→ /var/tmp/verify-chesster/[^ ]+' "$OUT/logs/$f.log" | tail -1 | cut -c5-)
    STATUS=fail; ERR=""
    if [ -n "$EVIDENCE" ] && [ -f "$EVIDENCE/result.json" ]; then
      cp "$EVIDENCE/result.json" "$OUT/verify/$f.json"
      STATUS=$(jq -r .status "$EVIDENCE/result.json")
      ERR=$(jq -r '.error // empty' "$EVIDENCE/result.json" | head -1 | cut -c1-200)
    fi
    if [ "$STATUS" = pass ] && [ "$RC" -eq 0 ]; then
      record "$i-$f" "journey:$f" pass "$SECS" null '[]' "evidence $EVIDENCE"
    else
      NOTE="result ${STATUS}, $(timeout_note "$T")${EVIDENCE:+, evidence $EVIDENCE}; log logs/$f.log"
      record "$i-$f" "journey:$f" fail "$SECS" null "$(jq -nc --arg e "$ERR" 'if $e == "" then [] else [$e] end')" "$NOTE"
    fi
  fi
  i=$((i + 1))
done

# ---- summary, size cap, notify -----------------------------------------------------------------
jq -n --arg date "$DATE" --arg target "$TARGET" --arg ce "$CE_TARGET" --arg sha "$SERVED_SHA" \
  --arg started "$(date -u -d "@$START" +%FT%TZ)" --argjson d $(($(date +%s) - START)) --argjson free "$FREE_GB" \
  '{date: $date, target: $target, ceTarget: $ce, servedSha: (if $sha == "" then null else $sha end),
    startedAt: $started, durationS: $d, freeGb: $free,
    skippedJourneys: ["coach (e2e-bot has no subscription: always blocked)"]}' > "$WORK/meta.json"
ONE_LINE=$($REPORT summary "$OUT" "$WORK/meta.json")

# 50 MB cap: traces go first, then screenshots, then log heads.
size() { du -sb "$OUT" | cut -f1; }
[ "$(size)" -gt $CAP_BYTES ] && find "$OUT" -name 'trace.zip' -delete
[ "$(size)" -gt $CAP_BYTES ] && find "$OUT" -name '*.png' -delete
if [ "$(size)" -gt $CAP_BYTES ]; then
  for l in "$OUT"/logs/*.log; do tail -c 1048576 "$l" > "$WORK/l" && mv "$WORK/l" "$l"; done
fi
jq --argjson b "$(size)" '.sizeBytes = $b' "$OUT/summary.json" > "$WORK/s.json" && mv "$WORK/s.json" "$OUT/summary.json"

if [ "$(jq -r .ok "$OUT/summary.json")" = true ]; then
  echo "$(date -u +%FT%TZ) nightly-check PASS: $ONE_LINE ($OUT)"
  exit 0
fi
echo "$(date -u +%FT%TZ) nightly-check FAIL: $ONE_LINE ($OUT/summary.md)"
openclaw system event --text "Nightly check FAILED: ${ONE_LINE:0:300} (see $OUT/summary.md)" --mode now || true
exit 1
