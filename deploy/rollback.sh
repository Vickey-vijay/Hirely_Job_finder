#!/usr/bin/env bash
# Put the previous release back (one step back). Runs ON THE SERVER as root. Installed to /srv/hirely/rollback.sh by setup-server.sh.
#
#   sudo /srv/hirely/rollback.sh           dry run: shows what would change, changes nothing
#   sudo /srv/hirely/rollback.sh --yes     swaps the current and previous release, restarts the API, checks its health
#
# Running it again swaps back (roll forward). push.sh calls it with --auto when a new release fails its health check.
# Database migrations are NOT reversed here. Only code and the built website go back. See docs/OPERATIONS.md, section 5.
set -euo pipefail

APP=/srv/hirely
PREV="$APP/previous"
SWAP="$APP/.swap"
ITEMS=(api/dist api/migrations api/seed api/package.json api/package-lock.json api/node_modules web/dist)
MODE="${1:-dry-run}"

if [ "$(id -u)" -ne 0 ]; then echo "Run with sudo." >&2; exit 1; fi
if [ ! -d "$PREV/api/dist" ] || [ ! -d "$PREV/web/dist" ]; then
  echo "No previous release is kept in $PREV. Nothing to roll back to." >&2
  exit 1
fi

if [ "$MODE" != "--yes" ] && [ "$MODE" != "--auto" ]; then
  echo "DRY RUN. Nothing changed."
  echo "Current release: $(ls "$APP/api/dist" >/dev/null 2>&1 && echo present || echo missing)"
  echo "Previous release kept in $PREV: will be swapped with the current one."
  echo "To do it:  sudo $APP/rollback.sh --yes"
  exit 0
fi

echo "== Swapping releases"
mkdir -p "$SWAP/api" "$SWAP/web"
for p in "${ITEMS[@]}"; do
  if [ -e "$APP/$p" ]; then mv "$APP/$p" "$SWAP/$p"; fi
done
for p in "${ITEMS[@]}"; do
  if [ -e "$PREV/$p" ]; then mv "$PREV/$p" "$APP/$p"; fi
done
for p in "${ITEMS[@]}"; do
  if [ -e "$SWAP/$p" ]; then mv "$SWAP/$p" "$PREV/$p"; fi
done
rm -rf "$SWAP"
chown -R hirely:hirely "$APP"

if [ ! -d "$APP/api/node_modules" ]; then
  echo "== Previous release had no node_modules, reinstalling production packages"
  (cd "$APP/api" && sudo -u hirely env HOME="$APP" npm ci --omit=dev --no-audit --no-fund --loglevel=error)
fi

echo "== Restarting the API"
systemctl restart hirely-api
PORT=$(grep '^PORT=' "$APP/api/.env" | tail -n 1 | cut -d= -f2- | tr -d '"\r ' || true)
PORT=${PORT:-4100}
for i in 1 2 3 4 5 6 7 8 9 10; do
  sleep 2
  if curl -fsS --max-time 5 "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1; then
    echo "Rolled back. API healthy on 127.0.0.1:$PORT. Running the previous release."
    exit 0
  fi
done
echo "Rolled back the files, but the API does not answer yet. Check: sudo journalctl -u hirely-api -n 100" >&2
exit 2
