#!/usr/bin/env bash
# Sourced by preview.sh and power.sh: makes sure the local database runs, and sets D and DATABASE_URL.
B=$(ls -d /usr/lib/postgresql/*/bin | sort -V | tail -1)
D=$HOME/.fomo-pg
[ -d "$D/data" ] || { mkdir -p "$D"; "$B/initdb" -D "$D/data" -A trust -U postgres >/dev/null; }
db_ready() { "$B/pg_isready" -q -h "$D"; }
if ! db_ready; then
  # When a Codespace sleeps, the database is cut off and leaves its pid file. After waking, that number can belong
  # to another program, and pg_ctl would then say the database is running. So look at what the program really is.
  pid=$(head -1 "$D/data/postmaster.pid" 2>/dev/null || true)
  if [ -n "$pid" ] && grep -qaF "$D/data" "/proc/$pid/cmdline" 2>/dev/null; then
    echo "Waiting for the database…"
    for _ in $(seq 60); do db_ready && break; sleep 1; done
  else
    rm -f "$D/data/postmaster.pid" "$D/.s.PGSQL.5432" "$D/.s.PGSQL.5432.lock"
    # The database outlives the script, so it must not keep the preview's lock (9)
    "$B/pg_ctl" -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -t 120 -w start >/dev/null 9>&- || true
  fi
  db_ready || { echo "The database did not start. Send a picture of these lines:"; tail -15 "$D/log"; exit 1; }
fi
export DATABASE_URL="postgresql://postgres@/fomo?host=$D"
