#!/usr/bin/env bash
# A ready club with a lot of money, for testing: bash scripts/power.sh
# The same powers for an account you already have: bash scripts/power.sh USERNAME
# Run it again to refill. With DATABASE_URL set it works on that database instead.
set -euo pipefail
cd "$(dirname "$0")/.."
if [ -z "${DATABASE_URL:-}" ]; then
  [ -d "$HOME/.fomo-pg/data" ] || { echo "Start the game once first: bash scripts/preview.sh"; exit 1; }
  . scripts/db.sh
fi
scripts/migrate.sh
exec node server/jobs/power.js "${1:-}"
