#!/usr/bin/env bash
# Build on your computer and put the new version live. Run from the repo root in Git Bash:
#   bash deploy/push.sh
#
# Settings (environment variables; the defaults are the current server, so plain "bash deploy/push.sh" still works):
#   SERVER    user@host of the server          (also accepted: HIRELY_SERVER)
#   SSH_KEY   path to the private key file     (also accepted: HIRELY_KEY)
#   APP_PORT  localhost port the API listens on (default 4100; must match the server's .env PORT)
#   DOMAIN    optional. If set, the public https://DOMAIN/api/health is checked after the push.
#
# Safety:
#   - Tests and builds before anything is uploaded.
#   - The previous release is kept on the server in /srv/hirely/previous (one step back).
#   - If the new API does not answer its health check after the restart, the previous release is put back
#     automatically. Database migrations are NOT reversed by a rollback: see docs/OPERATIONS.md.
set -euo pipefail

SERVER="${SERVER:-${HIRELY_SERVER:-}}"
# No default server on purpose: a default could point a deploy at the wrong (or a live) machine.
[ -n "$SERVER" ] || { echo "Set SERVER (or HIRELY_SERVER) to user@host of the server you are deploying to." >&2; exit 1; }
KEY="${SSH_KEY:-${HIRELY_KEY:-$HOME/.ssh/ssh-key.key}}"
APP_PORT="${APP_PORT:-4100}"
DOMAIN="${DOMAIN:-}"
[[ "$APP_PORT" =~ ^[0-9]+$ ]] || { echo "APP_PORT must be a number." >&2; exit 1; }

echo "== Test and build"
(cd api && npm test >/dev/null && npm run build)
(cd web && npm run build)

echo "== Upload to $SERVER"
tar czf hirely-release.tgz api/dist api/migrations api/seed api/package.json api/package-lock.json web/dist deploy
scp -q -i "$KEY" hirely-release.tgz "$SERVER:/tmp/hirely-release.tgz"
rm -f hirely-release.tgz

echo "== Install on the server"
ssh -o BatchMode=yes -i "$KEY" "$SERVER" "APP_PORT='$APP_PORT' DOMAIN='$DOMAIN' bash -s" <<'REMOTE'
set -e
rm -rf /tmp/hirely-release && mkdir /tmp/hirely-release && tar xzf /tmp/hirely-release.tgz -C /tmp/hirely-release
cd /tmp/hirely-release

# Keep the current release as "previous" (one step back), so a bad push can be undone with deploy/rollback.sh.
sudo rm -rf /srv/hirely/previous && sudo mkdir -p /srv/hirely/previous/api /srv/hirely/previous/web
if [ -d /srv/hirely/api/dist ]; then
  sudo cp -a /srv/hirely/api/dist /srv/hirely/api/migrations /srv/hirely/api/seed /srv/hirely/api/package.json /srv/hirely/api/package-lock.json /srv/hirely/previous/api/ 2>/dev/null || true
  [ -d /srv/hirely/api/node_modules ] && sudo cp -a /srv/hirely/api/node_modules /srv/hirely/previous/api/ || true
  [ -d /srv/hirely/web/dist ] && sudo cp -a /srv/hirely/web/dist /srv/hirely/previous/web/ || true
fi

sudo rm -rf /srv/hirely/api/dist /srv/hirely/api/migrations /srv/hirely/api/seed /srv/hirely/web/dist
sudo cp -r api/dist api/migrations api/seed api/package.json api/package-lock.json /srv/hirely/api/
sudo cp -r web/dist /srv/hirely/web/dist
sudo cp deploy/backup.sh deploy/health-check.sh deploy/restore-test.sh deploy/rollback.sh /srv/hirely/ 2>/dev/null || true
sudo chown -R hirely:hirely /srv/hirely
sudo chmod 755 /srv/hirely /srv/hirely/api /srv/hirely/web
sudo chmod -R a+rX /srv/hirely/web/dist
cd /srv/hirely/api && sudo -u hirely env HOME=/srv/hirely npm ci --omit=dev --no-audit --no-fund --loglevel=error

sudo systemctl restart hirely-api
healthy=no
for i in 1 2 3 4 5 6 7 8 9 10; do
  sleep 2
  if curl -fsS --max-time 5 "http://127.0.0.1:$APP_PORT/api/health" >/dev/null 2>&1; then healthy=yes; break; fi
done
if [ "$healthy" = yes ]; then
  echo "API healthy on 127.0.0.1:$APP_PORT"
else
  echo "NEW RELEASE FAILED ITS HEALTH CHECK. Putting the previous release back." >&2
  sudo /srv/hirely/rollback.sh --auto || true
  rm -rf /tmp/hirely-release /tmp/hirely-release.tgz
  exit 3
fi
rm -rf /tmp/hirely-release /tmp/hirely-release.tgz
REMOTE

if [ -n "$DOMAIN" ]; then
  echo "== Public check"
  curl -fsS --max-time 10 "https://$DOMAIN/api/health" >/dev/null && echo "https://$DOMAIN/api/health answers" || echo "WARNING: public check failed. Check nginx and DNS." >&2
fi
echo "Live."
