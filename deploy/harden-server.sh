#!/usr/bin/env bash
# Server hardening for Get Me Deployed on Ubuntu 26.04. Run as root ON THE NEW SERVER, after setup-server.sh.
# Idempotent: safe to run again. It only changes what differs from the desired state.
#
#   sudo bash harden-server.sh --check     report only, changes nothing
#   sudo bash harden-server.sh             apply
#
# Optional variables:
#   IGNORE_IPS   space separated IPs fail2ban must never ban (for example your home or office IP)
#
# What it does:
#   1. Firewall (ufw): allows 22, 80 and 443 only. The SSH rule is added BEFORE the firewall is enabled.
#      It refuses to enable the firewall if sshd listens on any port other than 22.
#   2. fail2ban: sshd, nginx-limit-req (rate-limit abuse) and nginx-http-auth jails.
#   3. Unattended security upgrades (no automatic reboot).
#   4. nginx: rate limits and connection/body limits. Zones go in conf.d (http level), the per-site
#      limits go in an included snippet (server level, so certbot's blocks are not touched).
#      The site file is patched once, with a backup, if it was made by an older setup-server.sh.
#   5. Kernel hardening (sysctl) and a systemd sandbox drop-in for hirely-api (restarted only if it
#      was already running, and reverted automatically if it does not answer after the restart).
#   6. Journal size limit check, and the server-check job (deploy/server-check.sh) every 5 minutes.
#   7. Report only (never changed here): SSH password login, root login, and listening ports.
#      Password SSH login is NOT disabled: the server owner may still log in with a password.
set -uo pipefail

CHECK=0
case "${1:-}" in
  --check) CHECK=1 ;;
  "") ;;
  *) echo "Usage: sudo bash harden-server.sh [--check]" >&2; exit 2 ;;
esac
[ "$(id -u)" -eq 0 ] || { echo "Run as root: sudo bash harden-server.sh" >&2; exit 1; }
export DEBIAN_FRONTEND=noninteractive
HERE="$(cd "$(dirname "$0")" && pwd)"
IGNORE_IPS="${IGNORE_IPS:-}"
CHANGES=0
PROBLEMS=0

say()  { printf '%s\n' "$*"; }
step() { say ""; say "== $*"; }
warn() { say "   WARNING: $*"; PROBLEMS=$((PROBLEMS + 1)); }
would() { if [ "$CHECK" -eq 1 ]; then say "   would: $*"; else say "   $*"; fi; }

# write_if_changed PATH MODE < content
# Returns 0 when the file differs (and is written unless --check), 1 when it is already identical.
write_if_changed() {
  local path="$1" mode="$2" tmp
  tmp="$(mktemp)"
  cat > "$tmp"
  if [ -f "$path" ] && cmp -s "$tmp" "$path"; then
    rm -f "$tmp"; return 1
  fi
  CHANGES=$((CHANGES + 1))
  if [ "$CHECK" -eq 1 ]; then
    say "   would write $path"; rm -f "$tmp"; return 0
  fi
  mkdir -p "$(dirname "$path")"
  install -m "$mode" "$tmp" "$path"
  rm -f "$tmp"
  say "   wrote $path"
  return 0
}

pkg_present() { dpkg -s "$1" >/dev/null 2>&1; }

ensure_pkg() {
  if pkg_present "$1"; then say "   $1 installed"; return 0; fi
  CHANGES=$((CHANGES + 1))
  if [ "$CHECK" -eq 1 ]; then say "   would install $1"; return 0; fi
  apt-get update -qq >/dev/null 2>&1 || true
  apt-get install -y -qq "$1" >/dev/null && say "   installed $1"
}

# ---------- 0. Preconditions
step "Checks before changes"
if [ -r /etc/os-release ]; then . /etc/os-release; say "   OS: ${PRETTY_NAME:-unknown}"; fi
[ "${VERSION_ID:-}" = "26.04" ] || warn "this script was written for Ubuntu 26.04; detected ${VERSION_ID:-unknown}"
if ! command -v nginx >/dev/null 2>&1; then
  warn "nginx is not installed. Run setup-server.sh first. nginx steps are skipped."
  NGINX_OK=0
else
  NGINX_OK=1
fi

# SSH ports as sshd actually uses them (sshd -T prints the effective configuration)
SSH_PORTS="$(sshd -T 2>/dev/null | awk '$1=="port"{print $2}' | sort -un | tr '\n' ' ' | sed 's/ *$//')"
say "   sshd listens on port(s): ${SSH_PORTS:-UNKNOWN}"
SSH_SAFE=1
if [ -z "$SSH_PORTS" ]; then
  SSH_SAFE=0; warn "could not read the sshd port. The firewall will not be enabled."
elif [ "$SSH_PORTS" != "22" ]; then
  SSH_SAFE=0; warn "sshd uses port(s) $SSH_PORTS, not 22. The firewall will NOT be enabled, to avoid locking you out. Decide the port first."
fi

# ---------- 1. Firewall
step "1. Firewall (ufw): 22, 80, 443 only"
ensure_pkg ufw
if pkg_present ufw && [ "$CHECK" -eq 0 ]; then
  # Rules first, enable last. Duplicate rules are reported as "Skipping" and are harmless.
  if [ "$SSH_SAFE" -eq 1 ]; then
    ufw allow 22/tcp comment 'SSH' >/dev/null
    ufw allow 80/tcp comment 'HTTP' >/dev/null
    ufw allow 443/tcp comment 'HTTPS' >/dev/null
    ufw default deny incoming >/dev/null
    ufw default allow outgoing >/dev/null
    if ufw status | grep -q "^Status: active"; then
      say "   ufw already active"
    else
      ufw --force enable >/dev/null && say "   ufw enabled"
      CHANGES=$((CHANGES + 1))
    fi
  else
    say "   ufw left as it is (see the warning above)"
  fi
elif [ "$CHECK" -eq 1 ] && pkg_present ufw; then
  ufw status verbose 2>/dev/null | sed 's/^/   /'
  [ "$SSH_SAFE" -eq 1 ] && say "   would allow 22, 80, 443 and enable ufw (default deny incoming)" || say "   would NOT enable ufw until the sshd port issue is solved"
fi

# ---------- 2. fail2ban
step "2. fail2ban: sshd, nginx-limit-req, nginx-http-auth"
ensure_pkg fail2ban
JAIL_FILE=/etc/fail2ban/jail.d/hirely.local
ignore_line="127.0.0.1/8 ::1"
[ -n "$IGNORE_IPS" ] && ignore_line="$ignore_line $IGNORE_IPS"
F2B_PORT="${SSH_PORTS:-22}"
if [ "$F2B_PORT" = "" ]; then F2B_PORT=22; fi
JAIL_CONTENT="[DEFAULT]
banaction = ufw
bantime = 1h
findtime = 10m
maxretry = 5
ignoreip = $ignore_line

[sshd]
enabled = true
backend = systemd
port = $F2B_PORT
maxretry = 5

[nginx-limit-req]
enabled = true
logpath = /var/log/nginx/error.log
maxretry = 30
findtime = 10m
bantime = 1h

[nginx-http-auth]
enabled = true
logpath = /var/log/nginx/error.log
"
if printf '%s' "$JAIL_CONTENT" | write_if_changed "$JAIL_FILE" 644; then
  [ "$CHECK" -eq 0 ] && systemctl restart fail2ban 2>/dev/null
fi
if [ "$CHECK" -eq 0 ]; then
  systemctl enable fail2ban >/dev/null 2>&1 || true
  systemctl is-active --quiet fail2ban || warn "fail2ban is not running"
fi

# ---------- 3. Unattended security upgrades
step "3. Unattended security upgrades (no automatic reboot)"
ensure_pkg unattended-upgrades
AUTO_CONTENT='APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
APT::Periodic::AutocleanInterval "7";
'
write_if_changed /etc/apt/apt.conf.d/20auto-upgrades 644 <<< "$AUTO_CONTENT" >/dev/null || true
REBOOT_CONTENT='Unattended-Upgrade::Automatic-Reboot "false";
Unattended-Upgrade::Remove-Unused-Kernel-Packages "true";
'
write_if_changed /etc/apt/apt.conf.d/52hirely-unattended 644 <<< "$REBOOT_CONTENT" >/dev/null || true
say "   (a kernel update still needs a manual reboot: check /var/run/reboot-required)"
[ -f /var/run/reboot-required ] && warn "a reboot is pending (/var/run/reboot-required). Reboot in a quiet hour."

# ---------- 4. nginx limits
step "4. nginx rate limits and connection/body limits"
if [ "$NGINX_OK" -eq 1 ]; then
  ZONES_CONTENT='# Hirely rate-limit zones (http level). Installed by harden-server.sh. Used by the site file.
# Auth endpoints: 30 requests per minute per IP, burst 30. Other /api: 10 per second per IP, burst 60.
map $uri $hirely_auth_key {
    ~^/api/auth/  $binary_remote_addr;
    default       "";
}
limit_req_zone $hirely_auth_key zone=hirely_auth:10m rate=30r/m;
limit_req_zone $binary_remote_addr zone=hirely_api:10m rate=10r/s;
limit_conn_zone $binary_remote_addr zone=hirely_conn:10m;
limit_req_status 429;
limit_conn_status 429;
'
  SNIPPET_CONTENT='# Hirely server-level limits. Included by the site file. Server-level only, so certbot edits are not affected.
limit_conn hirely_conn 30;
client_max_body_size 1m;
client_body_timeout 30s;
client_header_timeout 10s;
send_timeout 20s;
'
  ZONES_CHANGED=0; SNIP_CHANGED=0
  write_if_changed /etc/nginx/conf.d/hirely-limits.conf 644 <<< "$ZONES_CONTENT" && ZONES_CHANGED=1
  write_if_changed /etc/nginx/snippets/hirely-limits.conf 644 <<< "$SNIPPET_CONTENT" && SNIP_CHANGED=1

  SITE=/etc/nginx/sites-available/hirely
  if [ -f "$SITE" ]; then
    SITE_NEEDS=0
    grep -q 'snippets/hirely-limits.conf' "$SITE" || SITE_NEEDS=1
    grep -q 'limit_req zone=hirely_api' "$SITE" || SITE_NEEDS=1
    if [ "$SITE_NEEDS" -eq 1 ]; then
      CHANGES=$((CHANGES + 1))
      if [ "$CHECK" -eq 1 ]; then
        say "   would patch $SITE (include snippet and limit_req lines; backup kept)"
      else
        cp -a "$SITE" "$SITE.bak-$(date +%Y%m%d-%H%M%S)"
        sed -i -e '/server_tokens off;/a\    include /etc/nginx/snippets/hirely-limits.conf;' "$SITE"
        sed -i -e '/location \/api\/ {/a\        limit_req zone=hirely_auth burst=30 nodelay;' -e '/location \/api\/ {/a\        limit_req zone=hirely_api burst=60 nodelay;' "$SITE"
        say "   patched $SITE (backup kept next to it)"
        if ! nginx -t >/dev/null 2>&1; then
          warn "nginx test failed after patching; restoring the backup"
          cp -a "$(ls -1t "$SITE".bak-* | head -n 1)" "$SITE"
          nginx -t >/dev/null 2>&1 || true
        fi
      fi
    else
      say "   site file already has the limits"
    fi
  else
    warn "no site file at $SITE. Run setup-server.sh first."
  fi

  if [ "$CHECK" -eq 0 ] && { [ "$ZONES_CHANGED" -eq 1 ] || [ "$SNIP_CHANGED" -eq 1 ]; }; then
    if nginx -t >/dev/null 2>&1; then systemctl reload nginx && say "   nginx reloaded"; else warn "nginx -t failed. Not reloaded. Run: sudo nginx -t"; fi
  fi
  if [ "$CHECK" -eq 1 ] && [ "$ZONES_CHANGED" -eq 0 ] && [ "$SNIP_CHANGED" -eq 0 ]; then
    say "   nginx limit files are up to date"
  fi
  # A check that the limit is live (only when the API is running)
  if [ "$CHECK" -eq 0 ] && nginx -T 2>/dev/null | grep -q 'zone=hirely_api'; then say "   limits are loaded in nginx"; fi
fi

# ---------- 5. Kernel settings and systemd sandbox
step "5. Kernel basics (sysctl) and hirely-api sandbox"
SYSCTL_CONTENT='# Hirely kernel basics (harden-server.sh)
net.ipv4.tcp_syncookies = 1
net.ipv4.conf.all.rp_filter = 1
net.ipv4.conf.default.rp_filter = 1
net.ipv4.conf.all.accept_redirects = 0
net.ipv4.conf.default.accept_redirects = 0
net.ipv4.conf.all.send_redirects = 0
net.ipv4.conf.all.accept_source_route = 0
net.ipv4.conf.all.log_martians = 1
net.ipv4.icmp_echo_ignore_broadcasts = 1
net.ipv6.conf.all.accept_redirects = 0
fs.protected_hardlinks = 1
fs.protected_symlinks = 1
kernel.kptr_restrict = 2
kernel.dmesg_restrict = 1
'
if write_if_changed /etc/sysctl.d/99-hirely.conf 644 <<< "$SYSCTL_CONTENT" && [ "$CHECK" -eq 0 ]; then
  sysctl -q -p /etc/sysctl.d/99-hirely.conf >/dev/null 2>&1 || warn "sysctl could not apply all values"
fi

# Sandbox drop-in. Deliberately NOT set: MemoryDenyWriteExecute (Node's JIT needs writable+executable memory)
# and SystemCallFilter (can break Node in unexpected ways). Both are safe to add later after a test.
DROPIN_DIR=/etc/systemd/system/hirely-api.service.d
DROPIN_CONTENT='[Service]
NoNewPrivileges=true
PrivateTmp=true
PrivateDevices=true
ProtectSystem=full
ProtectHome=true
ProtectKernelTunables=true
ProtectKernelModules=true
ProtectKernelLogs=true
ProtectControlGroups=true
ProtectClock=true
RestrictSUIDSGID=true
RestrictRealtime=true
RestrictNamespaces=true
LockPersonality=true
SystemCallArchitectures=native
RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6 AF_NETLINK
CapabilityBoundingSet=
AmbientCapabilities=
'
if [ -f /etc/systemd/system/hirely-api.service ]; then
  DROP_CHANGED=0
  write_if_changed "$DROPIN_DIR/hardening.conf" 644 <<< "$DROPIN_CONTENT" && DROP_CHANGED=1
  if [ "$CHECK" -eq 0 ] && [ "$DROP_CHANGED" -eq 1 ]; then
    systemctl daemon-reload
    if systemctl is-active --quiet hirely-api; then
      systemctl restart hirely-api
      sleep 4
      if ! curl -fsS --max-time 8 http://127.0.0.1:"${APP_PORT:-4100}"/api/health >/dev/null 2>&1; then
        warn "hirely-api did not answer after the sandbox was applied. REVERTING the drop-in."
        rm -f "$DROPIN_DIR/hardening.conf"
        systemctl daemon-reload
        systemctl restart hirely-api
      else
        say "   hirely-api restarted with the sandbox and answers /api/health"
      fi
    else
      say "   hirely-api is not running yet: the sandbox applies at its first start"
    fi
  fi
else
  say "   hirely-api.service not installed yet (run setup-server.sh and deploy first); sandbox skipped"
fi

# ---------- 6. Logs and the server-check job
step "6. Log limits and on-server check"
if [ -f /etc/systemd/journald.conf.d/hirely.conf ]; then
  say "   journal size limit present"
else
  warn "journal size limit missing (setup-server.sh writes it)"
fi
if [ -f "$HERE/server-check.sh" ]; then
  if [ "$CHECK" -eq 0 ]; then
    install -m 755 "$HERE/server-check.sh" /srv/hirely/server-check.sh
    write_if_changed /etc/cron.d/hirely-server-check 644 <<< '# Hirely on-server check (disk, memory, services, backup age). Owner alerts via the same Telegram/e-mail as the API.
*/5 * * * * root /srv/hirely/server-check.sh >/dev/null 2>&1
' >/dev/null || true
    say "   server-check installed (every 5 minutes)"
  else
    say "   would install server-check.sh and its cron job (every 5 minutes)"
  fi
else
  warn "deploy/server-check.sh not found next to this script; server-check not installed"
fi

# ---------- 7. Report only (never changed here)
step "7. Report only: access and exposure (not changed by this script)"
PW="$(sshd -T 2>/dev/null | awk '$1=="passwordauthentication"{print $2}')"
ROOT_LOGIN="$(sshd -T 2>/dev/null | awk '$1=="permitrootlogin"{print $2}')"
say "   PasswordAuthentication: ${PW:-unknown}"
say "   PermitRootLogin: ${ROOT_LOGIN:-unknown}"
if [ "${PW:-}" = "yes" ]; then
  say "   RECOMMENDATION: once the owner has a working SSH key, set in /etc/ssh/sshd_config.d/10-hirely.conf:"
  say "       PasswordAuthentication no   (then: sudo sshd -t && sudo systemctl reload ssh)"
  say "   Keep a second session open while you test. This script does not change it, because the owner may still need a password."
fi
say "   Listening on public addresses (expected: 22, 80, 443 only; Docker-published ports bypass ufw):"
ss -H -tlnp 2>/dev/null | awk '$4 !~ /^127\.|^\[::1\]/ {print "     " $4 "  " $6}' | sed 's/users:((//;s/))//' || true
if ss -H -tln 2>/dev/null | awk '$4 !~ /^127\.|^\[::1\]/ {print $4}' | grep -vE ':(22|80|443)$' | grep -q .; then
  say "   NOTE: a port other than 22, 80, 443 is open to the public. Check the list above (Docker?)."
fi

# ---------- Summary
step "Summary"
if [ "$CHECK" -eq 1 ]; then
  say "   CHECK ONLY: $CHANGES change(s) would be made, $PROBLEMS warning(s). Nothing was changed."
  say "   Apply with:  sudo bash $0"
else
  say "   Applied. Changes made: $CHANGES. Warnings: $PROBLEMS."
  say "   Verify: sudo ufw status verbose ; sudo fail2ban-client status ; sudo nginx -t ; systemctl status hirely-api"
fi
exit 0
