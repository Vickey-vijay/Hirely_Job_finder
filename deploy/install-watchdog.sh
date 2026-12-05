#!/usr/bin/env bash
# Run on YOUR computer (Git Bash). Installs the outside watchdog on the OLD server, as an ordinary cron job of the
# ubuntu user, every 2 minutes. Only one crontab line (marked "# gmd-watchdog") is added or removed. Other cron
# jobs and other apps on that server are not touched.
#
#   TARGET=ubuntu@<old-server-ip> bash deploy/install-watchdog.sh            install (or update) the watchdog
#   TARGET=ubuntu@<old-server-ip> bash deploy/install-watchdog.sh --remove   remove the cron line only
#
# Variables:
#   TARGET    ubuntu@host of the OLD server (required; there is no default)
#   SSH_KEY   your private key file (default ~/.ssh/ramesh_server2)
#
# Run deploy/set-alerts.sh first so the alert secrets exist (or the watchdog only logs).
set -euo pipefail

TARGET="${TARGET:-}"
[ -n "$TARGET" ] || { echo "Set TARGET=ubuntu@<old-server-ip> first (there is no default)." >&2; exit 1; }
KEY="${SSH_KEY:-$HOME/.ssh/ramesh_server2}"
HERE="$(cd "$(dirname "$0")" && pwd)"
SCRIPT="$HERE/watchdog.sh"
MARK="# gmd-watchdog"
SSH=(ssh -i "$KEY" -o BatchMode=yes "$TARGET")

[ -f "$SCRIPT" ] || { echo "Missing $SCRIPT" >&2; exit 1; }

echo "== Connecting to $TARGET"
"${SSH[@]}" 'echo "   connected as $(whoami) on $(hostname)"'

if [ "${1:-}" = "--remove" ]; then
  "${SSH[@]}" "set -e; tmp=\$(mktemp); (crontab -l 2>/dev/null || true) | grep -v 'gmd-watchdog' > \"\$tmp\" || true; crontab \"\$tmp\"; rm -f \"\$tmp\"; echo '   cron line removed (other jobs kept)'"
  echo "Done. The script and ~/.gmd-watchdog.env are still on the server; delete them by hand if you no longer need them."
  exit 0
fi

echo "== Uploading the watchdog script (LF line endings, mode 700)"
# CR characters are removed so the script runs on Linux even if this copy has Windows line endings
tr -d '\r' < "$SCRIPT" | "${SSH[@]}" 'cat > ~/gmd-watchdog.sh.new && chmod 700 ~/gmd-watchdog.sh.new && mv ~/gmd-watchdog.sh.new ~/gmd-watchdog.sh && bash -n ~/gmd-watchdog.sh && echo "   script in place, syntax OK"'

echo "== Installing the cron line (every 2 minutes)"
"${SSH[@]}" "set -e; tmp=\$(mktemp); (crontab -l 2>/dev/null || true) | grep -v 'gmd-watchdog' > \"\$tmp\" || true; echo \"*/2 * * * * \$HOME/gmd-watchdog.sh >/dev/null 2>&1 $MARK\" >> \"\$tmp\"; crontab \"\$tmp\"; rm -f \"\$tmp\"; echo \"   cron entries now: \$(crontab -l | grep -c gmd-watchdog) (expected 1)\""

echo "== Checking the alert settings file on the server"
"${SSH[@]}" 'if [ -f ~/.gmd-watchdog.env ]; then echo "   ~/.gmd-watchdog.env present, mode $(stat -c %a ~/.gmd-watchdog.env)"; else echo "   ~/.gmd-watchdog.env MISSING: the watchdog will only log. Run deploy/set-alerts.sh."; fi'

echo "== One run now (writes to ~/gmd-watchdog.log, sends nothing unless the site is down)"
"${SSH[@]}" '~/gmd-watchdog.sh; echo "   last log lines:"; tail -n 3 ~/gmd-watchdog.log 2>/dev/null | sed "s/^/   /" || echo "   (no log yet: the site answered, nothing to report)"'

echo "Done. Test the alert channel with:  TARGET=$TARGET bash deploy/set-alerts.sh   (it sends a test message at the end)"
