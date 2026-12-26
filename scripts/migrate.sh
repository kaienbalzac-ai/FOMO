#!/usr/bin/env bash
# Usage: DATABASE_URL=postgres://... scripts/migrate.sh   (PostgreSQL 13+)
set -euo pipefail
cd "$(dirname "$0")/.."
: "${DATABASE_URL:?set DATABASE_URL}"
run() { psql "$DATABASE_URL" -X -q -v ON_ERROR_STOP=1 "$@"; }
run -c "SET client_min_messages = warning; CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())"
for f in server/db/migrations/*.sql; do
  n=$(basename "$f")
  if [ -z "$(run -tA -c "SELECT 1 FROM schema_migrations WHERE name='$n'")" ]; then
    run --single-transaction -f "$f" -c "INSERT INTO schema_migrations(name) VALUES ('$n')"
    echo "applied $n"
  fi
done
