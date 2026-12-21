#!/usr/bin/env bash
# Applies the migrations and the example seed to an empty Postgres database
# and runs supabase/tests/smoke.sql, scheduling.sql and demo.sql. Usage: scripts/test-db.sh <database-url>
set -euo pipefail
cd "$(dirname "$0")/.."
DB="${1:?usage: scripts/test-db.sh postgres://user@host:port/database}"
run() { psql "$DB" -v ON_ERROR_STOP=1 -q -X -t -A -o /dev/null "$@"; }
run -f supabase/tests/supabase_shim.sql
for f in supabase/migrations/*.sql; do run -f "$f"; done
run -f supabase/seed.sql
run -f supabase/tests/smoke.sql
run -f supabase/tests/scheduling.sql
run -f supabase/tests/demo.sql
echo "database tests passed"
