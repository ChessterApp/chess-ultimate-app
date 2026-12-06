#!/usr/bin/env bash
# Toggle / show the Vercel "frontend" project's "auto-assign custom production domains" setting.
#   on   every main build goes straight to chesster.io (smoke gate in deploy.sh is advisory)
#   off  main builds are staged; only deploy.sh's promote (after smoke passes) moves production
# Usage: bash scripts/vercel-auto-assign.sh status|on|off
set -euo pipefail
case "${1:-}" in status|on|off) ;; *) echo "usage: $0 status|on|off" >&2; exit 2 ;; esac
# shellcheck disable=SC1091
source /root/.secrets/vercel.env
export VERCEL_TOKEN
exec node "$(dirname "$0")/vercel-gate.mjs" auto-assign "$1"
