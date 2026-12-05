#!/usr/bin/env python3
"""Merge the OLD server's settings into the NEW server's .env. Runs ON THE NEW SERVER (called by migrate-server.sh).

Reads the old .env from standard input, keeps every setting from it (so sign-in, payment and AI keys carry over),
but keeps the NEW server's DATABASE_URL (the new database has its own password). It also keeps the old JWT_SECRET,
so people who are signed in stay signed in after the move.

Usage: sudo python3 migrate-env.py /srv/hirely/api/.env   (with the old file on stdin)
Environment: NEW_PORT (optional) sets PORT, NEW_DOMAIN (optional) sets APP_URL and ALLOWED_ORIGINS.

Secrets are never printed. The script prints only the NAMES of the settings it kept and the ones it changed.
"""
import os
import pwd
import shutil
import stat
import sys

SERVICE_USER = "hirely"
try:
    SERVICE = pwd.getpwnam(SERVICE_USER)
except KeyError:
    sys.exit("No '" + SERVICE_USER + "' user on this server. Run deploy/setup-server.sh first; nothing was changed.")

target = sys.argv[1] if len(sys.argv) > 1 else "/srv/hirely/api/.env"
old_lines = sys.stdin.read().splitlines()

keep_new = {}
if os.path.exists(target):
    shutil.copy2(target, target + ".before-migrate")
    os.chmod(target + ".before-migrate", stat.S_IRUSR | stat.S_IWUSR)
    for line in open(target).read().splitlines():
        if line.startswith("DATABASE_URL="):
            keep_new["DATABASE_URL"] = line.split("=", 1)[1]

overrides = {}
if os.environ.get("NEW_PORT"):
    overrides["PORT"] = os.environ["NEW_PORT"]
if os.environ.get("NEW_DOMAIN"):
    d = os.environ["NEW_DOMAIN"]
    overrides["APP_URL"] = f"https://{d}"
    overrides["ALLOWED_ORIGINS"] = f"https://{d}"

out, kept, changed = [], [], []
seen = set()
for line in old_lines:
    if not line or line.lstrip().startswith("#") or "=" not in line:
        out.append(line)
        continue
    key, value = line.split("=", 1)
    if key in keep_new:
        out.append(f"{key}={keep_new[key]}")
        seen.add(key)
        changed.append(key + " (new server's database)")
    elif key in overrides:
        out.append(f"{key}={overrides[key]}")
        seen.add(key)
        changed.append(key)
    else:
        out.append(line)
        seen.add(key)
        kept.append(key)
for key, value in keep_new.items():
    if key not in seen:
        out.append(f"{key}={value}")
        changed.append(key + " (new server's database)")
for key, value in overrides.items():
    if key not in seen:
        out.append(f"{key}={value}")
        changed.append(key)

os.umask(0o077)
tmp = target + ".incoming"
# Created as 0600 from the start, so the secrets are never readable by anyone else, not even briefly.
fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
with os.fdopen(fd, "w") as f:
    f.write("\n".join(out) + "\n")
# The API runs as the hirely user and must be able to read this file. Root writes it, so hand it over before the swap.
os.chown(tmp, SERVICE.pw_uid, SERVICE.pw_gid)
os.chmod(tmp, stat.S_IRUSR | stat.S_IWUSR)
os.replace(tmp, target)
os.chmod(target, stat.S_IRUSR | stat.S_IWUSR)
os.chown(target, SERVICE.pw_uid, SERVICE.pw_gid)

print(f"settings kept from the old server: {len(kept)}")
print("settings set for this server: " + (", ".join(changed) if changed else "none"))
print(f"{target} is now owned by {SERVICE_USER}, mode 600")
print("previous .env saved as " + target + ".before-migrate (mode 600)")
