#!/usr/bin/env bash
# Connect the Hostinger mailbox. You type only the mailbox password; it stays hidden, is not saved on this
# computer and does not show in any process list.
#   bash deploy/set-mail.sh
set -euo pipefail

SERVER=${SERVER:-root@187.77.159.77}
KEY=${SSH_KEY:-$HOME/.ssh/ramesh_server2}
MAILBOX=${MAILBOX:-support@getmedeployed.in}

read -r -s -p "Password of $MAILBOX (it stays hidden), then Enter: " PASS
echo
[ -n "$PASS" ] || { echo "Nothing entered. Nothing changed." >&2; exit 1; }

printf '%s\n' "$PASS" | ssh -i "$KEY" "$SERVER" "python3 -c '
import sys, smtplib, shlex
box = sys.argv[1]
pw = sys.stdin.readline().rstrip(\"\\n\")
try:
    with smtplib.SMTP_SSL(\"smtp.hostinger.com\", 465, timeout=25) as s:
        s.login(box, pw)
except Exception as e:
    print(\"The mail server refused the sign-in. Check the password. Nothing changed. (\" + type(e).__name__ + \")\")
    sys.exit(1)
path = \"/srv/hirely/api/.env\"
quoted = \"\\\"\" + pw.replace(\"\\\\\", \"\\\\\\\\\").replace(\"\\\"\", \"\\\\\\\"\") + \"\\\"\"
new = {\"SMTP_HOST\": \"smtp.hostinger.com\", \"SMTP_PORT\": \"465\", \"SMTP_USER\": box, \"SMTP_PASS\": quoted,
       \"MAIL_FROM\": \"\\\"Get Me Deployed <\" + box + \">\\\"\"}
lines = [l for l in open(path).read().splitlines() if l.split(\"=\", 1)[0] not in new]
open(path, \"w\").write(\"\\n\".join(lines + [k + \"=\" + v for k, v in new.items()]) + \"\\n\")
print(\"Password accepted and saved.\")
' $MAILBOX && systemctl restart hirely-api && sleep 6 && curl -fsS http://127.0.0.1:4100/api/health && echo && journalctl -u hirely-api --since '-1 min' --no-pager | grep -o 'email: [a-z]*' | tail -1"
echo "If it says 'email: on', open the website and use 'Email me a code' to send yourself a test."
