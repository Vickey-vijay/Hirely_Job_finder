#!/usr/bin/env bash
# Outside watchdog for Get Me Deployed. Runs on the OLD server as an ordinary cron job of the ubuntu user,
# every 2 minutes. It only reads the public site; it changes nothing else on that server.
#
# Checks each run:
#   1. https://getmedeployed.in/api/health answers HTTP 200 with {"ok":true}
#   2. the TLS certificate of that host has more than CERT_WARN_DAYS days left
# Rules:
#   - 2 failing runs in a row -> ONE alert
#   - still failing -> one reminder per hour (never more often)
#   - back to normal -> ONE recovery message
# Alerts: Telegram (TELEGRAM_BOT_TOKEN + ADMIN_TELEGRAM_CHAT_ID) and/or SMTP e-mail, read from ~/.gmd-watchdog.env
# (must be chmod 600). If neither is set, the watchdog only writes to its log.
# Messages contain no tokens and no passwords.
#
#   ~/gmd-watchdog.sh            normal run (cron)
#   ~/gmd-watchdog.sh --test     sends one test message to the configured channels; changes no state
#
# Overrides (for testing only): WATCH_URL, WATCH_CERT_CHECK=0, WATCH_NOW (epoch seconds), WATCH_ENV,
# STATE_DIR, WATCH_LOG, CERT_WARN_DAYS.
set -uo pipefail

URL="${WATCH_URL:-https://getmedeployed.in/api/health}"
HOST="$(printf '%s' "$URL" | sed -E 's#^[a-z]+://([^/:]+).*#\1#')"
CERT_WARN_DAYS="${CERT_WARN_DAYS:-14}"
CERT_CHECK="${WATCH_CERT_CHECK:-1}"
ENV_FILE="${WATCH_ENV:-$HOME/.gmd-watchdog.env}"
STATE_DIR="${STATE_DIR:-$HOME/.gmd-watchdog}"
STATE="$STATE_DIR/state"
LOG="${WATCH_LOG:-$HOME/gmd-watchdog.log}"
NOW="${WATCH_NOW:-$(date +%s)}"
TEST=0
[ "${1:-}" = "--test" ] && TEST=1

mkdir -p "$STATE_DIR" && chmod 700 "$STATE_DIR"
now_iso() { date -Is; }
log() { printf '%s %s\n' "$(now_iso)" "$*" >> "$LOG"; }

# One exclusive run at a time (flock is not on every system; skip the lock where it is missing)
if command -v flock >/dev/null 2>&1; then
  exec 9>"$STATE_DIR/lock"
  flock -n 9 || exit 0
fi

# ---- settings from the env file, read without printing. The file must be private (600).
getenv() { grep -m1 "^$1=" "$ENV_FILE" 2>/dev/null | cut -d= -f2- | tr -d '"\r' | sed 's/^ *//;s/ *$//'; }
ENV_USABLE=1
if [ -f "$ENV_FILE" ]; then
  mode=$(stat -c %a "$ENV_FILE" 2>/dev/null || echo "?")
  if [ "$mode" != "600" ] && [ "${WATCH_ALLOW_ANY_MODE:-0}" != "1" ]; then
    log "WARN $ENV_FILE has mode $mode, expected 600. Alerts disabled until fixed: chmod 600 $ENV_FILE"
    ENV_USABLE=0
  fi
fi

# Plain text only: quotes, backslashes and new lines are removed (they would break the Telegram config format)
clean() { printf '%s' "$1" | tr -d '\r\n' | tr '"\\' "''"; }

# Escape a value for a curl config line
cfg_escape() { local s=${1//\\/\\\\}; s=${s//\"/\\\"}; printf '%s' "$s"; }

# notify MESSAGE -> 0 sent to at least one channel, 1 a configured channel failed, 2 no channel configured
notify() {
  local msg tok chat host port user pass from to tried=0 sent=0 tmp url
  msg="$(clean "$1")"
  if [ "$ENV_USABLE" -ne 1 ]; then return 2; fi

  tok="$(getenv TELEGRAM_BOT_TOKEN)"; chat="$(getenv ADMIN_TELEGRAM_CHAT_ID)"
  if [ -n "$tok" ] && [ -n "$chat" ]; then
    tried=1
    # The URL (it contains the bot token) and the text go through stdin, not the command line
    if { printf 'url = "https://api.telegram.org/bot%s/sendMessage"\n' "$tok"
         printf 'data-urlencode = "chat_id=%s"\n' "$chat"
         printf 'data-urlencode = "text=%s"\n' "$msg"; } | curl -sS --max-time 15 --config - >/dev/null 2>&1; then
      sent=1
    else
      log "telegram alert could not be sent"
    fi
  fi

  host="$(getenv SMTP_HOST)"; port="$(getenv SMTP_PORT)"; port="${port:-587}"
  user="$(getenv SMTP_USER)"; pass="$(getenv SMTP_PASS)"
  from="$(getenv MAIL_FROM)"; from="${from##*<}"; from="${from%%>*}"
  to="$(getenv MAIL_TO)"
  if [ -n "$host" ] && [ -n "$from" ] && [ -n "$to" ]; then
    tried=1
    tmp="$(mktemp)"
    printf 'From: %s\r\nTo: %s\r\nSubject: Get Me Deployed watchdog\r\nDate: %s\r\n\r\n%s\r\n' \
      "$from" "$to" "$(date -R)" "$msg" > "$tmp"
    if [ "$port" = "465" ]; then url="smtps://$host:465"; ssl=""; else url="smtp://$host:$port"; ssl="--ssl-reqd"; fi
    # user and password go through stdin (curl config), never on the command line
    if { printf 'user = "%s:%s"\n' "$(cfg_escape "$user")" "$(cfg_escape "$pass")"; } | \
       curl -sS --max-time 30 $ssl --url "$url" --mail-from "$from" --mail-rcpt "$to" \
            --upload-file "$tmp" --config - >/dev/null 2>&1; then
      sent=1
    else
      log "e-mail alert could not be sent"
    fi
    rm -f "$tmp"
  fi

  if [ "$tried" -eq 0 ]; then
    log "MESSAGE (no alert channel configured, logged only): $msg"
    return 2
  fi
  [ "$sent" -eq 1 ] && return 0
  return 1
}

# ---- test message
if [ "$TEST" -eq 1 ]; then
  notify "Get Me Deployed watchdog test message from $(hostname). Alerts work."
  r=$?
  case $r in
    0) echo "Test message sent." ;;
    1) echo "A channel failed. See $LOG" ;;
    2) echo "No alert channel configured in $ENV_FILE (log only)." ;;
  esac
  exit 0
fi

# ---- the checks
problems=()
body_file="$(mktemp)"
code="$(curl -sS -o "$body_file" -w '%{http_code}' --max-time 10 "$URL" 2>/dev/null)" || true
code="${code:-000}"
if [ "$code" != "200" ]; then
  problems+=("site health check failed (HTTP $code)")
elif ! grep -Eq '"ok"[[:space:]]*:[[:space:]]*true' "$body_file"; then
  problems+=("site health check answered 200 but not ok")
fi
rm -f "$body_file"

if [ "$CERT_CHECK" = "1" ] && [[ "$URL" == https://* ]]; then
  end_str="$(timeout 10 openssl s_client -servername "$HOST" -connect "$HOST:443" </dev/null 2>/dev/null \
            | openssl x509 -noout -enddate 2>/dev/null | cut -d= -f2-)"
  end_ts="$(date -d "$end_str" +%s 2>/dev/null || true)"
  if [ -z "$end_ts" ]; then
    problems+=("could not read the TLS certificate of $HOST")
  else
    days=$(( (end_ts - NOW) / 86400 ))
    if [ "$days" -lt "$CERT_WARN_DAYS" ]; then
      problems+=("TLS certificate expires in $days days")
    fi
  fi
fi

# ---- state
state=ok; streak=0; alerted=no; last=0
if [ -f "$STATE" ]; then read -r state streak alerted last < "$STATE" || true; fi
streak=${streak:-0}; last=${last:-0}

write_state() { printf '%s %s %s %s\n' "$1" "$2" "$3" "$4" > "$STATE.tmp" && mv "$STATE.tmp" "$STATE"; }

if [ ${#problems[@]} -gt 0 ]; then
  msg="$(printf '%s; ' "${problems[@]}")"; msg="${msg%; }"
  streak=$((streak + 1))
  log "FAIL (run $streak in a row): $msg"
  if [ "$streak" -ge 2 ]; then
    if [ "$alerted" = "no" ]; then
      notify "Get Me Deployed is DOWN or unhealthy: $msg (detected $(date -u +%H:%M) UTC)"; r=$?
      if [ "$r" -ne 1 ]; then alerted=yes; last=$NOW; fi
    elif [ $(( NOW - last )) -ge 3600 ]; then
      notify "Get Me Deployed is still unhealthy: $msg ($(date -u +%H:%M) UTC)"; r=$?
      if [ "$r" -ne 1 ]; then last=$NOW; fi
    fi
  fi
  write_state down "$streak" "$alerted" "$last"
else
  if [ "$alerted" = "yes" ]; then
    notify "Get Me Deployed is back up (checked $(date -u +%H:%M) UTC)"; r=$?
    if [ "$r" -ne 1 ]; then
      alerted=no
      log "RECOVERED"
    fi
  fi
  if [ "$alerted" = "no" ]; then
    write_state ok 0 no 0
  else
    # the recovery message could not be sent: keep trying on the next run
    write_state ok 0 yes 0
  fi
fi

# keep the log small
if [ "$(wc -l < "$LOG" 2>/dev/null || echo 0)" -gt 2000 ]; then
  tail -n 2000 "$LOG" > "$LOG.tmp" && mv "$LOG.tmp" "$LOG"
fi
exit 0
