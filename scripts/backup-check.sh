#!/usr/bin/env bash
# Checks a backup can be restored: restores it into a temporary local database, then drops it
set -euo pipefail
file="${1:?Usage: npm run db:backup:check -- copias/file.dump}"
db="golf_restore_$$"
createdb "$db"
trap 'dropdb "$db"' EXIT
# The golf_app user must exist on this computer (npm run db:setup)
pg_restore --no-owner --exit-on-error --dbname="$db" "$file"
psql -d "$db" -Atc "select 'venues: ' || (select count(*) from venue) || ', accounts: ' || (select count(*) from \"user\") || ', bookings: ' || (select count(*) from booking)"
# Without these rules one venue could read another's data
rules=$(psql -d "$db" -Atc "select count(*) from pg_policies")
[ "$rules" -gt 0 ] || { echo "The separation between venues was not restored"; exit 1; }
echo "The backup restores correctly"
