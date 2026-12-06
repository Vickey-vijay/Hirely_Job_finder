#!/usr/bin/env bash
# Health check, run every 5 minutes by cron as the hirely user (installed to /srv/hirely/health-check.sh).
#
# What it checks: the API answers /api/health on localhost with {"ok":true}, the systemd service is active,
# the root disk is under 90% full, and the nightly backup is fresh (under 26 hours) and reported ok.
# Every failure is written to /var/log/hirely/health.log.
# If TELEGRAM_BOT_TOKEN and ADMIN_TELEGRAM_CHAT_ID are set in the API .env, the owner is messaged when the
# state changes (down after 2 failed checks in a row, and again when it recovers). Nothing else is sent.
# The Telegram message contains no user data, no e-mail address and no token.
#
# Values are read from the .env file; they are never printed to the log or the terminal.
set -uo pipefail

APP=/srv/hirely
ENV_FILE="$APP/api/.env"
LOG_DIR=/var/log/hirely
LOG="$LOG_DIR/health.log"
STATE="$LOG_DIR/health.state"
mkdir -p "$LOG_DIR"

# Read one setting from the .env file without printing it. Strips quotes and spaces.
getenv() { grep -m1 "^$1=" "$ENV_FILE" 2>/dev/null | cut -d= -f2- | tr -d '"\r' | sed 's/^ *//;s/ *$//'; }

PORT=$(getenv PORT); PORT=${PORT:-4100}
TOKEN=$(getenv TELEGRAM_BOT_TOKEN)
CHAT=$(getenv ADMIN_TELEGRAM_CHAT_ID)

now() { date -Is; }
problems=()

# 1. API answers and says ok
body=$(curl -fsS --max-time 8 "http://127.0.0.1:$PORT/api/health" 2>/dev/null) || body=""
if [ -z "$body" ]; then
  problems+=("API does not answer on port $PORT")
elif ! printf '%s' "$body" | grep -q '"ok"[[:space:]]*:[[:space:]]*true'; then
  problems+=("API answers but /api/health is not ok")
fi

# 2. systemd service active
if ! systemctl is-active --quiet hirely-api 2>/dev/null; then
  problems+=("systemd service hirely-api is not active")
fi

# 3. disk
used=$(df -P / 2>/dev/null | awk 'NR==2 {gsub("%","",$5); print $5}')
if [ -n "${used:-}" ] && [ "$used" -ge 90 ]; then
  problems+=("root disk is ${used}% full")
fi

# 4. nightly backup: a dump newer than 26 hours, and the last backup line in backup.log says ok.
#    A broken backup must not go unnoticed for weeks.
newest_dump=$(ls -1t /var/backups/hirely/hirely-*.sql.gz 2>/dev/null | head -n 1 || true)
if [ -z "$newest_dump" ]; then
  problems+=("no database backup found in /var/backups/hirely")
else
  dump_age=$(( $(date +%s) - $(stat -c %Y "$newest_dump") ))
  if [ "$dump_age" -gt $((26 * 3600)) ]; then
    problems+=("newest database backup is older than 26 hours")
  fi
fi
last_backup=$(grep -E "backup (ok|FAILED)" /var/log/hirely/backup.log 2>/dev/null | tail -n 1 || true)
case "$last_backup" in
  *"backup ok"*) ;;
  *) problems+=("last nightly backup did not report ok") ;;
esac

# Previous state: "ok" or "down:<failures in a row>" and whether an alert was sent
prev_state="ok"; prev_streak=0; alerted=no
if [ -f "$STATE" ]; then
  read -r prev_state prev_streak alerted < "$STATE" || true
  prev_streak=${prev_streak:-0}
fi

send_telegram() {
  # The URL (which contains the bot token) goes through stdin, so it never shows in the process list.
  [ -n "$TOKEN" ] && [ -n "$CHAT" ] || return 0
  {
    printf 'url = "https://api.telegram.org/bot%s/sendMessage"\n' "$TOKEN"
    printf 'data-urlencode = "chat_id=%s"\n' "$CHAT"
    printf 'data-urlencode = "text=%s"\n' "$1"
  } | curl -sS --max-time 15 --config - >/dev/null 2>&1 || echo "$(now) telegram alert could not be sent" >> "$LOG"
}

if [ ${#problems[@]} -gt 0 ]; then
  msg=$(printf '%s; ' "${problems[@]}")
  echo "$(now) FAIL ${msg%; }" >> "$LOG"
  streak=$((prev_streak + 1))
  if [ "$streak" -ge 2 ] && [ "$alerted" != "yes" ]; then
    send_telegram "Get Me Deployed is DOWN: ${msg%; } (checked at $(date +%H:%M) server time)"
    alerted=yes
  fi
  echo "down $streak $alerted" > "$STATE"
else
  if [ "$alerted" = "yes" ]; then
    echo "$(now) RECOVERED" >> "$LOG"
    send_telegram "Get Me Deployed is back up (checked at $(date +%H:%M) server time)"
  fi
  echo "ok 0 no" > "$STATE"
fi

# Keep the log small: last 2000 lines only (logrotate also caps it at 20 MB)
if [ "$(wc -l < "$LOG" 2>/dev/null || echo 0)" -gt 2000 ]; then
  tail -n 2000 "$LOG" > "$LOG.tmp" && mv "$LOG.tmp" "$LOG"
fi
exit 0
