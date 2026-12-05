# Handoff (6 Dec 2026). Launch target: 8 Dec 2026.
## State
- LIVE: https://getmedeployed.in (www redirects) and https://admin.getmedeployed.in. Server root@187.77.159.77 (Hostinger VPS, 4 GB, Ubuntu 26.04, Node 22, Postgres 18, nginx, certbot). Key ~/.ssh/ramesh_server2. App in /srv/hirely, service hirely-api (port 4100), settings /srv/hirely/api/.env.
- Publish: SERVER=root@187.77.159.77 SSH_KEY=~/.ssh/ramesh_server2 bash deploy/push.sh
- Old server ubuntu@35.226.195.159 (key ~/.ssh/ssh-key.key, 1 GB, shared with other apps). Do not disturb its other apps.
- Branch feat/v1-full-product (PR #6). 131 API tests passed at last deploy.
- Off until the owner adds secrets: email (deploy/set-mail.sh), Telegram (deploy/set-telegram.sh, old token must be revoked), AI key (set-secret.sh ANTHROPIC_API_KEY), payments. Google app in Testing mode; founder tests sign-in.
## Rules
- Never publish a person's name or address on the site without the founder's word. No invented business details. No third-party trackers. No secrets in git or chat. Do not accept terms or create accounts for the founder.
## Request (6 Dec, founder asleep; wants it done by morning)
Minimal, easy, readable redesign (features unchanged), based on published design principles; full telemetry (logins and their addresses, clicks, AI use and cost, return visits); alert when the server goes down; security hardening (founder authorised work on the new server); clean pricing and policy pages for payment-gateway review; ownership: founder says their client will own and run it and pay the founder monthly (domain is in the founder's name).
## Tonight
- [x] Opus launch decisions -> docs/LAUNCH_PLAN_8DEC.md
- [x] Telemetry + app security (api/**)
- [x] Watchdog alerts + server hardening (deploy/**), applied to servers
- [ ] Redesign (web/**) + admin analytics screens
- [ ] Test, fix, deploy to new server, verify, push
- [ ] Morning report -> docs/MORNING_REPORT.md (then delete the retry cron)
## Older open items
AI pack double charge under parallel requests, admin revoke leaves 20 AI credits, admin tab bar overflow, off-server backups, react-router/vite upgrades.
