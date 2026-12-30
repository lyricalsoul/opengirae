#!/bin/sh
set -e
OUT="$HOME/Downloads/girae-backup-$(date +%Y%m%d-%H%M%S).dump"
/Applications/Postgres.app/Contents/Versions/latest/bin/pg_dump "${DATABASE_URL:?set it to the database to back up}" -Fc -v --exclude-schema=dbos -f "$OUT"
echo "done: $OUT"
