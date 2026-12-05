#!/usr/bin/env bash
# Copy the encrypted off-VM backups from the server to YOUR computer. Run in Git Bash on your own PC, weekly at least.
#
#   bash deploy/pull-backup.sh
#
# Variables:
#   SERVER         user@host of the server, for example root@203.0.113.10 (required, or HIRELY_SERVER; no default)
#   SSH_KEY        your private key file (default ~/.ssh/ramesh_server2, or HIRELY_KEY)
#   DEST           where the copies go (default ~/Hirely-backups). Keep it OUTSIDE OneDrive if you can.
#   AGE_IDENTITY   path to your PRIVATE age key file. Optional. If set, each file is decrypted in memory only
#                  to prove it opens (nothing plaintext is written to disk).
#
# The server does not hold the private key, so these files are useless to anyone who gets the server alone.
# Keep the private key in a password manager or on paper. Without it, the backups cannot be opened.
set -euo pipefail

SERVER="${SERVER:-${HIRELY_SERVER:-}}"
[ -n "$SERVER" ] || { echo "Set SERVER (or HIRELY_SERVER) to user@host of the server to pull backups from. There is no default." >&2; exit 1; }
KEY="${SSH_KEY:-${HIRELY_KEY:-$HOME/.ssh/ramesh_server2}}"
[ -f "$KEY" ] || { echo "SSH key not found: $KEY (set SSH_KEY to your private key file)." >&2; exit 1; }
# Logging in as root needs no sudo; any other user needs sudo to read the backups folder.
case "$SERVER" in root@*) REMOTE_PREFIX="" ;; *) REMOTE_PREFIX="sudo " ;; esac
DEST="${DEST:-$HOME/Hirely-backups}"
REMOTE_DIR=/var/backups/hirely/offsite

mkdir -p "$DEST"
echo "== Copying from $SERVER to $DEST"
ssh -o BatchMode=yes -i "$KEY" "$SERVER" "${REMOTE_PREFIX}tar cf - -C $REMOTE_DIR ." | tar xf - -C "$DEST"

count=$(find "$DEST" -maxdepth 1 -name '*.age' | wc -l)
if [ "$count" -eq 0 ]; then
  echo "No encrypted backups found on the server. Check that BACKUP_AGE_RECIPIENT is set and that the nightly job ran (docs/OPERATIONS.md, section 6)." >&2
  exit 1
fi
echo "$count encrypted file(s) in $DEST"

echo "== Checksums (keep a copy of this list)"
( cd "$DEST" && sha256sum ./*.age 2>/dev/null || shasum -a 256 ./*.age ) | tee "$DEST/SHA256SUMS.txt"

if [ -n "${AGE_IDENTITY:-}" ]; then
  command -v age >/dev/null 2>&1 || { echo "Install age to verify (winget install FiloSottile.age)." >&2; exit 1; }
  echo "== Verifying (decrypts in memory, writes nothing)"
  newest=$(ls -1t "$DEST"/hirely-*.sql.gz.age 2>/dev/null | head -n 1 || true)
  if [ -n "$newest" ]; then
    # Explicit if/else: a failing && list would be silently ignored under set -e.
    if age -d -i "$AGE_IDENTITY" "$newest" | gzip -t; then
      echo "database copy OK: $(basename "$newest")"
    else
      echo "FAILED: database copy $(basename "$newest") did not decrypt or is corrupt (wrong key?)." >&2
      exit 1
    fi
  fi
  newest_env=$(ls -1t "$DEST"/settings-*.env.age 2>/dev/null | head -n 1 || true)
  if [ -n "$newest_env" ]; then
    if age -d -i "$AGE_IDENTITY" "$newest_env" >/dev/null; then
      echo "settings copy OK: $(basename "$newest_env")"
    else
      echo "FAILED: settings copy $(basename "$newest_env") did not decrypt (wrong key?)." >&2
      exit 1
    fi
  fi
fi

echo "Done. Restore steps: docs/OPERATIONS.md section 6."
