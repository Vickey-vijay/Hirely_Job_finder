# getmedeployed.in: domain, email and Telegram

Checked 29 Nov 2026. Prices and free limits change, so confirm on each checkout page.

## 1. Buy the domain
A `.in` domain cannot be created for free. It has to be registered with a seller and renewed every year.
- getmedeployed.in, getmedeployed.co.in and getmedeployed.com showed as unregistered. This is not a trademark check: search the name on https://tmrsearch.ipindia.gov.in (classes 9, 35, 42) and on https://www.mca.gov.in first.
- Domain India lists `.in` at Rs 575 first year and Rs 625 renewal, plus 18% GST (about Rs 679, then Rs 738 a year). Price list dated 19 Sep 2026: https://domainindia.com/support/kb/domain-registration-fees
- Rs 1 offers from large sellers usually need a 3-year purchase. Compare the 3-year total, not the first year.
- Buy only the domain. No website builder, hosting or paid SSL. WHOIS privacy for `.in` should not cost extra. Turn on auto-renew.
- `.in` registration may ask for identity verification (KYC). Only you do that.

## 2. Point it at the server
1. In Google Cloud, open VPC network, then IP addresses, and make sure `35.226.195.159` is **Static**. If it is "Ephemeral", reserve it. Otherwise the site can stop working after a server restart.
2. At your domain seller, add DNS records:
   - type `A`, name `@`, value `35.226.195.159`
   - type `A`, name `www`, value `35.226.195.159`
3. Tell Claude (or follow START_HERE.md): the web server name, the HTTPS certificate, `APP_URL`, `ALLOWED_ORIGINS`, and the new address in Google sign-in all need to change together.

## 3. Email
Two different jobs:

| Job | Address | Suggested service |
|---|---|---|
| People write to you, you reply | support@getmedeployed.in | A real mailbox. Zoho Mail has a free plan with your own domain (webmail only; check the current limits) or a cheap paid plan |
| The app sends codes, alerts, summaries | alerts@getmedeployed.in | A sending service with SMTP: Brevo (free tier, about 300 a day when last checked) to start; Amazon SES later (about $0.10 per 1,000) |

Do not plan on replying through a personal Gmail "Send mail as": Google says it removes that for outside accounts from January 2027 (https://support.google.com/mail/answer/17101213).
Cloudflare Email Routing is free but only receives and forwards; it cannot send your replies.

### Steps
1. Sign up for the mailbox service, add getmedeployed.in, and create `support@`.
2. It shows DNS records to add: MX (receiving), SPF and DKIM. Add them at your domain seller exactly as shown.
3. Sign up for the sending service, add the same domain, and add its DKIM records.
4. A domain must have **only one SPF record**. Combine both services in one line, for example `v=spf1 include:<mailbox service> include:<sending service> ~all`, using the values they give you.
5. Add a DMARC record: type `TXT`, name `_dmarc`, value `v=DMARC1; p=none; rua=mailto:support@getmedeployed.in`.
6. Put the sending details on the server. Run one at a time and paste each value when asked:

```bash
bash deploy/set-secret.sh SMTP_HOST
```
```bash
bash deploy/set-secret.sh SMTP_PORT
```
```bash
bash deploy/set-secret.sh SMTP_USER
```
```bash
bash deploy/set-secret.sh SMTP_PASS
```
For `MAIL_FROM`, paste including the quotes: `"Get Me Deployed <alerts@getmedeployed.in>"`
```bash
bash deploy/set-secret.sh MAIL_FROM
```
```bash
bash deploy/set-secret.sh SUPPORT_EMAIL
```
Check `api/.env.example` if a setting name is rejected at start-up.
7. Send yourself a sign-in code and check it does not land in spam.

Until the domain exists, new-niche requests are stored and shown on the Admin page, but no email is sent.

## 4. Telegram bot (@getmedeployedbot)
1. **Replace the token first.** It was pasted into a chat. In BotFather send `/revoke`, choose the bot, and keep the new token private.
2. Run this and paste the new token when asked (it stays hidden):
```bash
bash deploy/set-telegram.sh getmedeployedbot
```
3. On the website: Settings, then Connect Telegram.

### Bot profile (in BotFather). Files are in the `brand/` folder.
| BotFather command | Use |
|---|---|
| `/setuserpic` | `brand/telegram-bot-photo.png` |
| `/setname` | Get Me Deployed |
| `/setabouttext` | Job and internship alerts that fit your resume. |
| `/setdescription` | I send you the jobs and internships that match your resume, scored 1 to 10 with reasons. Connect me from Settings on the website. Send /stop to switch alerts off. |
| `/setcommands` | `start - Connect alerts` and, on a new line, `stop - Turn alerts off` |
| Edit Bot, then Edit Description Picture | `brand/telegram-description-picture.png` |

Promotions: only to people who ticked the offers box, at most one a week. Sending promotions is not built yet.

## 5. What is a grievance officer?
It is not a letter. It is a **named person who receives complaints** about the service or about personal data. Indian e-commerce and data-protection rules ask online services to publish a name and contact for this. For a one-person business it can be you.

Publish on the Contact page: business name, your name as grievance officer, support@getmedeployed.in, and a business address. The address is public, so think before using your home address. Ask a chartered accountant or lawyer which rules and response times apply to you.

Set them with:
```bash
bash deploy/set-secret.sh GRIEVANCE_NAME
```
```bash
bash deploy/set-secret.sh BUSINESS_ADDRESS
```
```bash
bash deploy/set-secret.sh CONTACT_EMAIL
```
