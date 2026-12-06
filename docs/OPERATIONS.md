# Operations runbook

For the person running Get Me Deployed day to day. Commands marked **PC** run in Git Bash on your computer from the repo root. Commands marked **VM** run on the server over SSH with `sudo`. Never paste a password, key, token or `.env` line into chat or into a ticket.

---

## 1. What runs where
| Piece | Where | Notes |
|---|---|---|
| Website (static files) | `/srv/hirely/web/dist` | served by nginx |
| API and job worker | `/srv/hirely/api`, service `hirely-api`, port `4100` (or `APP_PORT`) | `Restart=always`, memory cap 320 MB |
| Database | PostgreSQL on the VM, database `hirely`, role `hirely` | local only, not on the internet |
| Settings | `/srv/hirely/api/.env` (mode 600, owner `hirely`) | the only place for secrets |
| Previous release | `/srv/hirely/previous` | one step back, for `rollback.sh` |
| Nightly backup | cron `/etc/cron.d/hirely-backup`, 02:40 | `/var/backups/hirely` |
| Health check | cron `/etc/cron.d/hirely-health`, every 5 minutes | `/var/log/hirely/health.log` |
| Logs | `/var/log/hirely/*.log`, `/var/log/nginx/hirely-access.log`, `journalctl -u hirely-api` | see section 7 |

## 2. Daily routine (about 5 minutes)
1. Open `https://<domain>/api/health`. It must say `ok`.
2. Check the Telegram chat. No DOWN message in the last 24 hours means the health check saw no failure. A RECOVERED message after a DOWN is normal; find out why it went down (section 3).
3. **VM:** `sudo tail -n 3 /var/log/hirely/backup.log` ends with `backup ok` (and `off-VM encrypted copies written` if you set up the age key). Before the section 11 upgrade the log is `/var/backups/hirely/backup.log`.
4. Open `/admin`: signups, daily active users, AI spend today, job source last success, the latest 100 errors and new feedback. Only ADMIN_EMAILS accounts see it.
5. If any job source has not succeeded for a day, note it (it is probably a board change, not an outage).

## 3. Weekly (about 20 minutes)
1. **PC:** `bash deploy/pull-backup.sh`. Keep the printed checksum list. Copies go to `~/Hirely-backups`, which is outside OneDrive.
2. **VM:** `sudo /srv/hirely/restore-test.sh`. It must print `PASS`. It restores the newest backup into a throwaway database and drops it afterwards. The live database is not touched.
3. **VM:** `sudo tail -n 40 /var/log/hirely/health.log`. Any FAIL lines: note the time and the cause.
4. **Admin:** total the AI spend for the week. Check it against the monthly cap.
5. **VM:** `df -h /` (disk should stay under 80%) and `free -m` (swap in use is a warning sign if it stays high).
6. Check the upstream uptime monitor (section 4) shows no long outage.

## 4. Free outside uptime monitor
A monitor outside the VM tells you when the whole VM is down, which the on-VM health check cannot do. Use a free plan of a service such as UptimeRobot or Better Stack.
1. Create a free account (use the Founder's email, with two-factor sign-in on).
2. Add an **HTTPS** monitor for `https://<domain>/api/health`, interval 5 minutes, alert contact: your email (and Telegram if the service offers it).
3. Expect `ok`. The monitor only sends the URL and receives the status. It gets no user data, no cookies and no e-mail addresses.
4. Test it once: stop the API (`sudo systemctl stop hirely-api`), wait for the alert, then start it again (`sudo systemctl start hirely-api`).

## 5. Release and rollback
**Release:** from the repo root on PC, `bash deploy/push.sh` (with `SERVER`, `SSH_KEY`, `APP_PORT`, `DOMAIN` if they differ from the defaults). It tests, builds, keeps the current release as `previous`, restarts the API and checks its health. A failed health check rolls back automatically.

**Roll back by hand** (the previous release, one step):
```
sudo /srv/hirely/rollback.sh          # dry run, changes nothing, shows what would happen
sudo /srv/hirely/rollback.sh --yes    # swap back and restart; running it again rolls forward
```
**Database migrations are not reversed.** A rollback restores the code and the website only. Before you release a change that adds a migration, make sure the old code still runs against the new schema (add columns and tables; do not drop or rename a column the old release reads). If a migration has already run and must be undone, that is a restore job (section 6), not a rollback.

## 6. Restore a backup
Use this only when data is lost or damaged. Stop and call for help if unsure.
1. Take a fresh backup first, so nothing is lost by the restore itself: `sudo /srv/hirely/backup.sh`.
2. **Test the copy first.** `sudo /srv/hirely/restore-test.sh /path/to/hirely-<date>.sql.gz` (a file pulled from `~/Hirely-backups` must be decrypted on the PC first; the decrypted name ends `.sql.gz`, and the decrypted copy is deleted when done).
3. Stop the API: `sudo systemctl stop hirely-api`.
4. Restore into the live database (the destructive step; be sure of the file):
   ```
   sudo -u postgres dropdb hirely && sudo -u postgres createdb -O hirely hirely
   gunzip -c /var/backups/hirely/hirely-<date>.sql.gz | sudo -u postgres psql -q -v ON_ERROR_STOP=1 -d hirely
   ```
5. Start the API: `sudo systemctl start hirely-api`, then check `/api/health`.
6. Tell users what happened if any data from after the backup is missing.

**Restoring settings:** the encrypted `settings-<date>.env.age` on the PC holds every secret. Decrypt it on the PC into a file you then delete after use; copy it to the VM by hand; run `sudo chown hirely:hirely` and `sudo chmod 600` on it; then put it in place of `/srv/hirely/api/.env` and restart.

**Keep your age private key** in your password manager or on paper, not on the VM or the PC's OneDrive. Without it the off-VM copies cannot be opened.

## 7. Logs, limits and retention
| What | Where | Limit / kept for |
|---|---|---|
| API log (one JSON line per request, no e-mails, tokens or bodies) | `journalctl -u hirely-api` | journald capped at 200 MB in total |
| nginx access log (paths only, no query strings, holds IP addresses) | `/var/log/nginx/hirely-access.log` | rotated daily, **14 days kept** (Debian nginx rule) |
| Health log | `/var/log/hirely/health.log` | last 2000 lines; logrotate 14 days, max 20 MB |
| Backup log | `/var/log/hirely/backup.log` | logrotate 14 days |
| Local database backups | `/var/backups/hirely` | 14 days |
| Off-VM encrypted copies | `/var/backups/hirely/offsite` | 14 days on the VM; kept on your PC as you choose |
| Product usage events | database | 180 days, then cleaned (not payment records) |
| Payment ledger | database | **8 years** (books of account); never deleted; excluded from the 180-day cleanup |
| Server error table | database | kept 30 days, then cleaned (analytics.ts) |

Keep logs free of personal data: if you ever see an e-mail address, token or request body in a log line, stop and fix the code before the next release.

## 8. Money and manual payments (before Razorpay is live)
Only after the Stage B items in `docs/LAUNCH_CHECKLIST.md` are done.
- **Grant access only after you see the credit in your own bank or UPI app.** Never from a screenshot. Screenshots are easy to fake.
- Record the 12-digit UPI reference (UTR) or the bank reference as the payment reference. It is required and unique.
- Use the order code the customer received (for example `GMD-7K3QPX`, six symbols). Do not retype the e-mail address by hand.
- Each grant, revoke and refund is a new ledger row. Nothing is edited or deleted. A refund also revokes access at the same time.
- Refunds: full refund within 7 days if no AI credits have been used; refunds go back to the same UPI ID or account within 7 working days.
- Reconcile the ledger against your bank statement once a month. The admin page shows the month total.
- Not legal or tax advice: see a Chartered Accountant before taking real volume. Track total turnover. GST registration is needed above Rs 20 lakh aggregate turnover for services.

## 9. Incidents
**Site down or health says FAIL.**
1. `sudo systemctl status hirely-api --no-pager` and `sudo journalctl -u hirely-api -n 100 --no-pager`.
2. If the service is stopped or crashing: `sudo systemctl restart hirely-api`. Restart=always should cover crashes; repeated crashes mean a bad release: roll back (section 5).
3. If nginx answers 502: `sudo systemctl status postgresql --no-pager`; if the database is down, `sudo systemctl start postgresql`.
4. If the disk is full: `sudo journalctl --vacuum-size=100M`, then check `/var/backups/hirely` and `/var/log/hirely`.
5. If the whole VM is unreachable: ask Ramesh about the host. Use the outside monitor's history for the timeline.
6. Write down: start time, what you saw, what you did, end time. Post a short note to reviewers if the outage was more than 30 minutes.

**Suspected data leak or account takeover.**
1. Rotate `JWT_SECRET` (signs everyone out; this is acceptable) and any affected provider key (`set-secret.sh`), then restart.
2. Do not delete logs to "clean up". Keep the logs as evidence.
3. Tell affected users and keep a written record of who, what and when. The DPDP Act's breach duties apply to personal data; get legal advice on the reporting steps.

**AI cost spike.** Check `/admin` AI spend and the per-user and global daily caps. Lower the global cap in the settings and restart if needed.

## 10. Secrets
- Set or change a secret only with `bash deploy/set-secret.sh SETTING_NAME` (hidden input, sent over SSH). Never type it into chat, a shell history or a file on the PC.
- Rotate a secret if it was ever shown on screen, pasted or sent by mistake.
- The `.env` file is mode 600 and owned by `hirely`. Do not copy it into the repo, the release tarball or a ticket.

## 11. Upgrading the existing server to these scripts (one time)
The server already runs. These steps add the health check, the rollback, the restore test and the off-VM backups without touching other sites:
1. **PC:** `scp -r -i ~/.ssh/ssh-key.key deploy ubuntu@<ip>:/tmp/hirely-deploy`
2. **VM:** `sudo DOMAIN=<your domain> bash /tmp/hirely-deploy/setup-server.sh`. It skips what exists (the `.env`, the nginx site, the database) and adds the swap if missing, the log limits, the health check cron and the logrotate rule.
3. **VM:** add `BACKUP_AGE_RECIPIENT=` (public key only) and `ADMIN_TELEGRAM_CHAT_ID=` to `.env` with `set-secret.sh`, then `sudo systemctl restart hirely-api`.
4. **PC:** `bash deploy/push.sh` once, so the new scripts land in `/srv/hirely`.
5. **VM:** `sudo /srv/hirely/health-check.sh; sudo tail -n 2 /var/log/hirely/health.log` (no output or only RECOVERED is fine), and `sudo /srv/hirely/restore-test.sh`.

## 12. Moving to a new server
See `docs/NEW_SERVER.md` (domain, DNS, HTTPS, Google sign-in origin, and `deploy/migrate-server.sh`).

## 13. Telegram owner alerts: one-time setup
1. In Telegram, message your own bot once from your account (so it can message you back).
2. Find your numeric chat id: message `@userinfobot` (or another id bot) in Telegram; it replies with your id.
3. **PC:** `bash deploy/set-secret.sh ADMIN_TELEGRAM_CHAT_ID` and enter the number. Do not use the bot token in a browser URL; the bot token is already in `.env` through `set-telegram.sh`.
4. **VM:** `sudo systemctl restart hirely-api`. The next DOWN or RECOVERED event reaches you.

## 14. Hardening, outside watchdog and off-site pull (new server)

Scripts in `deploy/`. Nothing here was run against a live server yet: run the steps in order and read each result.

**Run order**

1. New server, as root, after `sudo bash setup-server.sh <domain>` and certbot:
   ```
   sudo bash harden-server.sh --check      # report only, changes nothing
   sudo bash harden-server.sh              # apply (safe to repeat)
   sudo IGNORE_IPS="<your home IP>" bash harden-server.sh   # same, but never ban your own IP
   ```
   Verify: `sudo ufw status verbose`, `sudo fail2ban-client status sshd`, `sudo nginx -t`,
   `curl -s https://<domain>/api/health`, `systemctl status hirely-api`, `cat /etc/cron.d/hirely-server-check`.
   The output also lists password login status. Password login is left ON on purpose (the server owner may need it).
2. Old server, from your PC (Git Bash):
   ```
   TARGET=ubuntu@<old-server-ip> bash deploy/set-alerts.sh        # secrets typed hidden; sends a test message
   TARGET=ubuntu@<old-server-ip> bash deploy/install-watchdog.sh  # cron every 2 minutes, one line only
   ```
   Remove later with `TARGET=... bash deploy/install-watchdog.sh --remove`.
3. Off-site copies, from your PC:
   ```
   SERVER=root@<new-server-ip> bash deploy/pull-backup.sh          # first run: accept the host key by hand
   powershell -NoProfile -ExecutionPolicy Bypass -File deploy\register-pull-backup-task.ps1 -Server root@<new-server-ip>
   ```
   Test the task: `Start-ScheduledTask -TaskName "Hirely pull-backup"`, then read `Hirely-backups\pull.log`.
4. Owner's password login (when the owner has a working key): on the new server set
   `PasswordAuthentication no` in `/etc/ssh/sshd_config.d/10-hirely.conf`, run `sudo sshd -t`, then
   `sudo systemctl reload ssh`. Keep one session open while testing.

**What the alerts mean**

- Watchdog (old server): `https://getmedeployed.in/api/health` must answer 200 with `ok: true`, and the TLS
  certificate must have more than 14 days left. Two failures in a row send one alert, then one reminder per hour, then one recovery message.
  Log: `~/gmd-watchdog.log` on the old server. Settings: `~/.gmd-watchdog.env` (mode 600).
- Server check (new server, every 5 minutes): disk, memory, hirely-api/nginx/postgresql, backup age. Same rules.
  Log: `/var/log/hirely/server-check.log`. It uses the Telegram and SMTP values already in the API `.env`.

**Risks and things to know**

- The firewall allows only 22, 80 and 443. Docker publishes ports around ufw, so check the "Listening on public
  addresses" list in the harden output after any Docker use. The script refuses to enable ufw if sshd is not on port 22.
- fail2ban can ban an IP after repeated failed logins or rate-limit hits. Undo: `sudo fail2ban-client set sshd unbanip <ip>`.
- nginx limits: auth endpoints 30 requests per minute per IP; other API calls 10 per second per IP. Shared mobile networks can hit these. Tune in `/etc/nginx/conf.d/hirely-limits.conf`, then `sudo nginx -t && sudo systemctl reload nginx`.
- The systemd sandbox is applied to hirely-api only when it is running, and reverted automatically if `/api/health` does not answer after the restart. Still read `journalctl -u hirely-api -n 50` after the first run.
- Two monitors watch disk and backups: `health-check.sh` (as the hirely user) and `server-check.sh` (as root). Owners may get two messages for one problem. Keep one of them if that is annoying.
- The outside watchdog only runs on the old server. If the old server itself goes down, nothing alerts you.
- Telegram token and SMTP password are stored in plain text on the old server (`~/.gmd-watchdog.env`, mode 600). Anyone with root on that server can read them.
- `pull-backup.sh` and the scheduled task use `BatchMode`: the SSH key must have no passphrase, or be loaded in ssh-agent. The task runs only while you are logged in.
- Not yet tested: real Telegram and e-mail delivery, `ufw enable` on Ubuntu 26.04, the nginx patch of an existing site, and the systemd sandbox. The watchdog state logic was tested locally with a fake down URL and a local healthy URL.
