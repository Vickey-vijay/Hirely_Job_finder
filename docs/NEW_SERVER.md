# New server, new domain, and moving the data

This covers: a Hostinger domain ending `.tech` or `.cloud`, a fresh VM (Ramesh's server), DNS, HTTPS, the Google sign-in change, and moving the database and settings from the old server. Commands run where the text says: **on your PC** (Git Bash, repo root) or **on the VM** (over SSH, as a user with sudo). Never paste a secret into chat.

---

## 1. Pick and claim the domain (Founder, Hostinger hPanel)
1. Choose a name: `getmedeployed.tech` or `getmedeployed.cloud` (check what is free in hPanel).
2. Read the free-period terms in hPanel before you accept: the free year, what renews and at what price, and whether WHOIS privacy is included. Do not accept a paid add-on by mistake.
3. Note the domain in one place (password manager). Turn on auto-renew only after you know the renewal price.

## 2. The VM (Ramesh)
Ask Ramesh for these facts and write them down. They are needed for the privacy policy:
- **Server location:** country and data centre (fill in the policy's "server location" line from this).
- IP address, SSH user (for example `ubuntu`), and that key login works.
- RAM: 1 GB minimum, 2 GB preferred. Disk: 20 GB or more. OS: Ubuntu 22.04/24.04 or Debian 12.

On the VM (first login):
```
sudo apt update && sudo apt install -y nginx certbot python3-certbot-nginx postgresql ufw
sudo ufw allow OpenSSH && sudo ufw allow 'Nginx Full' && sudo ufw --force enable
```
Check that `ssh` still works in a second window before you close the first one. Port 4100 (or your `APP_PORT`) must NOT be open to the internet; the API is only reached through nginx.

Node 22 (needed to run the API). Use the NodeSource setup for Node 22, then:
```
node -v        # must print v22.x
```

## 3. DNS at Hostinger (Founder)
In hPanel, open the domain's DNS zone and make these records:

| Type | Name | Points to | TTL |
|---|---|---|---|
| A | `@` | VM IP | 300 while you test, 3600 later |
| A | `www` | VM IP | same (optional; if used, add it to certbot too) |

- Delete the default parking records that point somewhere else (Hostinger adds some on new domains). Two A records for `@` to different IPs break the site.
- Do not add an AAAA record unless the VM has IPv6 working.
- Wait for propagation (minutes to a few hours). Check from your PC without any personal data:
```
nslookup getmedeployed.tech 8.8.8.8
```
It must print the VM IP.

## 4. Upload the scripts and set up the server (Dev)
From your PC, copy the `deploy/` folder once (this is not the app upload; the app comes in step 6):
```
scp -r -i ~/.ssh/ssh-key.key deploy ubuntu@<VM-IP>:/tmp/hirely-deploy
```
On the VM:
```
sudo DOMAIN=getmedeployed.tech OWNER_EMAILS=you@example.com bash /tmp/hirely-deploy/setup-server.sh
```
- `APP_PORT` is optional (default 4100). The script refuses a port another program is using. Other sites on the VM are not touched.
- A fresh install writes `/srv/hirely/api/.env` (mode 600). Fill in the empty settings with `deploy/set-secret.sh` from your PC (the value is typed hidden and sent over SSH), or with `sudoedit /srv/hirely/api/.env` on the VM. Then `sudo systemctl restart hirely-api`.
- Settings that must be set for this domain: `APP_URL` and `ALLOWED_ORIGINS` (set by the script to `https://<domain>`), `ADMIN_EMAILS`, `TESTER_EMAILS`, `BUSINESS_NAME`, `CONTACT_EMAIL`, `GRIEVANCE_NAME`, `BUSINESS_ADDRESS`.

## 5. HTTPS (Dev, on the VM)
Only after the DNS record in step 3 resolves to this VM:
```
sudo certbot --nginx -d getmedeployed.tech            # add  -d www.getmedeployed.tech  if you made the www record
```
Choose the option that redirects HTTP to HTTPS. Then check:
```
sudo certbot renew --dry-run                          # automatic renewal works
systemctl list-timers | grep certbot                  # the renewal timer is scheduled
curl -sI https://getmedeployed.tech | head -n 8       # HTTP/2 200, Strict-Transport-Security present
```

## 6. Upload the app (Dev, on your PC)
```
SERVER=ubuntu@<VM-IP> APP_PORT=4100 DOMAIN=getmedeployed.tech bash deploy/push.sh
```
`push.sh` runs the tests and the build first. If the new API fails its health check it puts the previous release back automatically. Then check `https://getmedeployed.tech/api/health` shows `ok`.

## 7. Google sign-in: add the new origin (Founder, in Google Cloud Console)
Google sign-in only works from origins you list. Keep the old origin until the move is finished.
1. Google Cloud Console, your project, **APIs & Services → Credentials**, open the **OAuth 2.0 Client ID** (type Web application).
2. **Authorized JavaScript origins:** add `https://getmedeployed.tech` (and `https://www.getmedeployed.tech` if used). Do not add a path; origins have no trailing slash.
3. **Authorized redirect URIs:** add the same origin if the list asks for one (the sign-in button itself does not need a redirect URI).
4. **OAuth consent screen → Authorized domains:** add `getmedeployed.tech` if Google asks for it.
5. Save. Changes can take a few minutes. Test in a private browser window.
6. Do NOT paste the client secret anywhere. The client ID is public and stays the same, so `GOOGLE_CLIENT_ID` in `.env` does not change.

The site's Content Security Policy already allows `accounts.google.com`. Nothing else changes in `deploy/nginx-hirely.conf`, except the script hash rule if the inline theme script changes (see the comment in that file).

## 8. Move the data from the old server (Dev, with Founder present)
Dry run first. It connects to nothing:
```
OLD_SERVER=ubuntu@<old-IP> NEW_SERVER=ubuntu@<VM-IP> NEW_DOMAIN=getmedeployed.tech bash deploy/migrate-server.sh
```
Read the plan. Then the real move, in a quiet hour, announced to reviewers first:
```
OLD_SERVER=... NEW_SERVER=... NEW_DOMAIN=getmedeployed.tech CONFIRM_DOWNTIME=yes bash deploy/migrate-server.sh --apply
```
What it does: stops the OLD API, copies the database (streamed, not saved on your PC), copies the settings file (secrets are not printed; the new server keeps its own database password and the old JWT secret so people stay signed in), checks that every table has the same number of rows on both servers, then starts the NEW API and checks its health. If the counts differ, it stops before the new API starts.

Then:
1. Switch the DNS A record (step 3) to the new IP, lower the TTL first, a day ahead if you can.
2. Keep the OLD server stopped (not deleted) for 14 days.
3. Remove the old server's `hirely-api` autostart after 14 days (`sudo systemctl disable hirely-api` on the old server) and then delete the server when Ramesh and you agree.

## 9. Roll back the move
- **Before the DNS switch:** nothing to do. Start the old API again if it is stopped: `sudo systemctl start hirely-api` on the old server.
- **After the DNS switch:** point the A record back to the old IP, then on the old server `sudo systemctl start hirely-api`. Anyone who signed up or paid on the NEW server after the switch is NOT in the old database. Export their list from the new server first (ask the Dev) and decide with the Founder before rolling back.

## 10. Checks after the move
- `curl -sI https://<domain>` shows the security headers (`X-Frame-Options`, `Content-Security-Policy`, `Strict-Transport-Security`).
- `curl -s https://<domain>/api/health` shows ok.
- Sign in with an email code and with Google on the new domain.
- `sudo /srv/hirely/health-check.sh` runs without printing secrets and writes no FAIL line to `/var/log/hirely/health.log`.
- `sudo /srv/hirely/restore-test.sh` prints PASS.
- Run `sudo /srv/hirely/backup.sh` once by hand and read the last line.

## 11. The admin site (ADMIN_HOST, e.g. admin.getmedeployed.in)
The owner's screens (overview, users with mobile numbers, coupons, payments, analytics, feedback, error log, audit log, job sources) live on their own host name, so the main site has no admin link. Until this section is done, leave `ADMIN_HOST` empty: admin stays at `/admin` on the main site, as today.

**Order matters:** create the DNS record and the certificate first, then set `ADMIN_HOST`, then start the nginx block.

1. **DNS (Founder, Hostinger hPanel):** add an A record, name `admin`, pointing to the VM IP (same IP as `@`). TTL 300 while testing. Check from your PC with no personal data: `nslookup admin.getmedeployed.in 8.8.8.8` must print the VM IP.
2. **Google sign-in (Founder, Google Cloud Console):** in the same OAuth Web client as section 7, add `https://admin.getmedeployed.in` to **Authorized JavaScript origins**. Without it, Google sign-in on the admin host shows an error. The email code still works.
3. **Environment (Dev, on the VM, in the API's `.env`):** add one line, a host name only, no scheme or slash:
   ```
   ADMIN_HOST=admin.getmedeployed.in
   ```
   The app then accepts `https://admin.getmedeployed.in` as an origin on its own, so `ALLOWED_ORIGINS` does not need it. Restart the API. Check the line with `grep ADMIN_HOST` and never print the whole file. Keep the value out of chat and screenshots.
4. **nginx (Dev, on the VM):** copy `deploy/nginx-hirely-admin.conf` to `/etc/nginx/sites-available/hirely-admin`, replace the two placeholders, enable it and reload (the commands are at the top of that file). Then get the certificate: `sudo certbot --nginx -d admin.getmedeployed.in`. The file uses the same security headers as the main site and adds `X-Robots-Tag: noindex`.
5. **Check (Dev):**
   - `curl -s https://admin.getmedeployed.in/api/admin/overview` returns `{"error":"unauthenticated"}` or `forbidden`, never data.
   - `curl -s -H "Host: <main domain>" https://<main domain>/api/admin/overview` returns `{"error":"not_found"}`, even when signed in as the owner.
   - Open the admin host in a browser: only the sign-in and the admin screens, no member navigation. Sign in with the owner email (ADMIN_EMAILS).
   - Open the main site: there is no Admin link, and `/admin` goes to the home page.
6. **Session cookies** have no Domain attribute, so a sign-in on the admin host does not reach the main site, and the other way round.

**Rollback:** remove the `ADMIN_HOST` line, restart the API, and the admin screens are back at `/admin` on the main site. Nothing else changes.
