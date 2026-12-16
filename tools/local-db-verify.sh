#!/usr/bin/env bash
# Applies the Supabase shim + every migration in order on a throwaway local PostgreSQL database, then runs every pgTAP
# file under supabase/tests/database. For machines without Docker/Supabase CLI. Real projects: `npm run db:reset && npm run db:test`.
# Usage: PGHOST=... PGUSER=postgres tools/local-db-verify.sh
set -euo pipefail
cd "$(dirname "$0")/.."
DB="${DB_NAME:-classora_verify}"
PSQL=(psql -v ON_ERROR_STOP=1 -q -X)
"${PSQL[@]}" -d postgres -c "drop database if exists ${DB}" -c "create database ${DB}"
"${PSQL[@]}" -d "$DB" -c "alter database ${DB} set search_path = public, extensions" >/dev/null
"${PSQL[@]}" -d "$DB" -f tools/local-supabase-shim.sql >/dev/null
for f in supabase/migrations/*.sql; do
  echo "migrate  $(basename "$f")"
  "${PSQL[@]}" -d "$DB" -f "$f" >/dev/null
done
fail=0
for t in supabase/tests/database/*.sql; do
  out=$("${PSQL[@]}" -d "$DB" -t -A -f "$t" 2>&1) || true
  if echo "$out" | grep -qE '^not ok|^# Looks like you failed|ERROR:'; then
    echo "FAIL     $(basename "$t")"; echo "$out" | grep -E '^not ok|^#|ERROR' | head -20; fail=1
  else
    echo "ok       $(basename "$t") ($(echo "$out" | grep -c '^ok') assertions)"
  fi
done
exit $fail
