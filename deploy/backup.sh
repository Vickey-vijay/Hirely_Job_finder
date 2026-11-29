#!/usr/bin/env bash
# Daily PostgreSQL backup, keeps 14 days. Installed as a cron job by setup-server.sh (runs as the hirely user).
set -euo pipefail
umask 077 # new files and folders are readable by their owner only

DIR=/var/backups/hirely
ENV_FILE=/srv/hirely/api/.env
mkdir -p "$DIR"
FILE="$DIR/hirely-$(date +%F-%H%M).sql.gz"

# Connection details come from DATABASE_URL in the API .env (chmod 600, owned by hirely).
# The password is passed in the PGPASSWORD environment variable, never on the command line,
# so it does not show up in the process list.
URL=$(grep '^DATABASE_URL=' "$ENV_FILE" | head -n 1 | cut -d= -f2-)
rest=${URL#*://}
userinfo=${rest%%@*}
hostpart=${rest#*@}
hostport=${hostpart%%/*}
dbpath=${hostpart#*/}

# Percent-decoding for user, password and database name (for example %40 for @).
unescape() { printf '%b' "${1//%/\\x}"; }
DB_USER=$(unescape "${userinfo%%:*}")
DB_PASS=$(unescape "${userinfo#*:}")
DB_NAME=$(unescape "${dbpath%%\?*}")
DB_HOST=${hostport%%:*}
DB_PORT=5432
if [[ "$hostport" == *:* ]]; then DB_PORT=${hostport##*:}; fi
export PGPASSWORD="$DB_PASS" PGUSER="$DB_USER" PGHOST="$DB_HOST" PGPORT="$DB_PORT"

if ! pg_dump "$DB_NAME" | gzip > "$FILE"; then
  rm -f "$FILE" # never keep a half-written backup
  echo "$(date -Is) backup FAILED" >&2
  exit 1
fi
find "$DIR" -name 'hirely-*.sql.gz' -mtime +14 -delete
echo "$(date -Is) backup ok: $FILE ($(du -h "$FILE" | cut -f1))"
