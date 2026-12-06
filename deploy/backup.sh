#!/usr/bin/env bash
# Daily PostgreSQL backup. Installed as a cron job by setup-server.sh (runs as the hirely user at 02:40).
#
# Every night it writes:
#   /var/backups/hirely/hirely-<date>.sql.gz       the database (checked with gzip -t), kept 14 days
#   /var/backups/hirely/offsite/*.age              OPTIONAL encrypted copies of the database AND the settings file,
#                                                  made only when BACKUP_AGE_RECIPIENT is set in the API .env.
#                                                  Pull them to your own computer with deploy/pull-backup.sh.
# Encryption uses "age" (free, open source): sudo apt install -y age. The private key never lives on the server.
set -euo pipefail
umask 077 # new files and folders are readable by their owner only

DIR=/var/backups/hirely
OFFSITE="$DIR/offsite"
ENV_FILE=/srv/hirely/api/.env
mkdir -p "$DIR" "$OFFSITE"
STAMP=$(date +%F-%H%M)
FILE="$DIR/hirely-$STAMP.sql.gz"

# Read one setting from the .env file without printing it.
getenv() { grep -m1 "^$1=" "$ENV_FILE" 2>/dev/null | cut -d= -f2- | tr -d '"\r' || true; }

# Connection details come from DATABASE_URL in the API .env (chmod 600, owned by hirely).
# The password is passed in the PGPASSWORD environment variable, never on the command line,
# so it does not show up in the process list.
URL=$(getenv DATABASE_URL)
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

# 1. Dump, then check the file is a complete gzip. Never keep a broken backup.
if ! pg_dump "$DB_NAME" | gzip > "$FILE" || ! gzip -t "$FILE"; then
  rm -f "$FILE"
  echo "$(date -Is) backup FAILED (dump or gzip check)" >&2
  exit 1
fi
unset PGPASSWORD
find "$DIR" -maxdepth 1 -name 'hirely-*.sql.gz' -mtime +14 -delete
echo "$(date -Is) backup ok: $FILE ($(du -h "$FILE" | cut -f1))"

# 2. Optional encrypted off-VM copies
RECIPIENT=$(getenv BACKUP_AGE_RECIPIENT)
if [ -z "$RECIPIENT" ]; then
  echo "$(date -Is) off-VM copy skipped: BACKUP_AGE_RECIPIENT is empty in the API .env"
  exit 0
fi
if ! command -v age >/dev/null 2>&1; then
  echo "$(date -Is) off-VM copy skipped: install age (sudo apt install -y age)" >&2
  exit 0
fi
age -r "$RECIPIENT" -o "$OFFSITE/hirely-$STAMP.sql.gz.age" "$FILE"
# The settings file holds every secret, so it is encrypted too. Its contents are never printed.
age -r "$RECIPIENT" -o "$OFFSITE/settings-$STAMP.env.age" "$ENV_FILE"
find "$OFFSITE" -maxdepth 1 -name '*.age' -mtime +14 -delete
echo "$(date -Is) off-VM encrypted copies written in $OFFSITE (pull them with deploy/pull-backup.sh)"
