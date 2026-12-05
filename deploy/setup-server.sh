#!/usr/bin/env bash
# ONE-TIME server setup for Get Me Deployed on Debian/Ubuntu. Safe to run again: it skips what already exists.
#
# Usage on the server (domain may come from the argument or from the DOMAIN variable):
#   sudo bash setup-server.sh hirely.example.tech
#   sudo DOMAIN=hirely.example.cloud APP_PORT=4200 bash setup-server.sh
#
# Variables (all optional except DOMAIN):
#   DOMAIN    public host name, e.g. getmedeployed.tech            (argument 1 wins if both are given)
#   APP_PORT  localhost port for the Node API, default 4100. Refused if another program already listens on it.
#   OWNER_EMAILS  optional, written to ADMIN_EMAILS on a fresh .env only (you can also edit .env later)
#
# What it does: installs PostgreSQL (small-memory settings), creates the database and a "hirely" system user,
# writes /srv/hirely/api/.env (fresh install only), installs the systemd service, the nginx site, a 1 GB swap
# file if the VM has none, journald and log size limits, the nightly backup, and the health check.
# It never edits other sites: nginx gets only its own site file, and an existing PostgreSQL config is left alone.
set -euo pipefail
umask 077 # the .env (database password, JWT secret) is created owner-only, never world-readable even for a moment

DOMAIN="${1:-${DOMAIN:-}}"
DOMAIN="${DOMAIN:?usage: sudo bash setup-server.sh <domain>   (or set DOMAIN=...)}"
APP_PORT="${APP_PORT:-4100}"
OWNER_EMAILS="${OWNER_EMAILS:-}"
HERE="$(cd "$(dirname "$0")" && pwd)"

[[ "$DOMAIN" =~ ^[a-z0-9.-]+\.[a-z]{2,}$ ]] || { echo "DOMAIN '$DOMAIN' does not look like a host name." >&2; exit 1; }
[[ "$APP_PORT" =~ ^[0-9]+$ ]] && [ "$APP_PORT" -ge 1024 ] && [ "$APP_PORT" -le 65535 ] || { echo "APP_PORT must be 1024-65535." >&2; exit 1; }

# Port check: refuse to start on a port that another program is using (the existing hirely service is fine).
if ss -ltn "sport = :$APP_PORT" 2>/dev/null | grep -q LISTEN; then
  if ! systemctl is-active --quiet hirely-api 2>/dev/null; then
    echo "Port $APP_PORT is already in use by another program. Pick another APP_PORT. Nothing changed." >&2
    exit 1
  fi
fi

echo "== PostgreSQL"
if ! command -v psql >/dev/null; then
  DEBIAN_FRONTEND=noninteractive apt-get update -qq
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq postgresql
fi
PGVER=$(ls /etc/postgresql | sort -n | tail -1)
PGCONF="/etc/postgresql/$PGVER/main/conf.d/hirely-small.conf"
if [ ! -f "$PGCONF" ]; then
  # Only written once. Other databases on this server keep their settings.
  cat > "$PGCONF" <<CONF
# Small-memory settings for a 1 GB server shared with other apps. Raise shared_buffers to 128MB on 2 GB+.
listen_addresses = 'localhost'
max_connections = 20
shared_buffers = 32MB
work_mem = 2MB
maintenance_work_mem = 32MB
effective_cache_size = 128MB
wal_buffers = 1MB
max_wal_size = 256MB
CONF
  chmod 644 "$PGCONF" # the postgres user must be able to read it (umask 077 above)
  systemctl restart postgresql
fi
chmod 644 "$PGCONF"
pg_lsclusters -h | grep -q online || systemctl restart postgresql

echo "== Swap (only if the VM has none; helps a 1 GB machine survive short spikes)"
if [ -z "$(swapon --noheadings --show 2>/dev/null)" ] && [ ! -f /swapfile ]; then
  fallocate -l 1G /swapfile && chmod 600 /swapfile && mkswap -q /swapfile && swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  echo "   1 GB swap file created"
else
  echo "   swap already present, left as it is"
fi

echo "== Log size limits (journald keeps at most 200 MB)"
mkdir -p /etc/systemd/journald.conf.d
cat > /etc/systemd/journald.conf.d/hirely.conf <<'JCONF'
[Journal]
SystemMaxUse=200M
JCONF
systemctl restart systemd-journald

echo "== App user and folders"
id hirely >/dev/null 2>&1 || useradd --system --home /srv/hirely --shell /usr/sbin/nologin hirely
mkdir -p /srv/hirely/api /srv/hirely/web/dist /srv/hirely/previous /var/backups/hirely /var/log/hirely
chown -R hirely:hirely /srv/hirely /var/log/hirely
# nginx (another user) serves the website from here; the .env stays 600.
chmod 755 /srv/hirely /srv/hirely/api /srv/hirely/web /srv/hirely/web/dist
# Backups hold every customer's data: only the hirely user (who runs the nightly backup) may read them.
chown hirely:hirely /var/backups/hirely
chmod 700 /var/backups/hirely
find /var/backups/hirely -type f -exec chmod 600 {} + 2>/dev/null || true

echo "== Database and .env"
if [ ! -f /srv/hirely/api/.env ]; then
  DBPASS=$(openssl rand -hex 24)
  # The SQL goes in on standard input (a heredoc), so the password never shows on a command line or in ps.
  if sudo -u postgres psql -tAc "select 1 from pg_roles where rolname='hirely'" | grep -q 1; then
    sudo -u postgres psql -q <<SQL
alter role hirely password '$DBPASS'
SQL
  else
    sudo -u postgres psql -q <<SQL
create role hirely login password '$DBPASS'
SQL
  fi
  sudo -u postgres psql -tAc "select 1 from pg_database where datname='hirely'" | grep -q 1 || sudo -u postgres createdb -O hirely hirely
  cat > /srv/hirely/api/.env <<ENV
# Get Me Deployed production settings. After any change:  sudo systemctl restart hirely-api
# Every value that is empty simply leaves that feature off until you fill it in.
NODE_ENV=production
PORT=$APP_PORT
DATABASE_URL=postgres://hirely:$DBPASS@127.0.0.1:5432/hirely
JWT_SECRET=$(openssl rand -hex 48)
APP_URL=https://$DOMAIN
ALLOWED_ORIGINS=https://$DOMAIN

# Your own email(s), comma separated. These accounts see the /admin page. Only these accounts get admin rights.
ADMIN_EMAILS=$OWNER_EMAILS
# Tester accounts (free access for reviewers). Comma separated.
TESTER_EMAILS=

# ---- Sign-in (set at least one) ----
GOOGLE_CLIENT_ID=
SMTP_HOST=
SMTP_PORT=587
SMTP_USER=
SMTP_PASS=
MAIL_FROM="Get Me Deployed <alerts@$DOMAIN>"

# ---- Payments (Razorpay). Keep ALLOW_MOCK_PAYMENTS=false on the live site. When it is true, only the
# ADMIN_EMAILS and TESTER_EMAILS accounts can buy a plan without paying (for testing). Everyone else gets billing off. ----
ALLOW_MOCK_PAYMENTS=false
RAZORPAY_KEY_ID=
RAZORPAY_KEY_SECRET=
RAZORPAY_WEBHOOK_SECRET=
RAZORPAY_PLAN_BASIC=
RAZORPAY_PLAN_PLUS=

# ---- AI (Claude): AI credits for the resume check, tailored resumes, best-jobs pick and team chat ----
ANTHROPIC_API_KEY=
LLM_MODEL=claude-haiku-5-5
AI_USD_INR=90

# ---- Shown on the policy and contact pages ----
BUSINESS_NAME="Get Me Deployed"
CONTACT_EMAIL=
BUSINESS_ADDRESS=
GRIEVANCE_NAME=
SUPPORT_EMAIL=

# ---- Owner alerts (health check). Both empty = no Telegram alerts; the health log still records failures. ----
TELEGRAM_BOT_TOKEN=
ADMIN_TELEGRAM_CHAT_ID=

# ---- Off-VM backups (optional). Put the PUBLIC key of your age key pair here. See docs/OPERATIONS.md. ----
BACKUP_AGE_RECIPIENT=
ENV
  chown hirely:hirely /srv/hirely/api/.env
  chmod 600 /srv/hirely/api/.env
  echo "   .env written (mode 600). Fill in the empty values with deploy/set-secret.sh or sudoedit."
else
  echo "   .env already exists, left as it is"
fi
chmod 600 /srv/hirely/api/.env

echo "== Service"
cp "$HERE/hirely-api.service" /etc/systemd/system/hirely-api.service
systemctl daemon-reload
systemctl enable hirely-api >/dev/null 2>&1

echo "== nginx site (only this host name; other sites are not touched)"
SITE=/etc/nginx/sites-available/hirely
if [ ! -f "$SITE" ]; then
  sed -e "s/__DOMAIN__/$DOMAIN/" -e "s/__APP_PORT__/$APP_PORT/" "$HERE/nginx-hirely.conf" > "$SITE"
  ln -sf "$SITE" /etc/nginx/sites-enabled/hirely
elif ! grep -q "server_name $DOMAIN;" "$SITE"; then
  echo "   WARNING: $SITE exists for a different domain. Not changed. Edit server_name by hand if this is a new domain." >&2
fi
nginx -t && systemctl reload nginx

echo "== Logs: app logs rotate daily, 14 kept, max 20 MB each"
# The nginx access log (/var/log/nginx/hirely-access.log, it holds IP addresses) is rotated daily, 14 kept, by the
# standard Debian/Ubuntu nginx logrotate rule for /var/log/nginx/*.log. It is NOT listed here on purpose:
# logrotate refuses to run when the same file appears in two rules. Check with:  sudo logrotate -d /etc/logrotate.conf
cat > /etc/logrotate.d/hirely <<'LR'
/var/log/hirely/*.log {
    daily
    rotate 14
    missingok
    notifempty
    compress
    delaycompress
    maxsize 20M
    create 0640 hirely hirely
    copytruncate
}
LR

echo "== Nightly backup (02:40) and health check (every 5 minutes)"
install -m 755 "$HERE/backup.sh" /srv/hirely/backup.sh
install -m 755 "$HERE/health-check.sh" /srv/hirely/health-check.sh
install -m 755 "$HERE/restore-test.sh" /srv/hirely/restore-test.sh
install -m 755 "$HERE/rollback.sh" /srv/hirely/rollback.sh
echo "40 2 * * * hirely /srv/hirely/backup.sh >> /var/log/hirely/backup.log 2>&1" > /etc/cron.d/hirely-backup
echo "*/5 * * * * hirely /srv/hirely/health-check.sh >> /var/log/hirely/health-cron.log 2>&1" > /etc/cron.d/hirely-health
chmod 644 /etc/cron.d/hirely-backup /etc/cron.d/hirely-health

echo "Done. Next steps (see docs/NEW_SERVER.md):"
echo "  1. Point the domain's A record at this server, then:  sudo certbot --nginx -d $DOMAIN"
echo "  2. Upload the app from your computer:  SERVER=ubuntu@<ip> APP_PORT=$APP_PORT bash deploy/push.sh"
echo "  3. Check:  curl -fsS http://127.0.0.1:$APP_PORT/api/health"
