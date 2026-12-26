#!/usr/bin/env bash
# Codespaces or Linux: a local database, the current season, the web build and the server on port 3000.
set -euo pipefail
cd "$(dirname "$0")/.."
B=$(ls -d /usr/lib/postgresql/*/bin | sort -V | tail -1)
D=$HOME/.fomo-pg
[ -d "$D/data" ] || { mkdir -p "$D"; "$B/initdb" -D "$D/data" -A trust -U postgres >/dev/null; }
"$B/pg_ctl" -D "$D/data" status >/dev/null || "$B/pg_ctl" -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
psql "postgresql://postgres@/postgres?host=$D" -tAc "SELECT 1 FROM pg_database WHERE datname='fomo'" | grep -q 1 \
  || psql "postgresql://postgres@/postgres?host=$D" -qc "CREATE DATABASE fomo"
export DATABASE_URL="postgresql://postgres@/fomo?host=$D"
scripts/migrate.sh
read -r year number < <(node -e "
  const d = new Date(), y = d.getUTCFullYear();
  const n = Math.floor((d - Date.UTC(y, 0, 1)) / 86400000 / 28) + 1;
  console.log(n > 13 ? y + 1 : y, n > 13 ? 1 : n)")
npm run season -- "$year" "$number"
echo "Playing matches that are already due (a few minutes the first time)…"
npm run matches || echo "some fixtures could not be played; continuing"
(cd app && npm run web)
exec npm start
