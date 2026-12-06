#!/usr/bin/env bash
# Connect your Telegram bot. You paste the bot token once; it stays hidden, is not saved on this computer
# and does not show in any process list. The webhook secret is generated on the server.
#   bash deploy/set-telegram.sh getmedeployedbot
set -euo pipefail

BOT=${1:-}
[[ "$BOT" =~ ^[A-Za-z0-9_]{5,32}$ ]] || { echo "Usage: bash deploy/set-telegram.sh your_bot_username" >&2; exit 1; }
SERVER=${SERVER:-}
[ -n "$SERVER" ] || { echo "Set SERVER to user@host of the server first (there is no default)." >&2; exit 1; }
KEY=${SSH_KEY:-$HOME/.ssh/ssh-key.key}

read -r -s -p "Paste the bot token from BotFather and press Enter (it stays hidden): " TOKEN
echo
[[ "$TOKEN" =~ ^[0-9]+:[A-Za-z0-9_-]{30,}$ ]] || { echo "That does not look like a bot token. Nothing changed." >&2; exit 1; }

printf '%s\n' "$TOKEN" | ssh -i "$KEY" "$SERVER" "sudo python3 -c '
import sys, secrets
bot, path = sys.argv[1], \"/srv/hirely/api/.env\"
new = {\"TELEGRAM_BOT_TOKEN\": sys.stdin.readline().strip(), \"TELEGRAM_BOT_USERNAME\": bot, \"TELEGRAM_WEBHOOK_SECRET\": secrets.token_hex(24)}
lines = [l for l in open(path).read().splitlines() if l.split(\"=\", 1)[0] not in new]
open(path, \"w\").write(\"\\n\".join(lines + [k + \"=\" + v for k, v in new.items()]) + \"\\n\")
' $BOT && sudo systemctl restart hirely-api && sleep 6 && sudo journalctl -u hirely-api --since '-1 min' --no-pager | grep -i telegram | tail -3"
echo "Done. Open the website, go to Settings, and tap Connect Telegram."
