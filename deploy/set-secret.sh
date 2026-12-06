#!/usr/bin/env bash
# Put one secret (a payment key, token or password) into the live server settings, typed by you.
# The value is not shown on screen, not saved in shell history and not written to any file on this computer.
#   bash deploy/set-secret.sh RAZORPAY_KEY_SECRET
set -euo pipefail

NAME=${1:-}
[[ "$NAME" =~ ^[A-Z][A-Z0-9_]+$ ]] || { echo "Usage: bash deploy/set-secret.sh SETTING_NAME" >&2; exit 1; }
SERVER=${SERVER:-}
[ -n "$SERVER" ] || { echo "Set SERVER to user@host of the server first (there is no default)." >&2; exit 1; }
KEY=${SSH_KEY:-$HOME/.ssh/ssh-key.key}

read -r -s -p "Paste the value for $NAME and press Enter (it stays hidden): " VALUE
echo
[ -n "$VALUE" ] || { echo "Nothing entered. Nothing changed." >&2; exit 1; }

# The value travels over SSH on standard input, so it never appears in a process list.
printf '%s\n' "$VALUE" | ssh -i "$KEY" "$SERVER" "sudo python3 -c '
import sys
name, path = sys.argv[1], \"/srv/hirely/api/.env\"
value = sys.stdin.readline().rstrip(\"\\n\")
lines = [l for l in open(path).read().splitlines() if not l.startswith(name + \"=\")]
open(path, \"w\").write(\"\\n\".join(lines + [name + \"=\" + value]) + \"\\n\")
' $NAME && sudo systemctl restart hirely-api && echo 'Saved, and Hirely was restarted.'"
