#!/usr/bin/env bash
# Run on YOUR computer (Git Bash). Stores the alert settings for the OUTSIDE watchdog on the OLD server, in
# ~/.gmd-watchdog.env (chmod 600). Secrets are typed hidden. They travel over SSH on standard input, so they never
# appear on a command line or in a process list, and nothing is saved on this computer.
#
#   TARGET=ubuntu@<old-server-ip> bash deploy/set-alerts.sh
#
# Variables:
#   TARGET   ubuntu@host of the OLD server (required; there is no default)
#   SSH_KEY  your private key file (default ~/.ssh/ramesh_server2)
#
# Leave a question empty to skip that channel. If both channels are skipped, the watchdog only logs.
set -euo pipefail

TARGET="${TARGET:-}"
[ -n "$TARGET" ] || { echo "Set TARGET=ubuntu@<old-server-ip> first (there is no default)." >&2; exit 1; }
KEY="${SSH_KEY:-$HOME/.ssh/ramesh_server2}"

echo "== Telegram (recommended)"
read -r -s -p "Bot token from BotFather (hidden, Enter to skip): " TOKEN; echo
CHAT=""
if [ -n "$TOKEN" ]; then
  [[ "$TOKEN" =~ ^[0-9]+:[A-Za-z0-9_-]{30,}$ ]] || { echo "That does not look like a bot token. Nothing changed." >&2; exit 1; }
  read -r -p "Your chat ID (a number, visible, Enter to skip): " CHAT
  [[ "$CHAT" =~ ^-?[0-9]+$ ]] || { echo "Chat ID must be a number. Nothing changed." >&2; exit 1; }
fi

echo "== E-mail (optional)"
read -r -p "Send e-mail alerts too? (y/N): " WANT_MAIL
SMTP_HOST=""; SMTP_PORT="587"; SMTP_USER=""; SMTP_PASS=""; MAIL_FROM=""; MAIL_TO=""
if [[ "$WANT_MAIL" =~ ^[Yy]$ ]]; then
  read -r -p "SMTP host (for example smtp.example.com): " SMTP_HOST
  read -r -p "SMTP port (587 or 465, Enter for 587): " P; SMTP_PORT="${P:-587}"
  [[ "$SMTP_PORT" =~ ^(587|465|25)$ ]] || { echo "Port must be 587, 465 or 25. Nothing changed." >&2; exit 1; }
  read -r -p "SMTP user (login name): " SMTP_USER
  read -r -s -p "SMTP password (hidden): " SMTP_PASS; echo
  read -r -p "Sender address (for example alerts@yourdomain.in): " MAIL_FROM
  read -r -p "Address that receives the alerts: " MAIL_TO
  [[ "$MAIL_FROM" =~ ^[^[:space:]@]+@[^[:space:]@]+$ && "$MAIL_TO" =~ ^[^[:space:]@]+@[^[:space:]@]+$ ]] || { echo "Both addresses must look like e-mail addresses. Nothing changed." >&2; exit 1; }
  [ -n "$SMTP_HOST" ] || { echo "SMTP host is empty. Nothing changed." >&2; exit 1; }
fi

if [ -z "$TOKEN" ] && [ -z "$SMTP_HOST" ]; then
  echo "No channel chosen: the watchdog will only write to its log. Nothing sent."
fi

# Values must not contain line breaks (they are written one per line)
for v in "$TOKEN" "$CHAT" "$SMTP_HOST" "$SMTP_PORT" "$SMTP_USER" "$SMTP_PASS" "$MAIL_FROM" "$MAIL_TO"; do
  case "$v" in *$'\n'*|*$'\r'*) echo "A value contains a line break. Nothing changed." >&2; exit 1 ;; esac
done

echo "== Saving on $TARGET (chmod 600)"
{
  printf 'TELEGRAM_BOT_TOKEN=%s\n' "$TOKEN"
  printf 'ADMIN_TELEGRAM_CHAT_ID=%s\n' "$CHAT"
  printf 'SMTP_HOST=%s\n' "$SMTP_HOST"
  printf 'SMTP_PORT=%s\n' "$SMTP_PORT"
  printf 'SMTP_USER=%s\n' "$SMTP_USER"
  printf 'SMTP_PASS=%s\n' "$SMTP_PASS"
  printf 'MAIL_FROM=%s\n' "$MAIL_FROM"
  printf 'MAIL_TO=%s\n' "$MAIL_TO"
} | ssh -i "$KEY" -o BatchMode=yes "$TARGET" 'umask 077; cat > ~/.gmd-watchdog.env.tmp && chmod 600 ~/.gmd-watchdog.env.tmp && mv ~/.gmd-watchdog.env.tmp ~/.gmd-watchdog.env && echo "   saved ~/.gmd-watchdog.env (mode $(stat -c %a ~/.gmd-watchdog.env))"'

if [ -n "$TOKEN" ] || [ -n "$SMTP_HOST" ]; then
  echo "== Sending one test message through the configured channels"
  ssh -i "$KEY" -o BatchMode=yes "$TARGET" '~/gmd-watchdog.sh --test'
  echo "If the test did not arrive, check the log on the server: tail ~/gmd-watchdog.log"
fi
unset TOKEN SMTP_PASS
