# Launch checklist

Two stages. Stage A is tonight: 10 to 20 free reviewers. Stage B is taking money, and it does not start until Stage A is done and the Razorpay work is finished or the manual-payment work below is complete.

Owners: **Founder** = the account owner (you). **Ramesh** = whoever gave us the VM. **Dev** = the developer (Claude or a teammate) who works in this repo. Items marked *API* need code in `api/` and are owned by the API work, not by the scripts in `deploy/`.

Status column: fill in `done`, `open` or `n/a` with the date. Do not tick a box you have not seen working.

---

## Stage A: before inviting 10 to 20 free reviewers

### A1. Server and HTTPS
| # | Check | Owner | How to verify | Status |
|---|---|---|---|---|
| A1.1 | Domain (`.tech` or `.cloud`, from Hostinger) points to the VM | Founder | `nslookup <domain> 8.8.8.8` shows the VM IP | |
| A1.2 | HTTPS works with a valid certificate | Dev | `curl -sI https://<domain>` returns `HTTP/2 200` and no certificate error | |
| A1.3 | Certificate renewal is automatic | Dev | `sudo certbot renew --dry-run` passes | |
| A1.4 | Secrets only in the server env file, mode 600 | Dev | `sudo stat -c '%a %U' /srv/hirely/api/.env` prints `600 hirely` (do not print the file) | |
| A1.5 | `NODE_ENV=production` | Dev | `sudo grep -c '^NODE_ENV=production$' /srv/hirely/api/.env` prints `1` | |
| A1.6 | `ADMIN_EMAILS` and `TESTER_EMAILS` set | Founder | Sign in with the admin email, open `/admin`; a non-admin account does not see it | |
| A1.7 | Mock payments refused for everyone else | Dev | Signed in as a normal (non-admin, non-tester) account, a plan purchase is refused. *API* test | |
| A1.8 | Razorpay off | Dev | `RAZORPAY_KEY_ID` empty in `.env` | |
| A1.9 | Manual pay hidden | Dev | `PAY_WHATSAPP` is not set. The pricing page shows no WhatsApp or UPI option | |
| A1.10 | Swap of 1 GB on the VM | Ramesh | `swapon --show` lists `/swapfile` (setup-server.sh creates it) | |
| A1.11 | API restarts itself | Dev | `systemctl show hirely-api -p Restart` prints `Restart=always` | |
| A1.12 | journald capped at 200 MB | Dev | `/etc/systemd/journald.conf.d/hirely.conf` contains `SystemMaxUse=200M` | |

### A2. Access and reviewers
| # | Check | Owner | How to verify | Status |
|---|---|---|---|---|
| A2.1 | Admin grant by email, method `free`, writes an audit row | Dev | *API*: grant a test account from `/admin`, audit row appears | |
| A2.2 | Licence codes ship tonight only if built AND their concurrency and one-per-account tests pass. Otherwise grant by email | Founder | Decision recorded here: [ ] codes  [ ] email grants only | |
| A2.3 | Per-user AI action limits enforced (30 an hour, 100 a day; failed actions count) and the monthly global spend ceiling | Dev | *API*: a test account hits the cap and gets a clear message | |
| A2.4 | Signup and login rate limits on | Dev | *API*: repeated wrong codes are blocked | |

### A3. Data safety
| # | Check | Owner | How to verify | Status |
|---|---|---|---|---|
| A3.1 | Nightly `pg_dump` runs | Dev | `sudo tail -n 3 /var/log/hirely/backup.log` shows `backup ok` | |
| A3.2 | Off-VM encrypted copy exists | Founder | `BACKUP_AGE_RECIPIENT` set; `bash deploy/pull-backup.sh` on your PC brings files down | |
| A3.3 | ONE test restore done before launch | Dev | `sudo /srv/hirely/restore-test.sh` prints `PASS` | |
| A3.4 | Health check runs every 5 minutes | Dev | `sudo tail -n 3 /var/log/hirely/health.log` (empty or FAIL lines only) | |
| A3.5 | Owner gets Telegram alert when down | Founder | Stop the API for a test (`sudo systemctl stop hirely-api`, wait 11 minutes, start again). A DOWN then RECOVERED message arrives | |
| A3.6 | Outside uptime monitor pings `/api/health` | Founder | Free monitor shows green (see `docs/OPERATIONS.md` section 4) | |

### A4. Observability
| # | Check | Owner | How to verify | Status |
|---|---|---|---|---|
| A4.1 | `/api/health` is cheap (SELECT 1, last collection time, version) | Dev | *API*: returns those three values, no user data | |
| A4.2 | One JSON log line per request, route pattern only, no e-mails, tokens, bodies or query strings | Dev | *API*: `sudo journalctl -u hirely-api -n 20` shows no addresses | |
| A4.3 | Caller `X-Request-Id` accepted only if it matches `^[A-Za-z0-9-]{8,64}$` | Dev | *API*: a bad id is replaced | |
| A4.4 | Server error table exists and fills | Dev | *API* | |
| A4.5 | nginx access log has no query strings | Dev | `sudo tail -n 2 /var/log/nginx/hirely-access.log` shows paths without `?` | |

### A5. Feedback and legal pages
| # | Check | Owner | How to verify | Status |
|---|---|---|---|---|
| A5.1 | Feedback form and its admin list are live. Nothing is published | Dev | *API*: submit a test comment; it shows only in `/admin` | |
| A5.2 | Privacy policy, Terms and Contact/grievance page are live | Founder | Pages open; the policy names the AI provider and the server location (fill the blanks) | |
| A5.3 | Account deletion works | Dev | *API*: delete a test account; its events and feedback are gone | |
| A5.4 | Analytics switch in Settings; notice at signup; DNT and Sec-GPC respected | Dev | *API* | |
| A5.5 | Reviewer messaging: no reviews required, no positive review required | Founder | Read the invite text. It must not tie free access to a review | |

### A6. Release gate
| # | Check | Owner | How to verify | Status |
|---|---|---|---|---|
| A6.1 | Migrations apply cleanly on a fresh database | Dev | `cd api && npm test` (PGlite fresh DB) passes | |
| A6.2 | All tests pass | Dev | `cd api && npm test` | |
| A6.3 | Web build passes | Dev | `cd web && npm run build` | |
| A6.4 | Release pushed and health-checked; rollback tested on a dry run | Dev | `bash deploy/push.sh` prints `API healthy`; `sudo /srv/hirely/rollback.sh` (no `--yes`) prints a dry run | |

**Invite reviewers only when every A item is `done` or has a decision written next to it.**

---

## Stage B: before taking money (WhatsApp or UPI, and later Razorpay)

Do not start this stage until the manual payment work is complete. The manual route is India only.

| # | Item | Owner | Notes |
|---|---|---|---|
| B1 | Order code (for example `GMD-7K3QPX`, six symbols) in the WhatsApp message and the UPI note | Dev | *API* |
| B2 | Reference required for UPI and bank, trimmed, uppercased, unique per method | Dev | *API*. The 12-digit UTR is the reference |
| B3 | Access granted only after the founder sees the credit in his own bank or UPI app. Never from a screenshot | Founder | Process, written in `docs/OPERATIONS.md` section 8 |
| B4 | Receipt page with a sequential receipt number, IST date, account email, item, amount, method, reference and "Paid to: <founder legal name>". No "tax invoice", no GSTIN | Dev | *API* |
| B5 | Refund policy page and the refund rule shown before payment and on the receipt | Founder | Full refund within 7 days if no AI credits used. Refunds only to the same UPI ID or account, within 7 working days |
| B6 | Ledger table is append-only, kept 8 years, excluded from the 180-day cleanup. Account deletion anonymizes ledger rows | Dev | *API*. Say it in the privacy policy |
| B7 | Seller name, address and grievance officer shown (Consumer Protection (E-Commerce) Rules, 2020) | Founder | Grievance officer acknowledges within 48 hours and resolves within 1 month |
| B8 | Price shown in full: "Rs 99, no extra charges" | Dev | *API* / *web* |
| B9 | Monthly reconciliation of the ledger against the bank statement. Admin page shows a month total | Founder | Do it on the first working days of each month |
| B10 | Spoken to a Chartered Accountant. Not legal advice in this repo | Founder | Also track total turnover; GST registration is needed above Rs 20 lakh aggregate turnover for services |
| B11 | Preferably a separate WhatsApp Business number and a current account | Founder | Heavy credits into a personal savings account can get it flagged. If you must use your personal number, accept it is public |
| B12 | India-only gating: manual pay hidden for people abroad | Dev | *API* |
| B13 | No pre-ticked boxes; UPI ID as copyable text; QR image not used | Dev | *web* |
| B14 | Razorpay live: hide WhatsApp; existing manual plans run to expiry with no automatic conversion | Dev | *API* |
| B15 | Analytics moved to non-pre-ticked opt-in before May 2027 (DPDP duties start about then) | Founder | Calendar reminder |

---

## Who does what on launch night (short)
1. Ramesh: confirm the VM, swap, firewall (ports 22, 80, 443 only).
2. Founder: DNS A record, Google origin, `ADMIN_EMAILS`, `TESTER_EMAILS`, Telegram bot and chat id, off-VM backup key.
3. Dev: `setup-server.sh`, `push.sh`, certbot, health check, restore test, smoke test (sign in, onboarding, jobs page, one feedback comment, account deletion on a test account).
4. Founder: send reviewer invites by name, not in a public post.
