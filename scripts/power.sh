#!/usr/bin/env bash
# Test powers for your own account in the preview: bash scripts/power.sh USERNAME
# Run it again to refill. With DATABASE_URL set it works on that database instead.
set -euo pipefail
cd "$(dirname "$0")/.."
if [ -z "${DATABASE_URL:-}" ]; then
  B=$(ls -d /usr/lib/postgresql/*/bin | sort -V | tail -1)
  D=$HOME/.fomo-pg
  [ -d "$D/data" ] || { echo "Start the game once first: bash scripts/preview.sh"; exit 1; }
  "$B/pg_ctl" -D "$D/data" status >/dev/null || "$B/pg_ctl" -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
  export DATABASE_URL="postgresql://postgres@/fomo?host=$D"
fi
scripts/migrate.sh
exec node server/jobs/power.js "${1:-}"
