#!/usr/bin/env bash
# Full database backup into copias/ (contains personal data: do not share or upload it)
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f .env ] && [ -z "${DATABASE_URL_ADMIN:-}" ] && set -a && . ./.env && set +a
umask 077
mkdir -p copias
file="copias/golf-$(date +%Y%m%d-%H%M%S).dump"
pg_dump --format=custom --no-owner --file="$file" "$DATABASE_URL_ADMIN"
echo "$file"
