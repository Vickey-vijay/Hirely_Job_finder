#!/usr/bin/env bash
# On-server check for the NEW Get Me Deployed server. Installed by harden-server.sh as /srv/hirely/server-check.sh,
# run by /etc/cron.d/hirely-server-check as root every 5 minutes.
#
# Checks: root disk (under 90%), memory (at least 10% available), services (hirely-api, nginx, postgresql active),
# backup age (newest database dump under 26 hours old).
# Rules: 2 failing runs in a row -> one alert; still failing -> one reminder per hour; recovery -> one message.
# Alerts: Telegram (TELEGRAM_BOT_TOKEN + ADMIN_TELEGRAM_CHAT_ID) and/or e-mail (SMTP_* + ADMIN_EMAILS), read from
# the API .env (never printed). If neither is set, it only writes to the log.
# Messages contain no user data, no e-mail addresses and no tokens.
#
# Note: health-check.sh (every 5 minutes, as the hirely user) also watches disk and backups. You may get two
# messages for the same problem. Keep both, or remove one of the two cron jobs.
set -uo pipefail

APP=/srv/hirely
ENV_FILE="$APP/api/.env"
STATE_DIR=/var/lib/hirely-server-check
STATE="$STATE_DIR/state"
LOG=/var/log/hirely/server-check.log
mkdir -p "$STATE_DIR" /var/log/hirely
chmod 700 "$STATE_DIR"
[ "$(id -u)" -eq 0 ] || { echo "Run as root." >&2; exit 1; }

# Exclusive run: a slow run never overlaps the next one
exec 9>"$STATE_DIR/lock"
flock -n 9 || exit 0

now() { date -Is; }
NOW=$(date +%s)
getenv() { grep -m1 "^$1=" "$ENV_FILE" 2>/dev/null | cut -d= -f2- | tr -d '"\r' | sed 's/^ *//;s/ *$//'; }

# Plain text only: no quotes, backslashes or new lines (they would break the Telegram config format)
clean() { printf '%s' "$1" | tr -d '\r\n' | tr '"\\' "''"; }

# notify MESSAGE -> 0 sent, 1 a channel failed, 2 no channel configured (logged only)
notify() {
  local msg tok chat host port user pass from to tried=0 sent=0 tmp
  msg=$(clean "$1")
  tok=$(getenv TELEGRAM_BOT_TOKEN); chat=$(getenv ADMIN_TELEGRAM_CHAT_ID)
  if [ -n "$tok" ] && [ -n "$chat" ]; then
    tried=1
    if { printf 'url = "https://api.telegram.org/bot%s/sendMessage"\n' "$tok"
         printf 'data-urlencode = "chat_id=%s"\n' "$chat"
         printf 'data-urlencode = "text=%s"\n' "$msg"; } | curl -sS --max-time 15 --config - >/dev/null 2>&1; then
      sent=1
    else
      echo "$(now) telegram alert could not be sent" >> "$LOG"
    fi
  fi
  host=$(getenv SMTP_HOST); port=$(getenv SMTP_PORT); port=${port:-587}
  user=$(getenv SMTP_USER); pass=$(getenv SMTP_PASS)
  from=$(getenv MAIL_FROM); from=${from##*<}; from=${from%%>*}
  to=$(getenv ADMIN_EMAILS); to=${to%%,*}
  if [ -n "$host" ] && [ -n "$from" ] && [ -n "$to" ]; then
    tried=1
    tmp=$(mktemp)
    printf 'From: %s\r\nTo: %s\r\nSubject: Get Me Deployed server alert\r\nDate: %s\r\n\r\n%s\r\n' \
      "$from" "$to" "$(date -R)" "$msg" > "$tmp"
    local esc_user esc_pass
    esc_user=${user//\\/\\\\}; esc_user=${esc_user//\"/\\\"}
    esc_pass=${pass//\\/\\\\}; esc_pass=${esc_pass//\"/\\\"}
    if [ "$port" = 465 ]; then url="smtps://$host:465"; ssl=""; else url="smtp://$host:$port"; ssl="--ssl-reqd"; fi
    if { printf 'user = "%s:%s"\n' "$esc_user" "$esc_pass"; } | curl -sS --max-time 30 $ssl \
        --url "$url" --mail-from "$from" --mail-rcpt "$to" --upload-file "$tmp" --config - >/dev/null 2>&1; then
      sent=1
    else
      echo "$(now) e-mail alert could not be sent" >> "$LOG"
    fi
    rm -f "$tmp"
  fi
  if [ "$tried" -eq 0 ]; then
    echo "$(now) MESSAGE (no channel configured, logged only): $msg" >> "$LOG"
    return 2
  fi
  [ "$sent" -eq 1 ] && return 0
  return 1
}

# ---- checks
problems=()
used=$(df -P / | awk 'NR==2 {gsub("%","",$5); print $5}')
[ "${used:-0}" -ge 90 ] && problems+=("root disk is ${used}% full")

total_kb=$(awk '/^MemTotal:/ {print $2}' /proc/meminfo)
avail_kb=$(awk '/^MemAvailable:/ {print $2}' /proc/meminfo)
if [ -n "${total_kb:-}" ] && [ "$(( avail_kb * 100 / total_kb ))" -lt 10 ]; then
  problems+=("memory is low: less than 10% available")
fi

for svc in hirely-api nginx postgresql; do
  systemctl is-active --quiet "$svc" || problems+=("service $svc is not active")
done

newest_dump=$(ls -1t /var/backups/hirely/hirely-*.sql.gz 2>/dev/null | head -n 1 || true)
if [ -z "$newest_dump" ]; then
  problems+=("no database backup found")
elif [ $(( NOW - $(stat -c %Y "$newest_dump") )) -gt $((26 * 3600)) ]; then
  problems+=("newest database backup is older than 26 hours")
fi

# ---- state machine (same rules as the outside watchdog)
state=ok; streak=0; alerted=no; last=0
if [ -f "$STATE" ]; then read -r state streak alerted last < "$STATE" || true; fi
streak=${streak:-0}; last=${last:-0}

if [ ${#problems[@]} -gt 0 ]; then
  msg=$(printf '%s; ' "${problems[@]}"); msg=${msg%; }
  echo "$(now) FAIL $msg" >> "$LOG"
  streak=$((streak + 1)); state=down
  if [ "$streak" -ge 2 ]; then
    if [ "$alerted" = no ]; then
      notify "Get Me Deployed server: $msg (checked $(date -u +%H:%M) UTC)"; r=$?
      if [ $r -ne 1 ]; then alerted=yes; last=$NOW; fi
    elif [ $(( NOW - last )) -ge 3600 ]; then
      notify "Get Me Deployed server still has a problem: $msg"; r=$?
      if [ $r -ne 1 ]; then last=$NOW; fi
    fi
  fi
else
  if [ "$alerted" = yes ]; then
    notify "Get Me Deployed server is back to normal (checked $(date -u +%H:%M) UTC)"; r=$?
    if [ $r -ne 1 ]; then alerted=no; echo "$(now) RECOVERED" >> "$LOG"; fi
  fi
  state=ok; streak=0; last=0
  [ "$alerted" = no ] && echo "ok 0 no 0" > "$STATE.tmp" && mv "$STATE.tmp" "$STATE"
fi
[ ${#problems[@]} -gt 0 ] && printf '%s %s %s %s\n' "$state" "$streak" "$alerted" "$last" > "$STATE.tmp" && mv "$STATE.tmp" "$STATE"

# keep the log small
if [ "$(wc -l < "$LOG" 2>/dev/null || echo 0)" -gt 2000 ]; then tail -n 2000 "$LOG" > "$LOG.tmp" && mv "$LOG.tmp" "$LOG"; fi
exit 0
