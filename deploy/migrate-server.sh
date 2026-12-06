#!/usr/bin/env bash
# Move Get Me Deployed from the OLD server to a NEW server: database, settings and a verified cut-over.
# Run from the repo root in Git Bash.
#
#   Dry run (default, changes nothing, connects to nothing):
#     OLD_SERVER=ubuntu@<old-ip> NEW_SERVER=ubuntu@<new-ip> bash deploy/migrate-server.sh
#
#   Real move (stops the OLD API for a few minutes, so the copy is complete):
#     OLD_SERVER=... NEW_SERVER=... CONFIRM_DOWNTIME=yes bash deploy/migrate-server.sh --apply
#
# Variables:
#   OLD_SERVER, NEW_SERVER   user@host (required)
#   OLD_SSH_KEY, NEW_SSH_KEY key files (default ~/.ssh/ssh-key.key)
#   NEW_PORT                 API port on the new server (default 4100)
#   NEW_DOMAIN               new public host name, e.g. getmedeployed.tech (optional; sets APP_URL and ALLOWED_ORIGINS)
#   FORCE_RESTORE=yes        allow restoring over a database that already has tables (normally refused)
#
# Rules this script keeps:
#   - Nothing secret is printed. The .env file is piped server to server through this computer and never saved here.
#   - The old server is only READ (dump) and then stopped. It is NOT deleted. Keep it for 14 days as the rollback.
#   - The row counts of every table must match between old and new before the new API is started. Otherwise it stops.
#   - Only one server may take writes at a time. After cut-over, the old API stays stopped.
#
# ROLLBACK (see docs/NEW_SERVER.md): point the domain back to the old IP, then on the OLD server:
#   sudo systemctl start hirely-api
# Anyone who signed up or paid on the NEW server after cut-over is NOT in the old database. Check before rolling back.
set -euo pipefail

OLD="${OLD_SERVER:-}"; NEW="${NEW_SERVER:-}"
OLD_KEY="${OLD_SSH_KEY:-$HOME/.ssh/ssh-key.key}"
NEW_KEY="${NEW_SSH_KEY:-$HOME/.ssh/ssh-key.key}"
NEW_PORT="${NEW_PORT:-4100}"
NEW_DOMAIN="${NEW_DOMAIN:-}"
APPLY=no
[ "${1:-}" = "--apply" ] && APPLY=yes

COUNT_SQL="select table_name || '|' || (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', table_schema, table_name), false, true, '')))[1]::text from information_schema.tables where table_schema='public' and table_type='BASE TABLE' order by 1;"

if [ "$APPLY" = no ]; then
  cat <<PLAN
DRY RUN. Nothing is connected to and nothing is changed.
Plan (run again with --apply and CONFIRM_DOWNTIME=yes to do it):
  0. Check both servers answer over SSH, the new server has setup-server.sh installed, and the new database is empty.
  1. Stop the OLD API (hirely-api) so no new writes happen. Downtime starts here.
  2. Count the rows of every table on the OLD database (verification baseline).
  3. Stream a PostgreSQL custom-format dump from OLD to NEW (piped, not saved on this computer).
  4. Restore it into the NEW database as the hirely role (the new server's database and password are kept).
  5. Copy the OLD .env into the NEW server, keeping every setting, the JWT secret and the NEW database URL.
     Old values are never printed. The previous NEW .env is saved as .env.before-migrate (mode 600).
  6. Count the rows again on NEW and compare with step 2. Any difference stops the move here, before the new API starts.
  7. Start the NEW API and check /api/health on its port.
  8. Delete the dump file on the NEW server. The OLD server stays stopped and untouched for rollback.
Settings: OLD_SERVER=${OLD:-<not set>} NEW_SERVER=${NEW:-<not set>} NEW_PORT=$NEW_PORT NEW_DOMAIN=${NEW_DOMAIN:-<not changed>}
PLAN
  [ -n "$OLD" ] && [ -n "$NEW" ] || echo "Set OLD_SERVER and NEW_SERVER before you apply."
  exit 0
fi

[ -n "$OLD" ] && [ -n "$NEW" ] || { echo "Set OLD_SERVER and NEW_SERVER." >&2; exit 1; }
[ "${CONFIRM_DOWNTIME:-}" = yes ] || { echo "Set CONFIRM_DOWNTIME=yes to confirm the old API will be stopped for a few minutes." >&2; exit 1; }
[[ "$NEW_PORT" =~ ^[0-9]+$ ]] || { echo "NEW_PORT must be a number." >&2; exit 1; }

ssh_old() { ssh -o BatchMode=yes -i "$OLD_KEY" "$OLD" "$@"; }
ssh_new() { ssh -o BatchMode=yes -i "$NEW_KEY" "$NEW" "$@"; }
WORK=$(mktemp -d)
MOVE_OK=no
# If anything fails before the new API is confirmed healthy, the OLD API is started again so the site stays up.
# The domain still points at the old server until the manual DNS switch, and the old database was not changed.
on_exit() {
  rc=$?
  rm -rf "$WORK"
  if [ "$MOVE_OK" != yes ] && [ "$APPLY" = yes ]; then
    echo "The move did not finish (exit $rc). Starting the OLD API again so the site stays up." >&2
    ssh_old "sudo systemctl start hirely-api" >/dev/null 2>&1 \
      && echo "OLD API started again." >&2 \
      || echo "Could not start the OLD API. Run: sudo systemctl start hirely-api (on the old server)." >&2
  fi
}
trap on_exit EXIT

echo "== 0. Checks"
ssh_old "test -f /srv/hirely/api/.env && echo old-ok" >/dev/null || { echo "Cannot reach the old server or it has no Hirely install." >&2; exit 1; }
ssh_new "test -f /srv/hirely/api/.env && systemctl list-unit-files hirely-api.service >/dev/null && echo new-ok" >/dev/null || { echo "The new server is not set up. Run deploy/setup-server.sh there first." >&2; exit 1; }
existing=$(ssh_new "sudo -u postgres psql -At -d hirely -c \"select count(*) from information_schema.tables where table_schema='public'\"")
if [ "$existing" != "0" ] && [ "${FORCE_RESTORE:-}" != yes ]; then
  echo "The new database already has $existing tables. Refusing to restore over it (set FORCE_RESTORE=yes only if you are sure)." >&2
  exit 1
fi

echo "== 1. Stopping the OLD API (downtime starts)"
ssh_old "sudo systemctl stop hirely-api"

echo "== 2. Row counts on OLD (baseline)"
ssh_old "sudo -u postgres psql -At -F '|' -d hirely" <<< "$COUNT_SQL" > "$WORK/old.counts"
cat "$WORK/old.counts"

echo "== 3. Dump OLD -> NEW (streamed through this computer, not stored here)"
ssh_new "sudo mkdir -p /srv/hirely/migrate && sudo chmod 700 /srv/hirely/migrate"
ssh_old "sudo -u postgres pg_dump -Fc --no-owner --no-acl hirely" \
  | ssh_new "sudo sh -c 'umask 077 && cat > /srv/hirely/migrate/hirely.dump'"

echo "== 4. Restore on NEW"
ssh_new "sudo -u postgres pg_restore --role=hirely --clean --if-exists --no-owner --no-acl -d hirely /srv/hirely/migrate/hirely.dump" >/dev/null || \
  echo "pg_restore exited with a warning or error (the messages are above). Step 6 decides whether the copy is complete." >&2

echo "== 5. Settings: old .env into new (values are not shown)"
# Staged in the login user's home folder (not world-writable /tmp), then installed root-owned in /srv/hirely/migrate.
scp -q -i "$NEW_KEY" "$(dirname "$0")/migrate-env.py" "$NEW:.hirely-migrate-env.py"
ssh_old "sudo cat /srv/hirely/api/.env" \
  | ssh_new "sudo install -m 700 ~/.hirely-migrate-env.py /srv/hirely/migrate/migrate-env.py && sudo env NEW_PORT='$NEW_PORT' NEW_DOMAIN='$NEW_DOMAIN' python3 /srv/hirely/migrate/migrate-env.py /srv/hirely/api/.env"
ssh_new "rm -f ~/.hirely-migrate-env.py"
# The API runs as hirely and reads this file. Anything else means the API cannot start, or the secrets are exposed.
owner_mode=$(ssh_new "sudo stat -c '%a %U' /srv/hirely/api/.env")
if [ "$owner_mode" != "600 hirely" ]; then
  echo "The new .env is '$owner_mode', expected '600 hirely'. Fix it on the new server before starting the API." >&2
  exit 4
fi

echo "== 6. Verify: row counts on NEW must equal OLD"
ssh_new "sudo -u postgres psql -At -F '|' -d hirely" <<< "$COUNT_SQL" > "$WORK/new.counts"
if diff -u "$WORK/old.counts" "$WORK/new.counts"; then
  echo "All $(wc -l < "$WORK/old.counts") tables match."
else
  echo "MISMATCH. The new API is NOT started. The old API is started again automatically (see on_exit)." >&2
  exit 2
fi

echo "== 7. Start NEW and check its health"
ssh_new "sudo systemctl restart hirely-api; for i in 1 2 3 4 5 6 7 8 9 10; do sleep 2; curl -fsS --max-time 5 http://127.0.0.1:$NEW_PORT/api/health && exit 0; done; exit 1" >/dev/null \
  && { echo "NEW API healthy on port $NEW_PORT"; MOVE_OK=yes; } \
  || { ssh_new "sudo systemctl stop hirely-api" >/dev/null 2>&1 || true; echo "NEW API is not healthy and has been stopped again. Check: sudo journalctl -u hirely-api -n 80 (on the new server). The old API is started again automatically (see on_exit)." >&2; exit 3; }

echo "== 8. Remove the dump from NEW"
ssh_new "sudo rm -f /srv/hirely/migrate/hirely.dump"
echo "Done. Next: switch the domain's A record to the new IP (docs/NEW_SERVER.md). Keep the old server stopped for 14 days."
