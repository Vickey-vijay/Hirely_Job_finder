#!/usr/bin/env bash
# Restore test: proves the latest backup really restores. Run ON THE SERVER as root, once a week and before launch.
#
#   sudo /srv/hirely/restore-test.sh                       uses the newest /var/backups/hirely/hirely-*.sql.gz
#   sudo /srv/hirely/restore-test.sh /path/to/file.sql.gz  uses a specific file (for example one you pulled and decrypted)
#
# It restores into a NEW database named hirely_restore_test (the live database is never written to), prints the row
# count of every table, compares the counts with the live database (read only), then drops the test database.
# Exit code 0 = restored and the schema looks right. Anything else = do not trust the backups until fixed.
set -euo pipefail

TEST_DB=hirely_restore_test
LOG=/var/log/hirely/restore-test.log
mkdir -p /var/log/hirely
if [ "$(id -u)" -ne 0 ]; then echo "Run with sudo." >&2; exit 1; fi

FILE="${1:-}"
if [ -z "$FILE" ]; then
  FILE=$(ls -1t /var/backups/hirely/hirely-*.sql.gz 2>/dev/null | head -n 1 || true)
fi
[ -n "$FILE" ] && [ -f "$FILE" ] || { echo "No backup file found." >&2; exit 1; }

say() { echo "$(date -Is) $*" | tee -a "$LOG"; }
say "restore test start: $(basename "$FILE")"

cleanup() {
  sudo -u postgres dropdb --if-exists "$TEST_DB" >/dev/null 2>&1 || true
}
trap cleanup EXIT

gzip -t "$FILE"
sudo -u postgres dropdb --if-exists "$TEST_DB"
sudo -u postgres createdb "$TEST_DB"
gunzip -c "$FILE" | sudo -u postgres psql -q -v ON_ERROR_STOP=1 -d "$TEST_DB" >/dev/null

TABLES=$(sudo -u postgres psql -At -d "$TEST_DB" -c "select table_name from information_schema.tables where table_schema='public' and table_type='BASE TABLE' order by 1")
say "tables restored: $(echo "$TABLES" | grep -c . || true)"

fail=0
printf '%-28s %12s %12s\n' table restored live | tee -a "$LOG"
for t in $TABLES; do
  restored=$(sudo -u postgres psql -At -d "$TEST_DB" -c "select count(*) from \"$t\"")
  live=$(sudo -u postgres psql -At -d hirely -c "select count(*) from \"$t\"" 2>/dev/null || echo "n/a")
  printf '%-28s %12s %12s\n' "$t" "$restored" "$live" | tee -a "$LOG"
done

if [ -z "$TABLES" ]; then say "FAIL: no tables in the backup"; fail=1; fi
# Key tables must be there, not just any table: a backup missing the money or account tables is not a good backup.
for must in schema_migrations users subscriptions payment_ledger; do
  echo "$TABLES" | grep -qx "$must" || { say "FAIL: table $must is missing from the restored backup"; fail=1; }
done
# The live counts can differ slightly because people kept using the site after the backup. That is expected and is not a failure.
say "restore test result: $([ $fail -eq 0 ] && echo PASS || echo FAIL)"
exit $fail
