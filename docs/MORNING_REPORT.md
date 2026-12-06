# Morning report, 6 Dec 2026

## Live now
- https://getmedeployed.in (new design) and https://admin.getmedeployed.in.
- Database backed up just before the deploy. Telemetry migration `010` applied. 2 users and 10,145 jobs in place.
- Code pushed to `feat/v1-full-product` (PR #6, not merged).

## Done overnight
| Area | What changed |
|---|---|
| Design | One plain column, larger text, menu Home / Jobs / AI tools / Ask / Account. Rules used: `docs/DESIGN.md` |
| Telemetry | Sign-ins with IP, button presses, active and returning users, funnel, AI use and cost, CSV export. Admin site, Analytics |
| Security | Sign-in lockout, stricter origin checks, firewall, fail2ban, rate limits, automatic updates, 18+ confirmation |
| Money bugs | Fixed a double charge on resume tailoring, and trial credits left behind after a revoke |
| Down alerts | A watchdog on the old server checks the site every 2 minutes. **It cannot message you yet (step 1)** |
| Gateway pages | Pricing, Terms, Privacy, Refunds, Contact, About |

## Checked, and not checked
- Checked: API tests (152 of 152), web build, public pages return 200, health OK, admin data refused without sign-in, telemetry accepts our site and rejects another origin, sign-in and pricing screens viewed.
- **Not checked: a real Google sign-in on the new design**, the signed-in screens and admin Analytics with live data (tested only with test data), the Razorpay checkout, screen readers.
- The local web dev server on your laptop was stopped so the build could run.

## Your steps, in order
Run these in PowerShell, from the project folder. Type passwords and tokens only when a script asks; they stay hidden. (Plain `bash` in PowerShell opens WSL, so the full Git Bash path is used.)

**1. Down alerts** (choose e-mail: host `smtp.hostinger.com`, port `465`, user and sender `support@getmedeployed.in`)
```powershell
$env:TARGET='ubuntu@35.226.195.159'; $env:SSH_KEY="C:/Users/Vicke/.ssh/ssh-key.key"; & "C:\Program Files\Git\bin\bash.exe" deploy/set-alerts.sh
```
A mailbox and a website at the same provider can fail together, so Telegram is the better channel once you have a new token and your chat ID.

**2. Website e-mail**
```powershell
$env:SERVER='root@187.77.159.77'; $env:SSH_KEY="C:/Users/Vicke/.ssh/ramesh_server2"; & "C:\Program Files\Git\bin\bash.exe" deploy/set-mail.sh
```

**3. Telegram.** First revoke the old token (BotFather, `/revoke`): it was pasted in chat.
```powershell
$env:SERVER='root@187.77.159.77'; $env:SSH_KEY="C:/Users/Vicke/.ssh/ramesh_server2"; & "C:\Program Files\Git\bin\bash.exe" deploy/set-telegram.sh getmedeployedbot
```

**4. AI key** (Haiku only). With the key on, uploading a resume also makes a short Haiku read that suggests 4 to 8 roles, including senior, AI and architect titles. It costs no user credits. Upload the resume again after adding the key.
```powershell
$env:SERVER='root@187.77.159.77'; $env:SSH_KEY="C:/Users/Vicke/.ssh/ramesh_server2"; & "C:\Program Files\Git\bin\bash.exe" deploy/set-secret.sh ANTHROPIC_API_KEY
```

**5. Try it:** sign in with Google, then open the admin site and look at Analytics.

**6. Testers:** the Google app is still in Testing, so only listed test users can sign in. Add people, or publish the app, before sharing coupons.

## Before 8 Dec
- The pricing page promises Telegram alerts, a daily e-mail and AI credits. All three are off until steps 2 to 4.
- Turn on 2-step verification on the admin Google account.
- Ask Ramesh to change the server password (it was shared in chat and sat in a plain file).
- Backups exist only on the server. Set up the copy to your laptop (`docs/OPERATIONS.md`).
- Check that the job sources allow commercial use.

## Before taking any money (payments stay OFF)
- **Ownership:** if your client owns it, they must really own it: domain and hosting in their name, their payment KYC, their name and address on the site, and a written agreement under which you invoice them. Details: `docs/LAUNCH_PLAN_8DEC.md`.
- **HCL:** read your contract and get written permission. A client arrangement does not remove this. Speak to a CA and a lawyer.
- Razorpay also needs a business address and a grievance contact name. Both are empty on purpose.
- Confirm the refund wording: card and manual UPI have different rules today.

## Decisions made without your review
- Sign-in lockout: 10 tries per e-mail, 30 per IP, in 15 minutes. At most 3 AI requests at once per person.
- Data kept: full sign-in IP 180 days, raw usage events 90 days, then daily totals.
- The redesign went ahead although Opus advised cutting it for the date, because you asked for it.
