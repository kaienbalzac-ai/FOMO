#!/usr/bin/env bash
# Creates a throwaway Postgres cluster, migrates it, runs every test, removes it.
set -euo pipefail
cd "$(dirname "$0")/.."
B=${PG_BIN:-$(pg_config --bindir 2>/dev/null || ls -d /usr/lib/postgresql/*/bin | sort -V | tail -1)}
D=$(mktemp -d /tmp/fomo-pg.XXXXXX)
AS=()
if [ "$(id -u)" = 0 ]; then chown postgres "$D"; AS=(runuser -u postgres --); fi
trap '"${AS[@]}" "$B/pg_ctl" -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
"${AS[@]}" "$B/initdb" -D "$D/data" -A trust -U postgres >/dev/null
"${AS[@]}" "$B/pg_ctl" -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
export PGHOST="$D" PGUSER=postgres PGDATABASE=postgres DATABASE_URL="postgresql://postgres@/postgres?host=$D"
scripts/migrate.sh
psql "$DATABASE_URL" -X -q -tA -v ON_ERROR_STOP=1 -f server/db/tests/constraints.sql
node -e "try { require.resolve('pg'); console.log('database driver: pg') } catch { console.log('database driver: TEST-ONLY client (pg not installed)') }"
if [ "${REQUIRE_PG:-}" = 1 ]; then node -e "require.resolve('pg')"; fi
node --test --test-concurrency=1 tests/*.test.js
