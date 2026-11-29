#!/usr/bin/env bash
# Runs supabase/test-schema.sql against a throwaway local PostgreSQL.
# Needs PostgreSQL 15+ binaries (initdb, pg_ctl, psql) on PATH. Used locally and in CI.
set -euo pipefail
export LC_ALL=C LANG=C
cd "$(dirname "$0")/.."
DIR=$(mktemp -d /tmp/pgt.XXXXXX)
PORT=${PGTEST_PORT:-54329}
trap 'pg_ctl -D "$DIR/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$DIR"' EXIT
initdb -D "$DIR/data" -U postgres -A trust --locale=C -E UTF8 >/dev/null
pg_ctl -D "$DIR/data" -o "-p $PORT -k $DIR -c listen_addresses=''" -l "$DIR/log" -w start >/dev/null || { cat "$DIR/log"; exit 1; }
psql -h "$DIR" -p "$PORT" -U postgres -d postgres -X -q -f supabase/test-schema.sql 2>&1 | sed 's/^psql:[^ ]* NOTICE:  /  /'
