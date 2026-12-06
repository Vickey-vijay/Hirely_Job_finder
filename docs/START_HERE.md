# Start here

Hirely reads company career boards, scores each new job from 1 to 10 against a person's resume and preferences, and shows the jobs that fit on the dashboard, with email and optional Telegram alerts. AI is an optional extra paid with credits.

This guide replaces the older Starter, Pro, WhatsApp and Adzuna version. Those are no longer part of the product.

## 1. What is in the product

| Area | Status |
|---|---|
| Two plans: Basic Rs 99 a month and Plus Rs 199 a month | Built. Prices and limits in `api/src/plans.ts` |
| AI Resume Check and Build Score pack: Rs 499 one time, 500 credits, 90 days | Built. Needs an active plan. Never renews |
| AI features: resume check with Build Score, tailored resume, best-jobs pick, team chat | Built. Off until `ANTHROPIC_API_KEY` is set |
| Resume upload, one-question-at-a-time onboarding, supply preview, niche requests | Built |
| Email codes and Google sign-in | Built. Each needs its own credentials |
| Telegram alerts (connected by a one-time link) | Built. Off until the bot token is set |
| WhatsApp | **Coming soon.** No code path, no price. One line on the landing page |
| Adzuna | **Off.** Its API terms do not allow use in a paid product without a written agreement |
| Remote-only feeds | Off |
| Website: landing, pricing, about, legal pages, sign-in, onboarding, jobs, AI resume, team chat, plans, settings, admin | Built. See `docs/TESTING.md` for the manual checklist |

## 2. Run it on your computer

You need Node 22. The database is embedded for development, so no PostgreSQL is needed.

```
cd api
copy .env.example .env        (then set JWT_SECRET to a random string of 32+ characters)
npm install
npm run dev                   API on http://localhost:4000

cd web
npm install
npm run dev                   Website on http://localhost:5173
```

- Sign-in codes are printed in the API console (`[DEV EMAIL] ... login code`) when SMTP is empty.
- With `ALLOW_MOCK_PAYMENTS=true` and no Razorpay keys, purchases are simulated. Every simulated purchase says "Test payment, no money".
- Checks: `cd api && npm test` and `cd web && npm run build`.

## 3. Settings that matter (`api/.env`)

| Setting | What it does |
|---|---|
| `JWT_SECRET` | Required, 32+ characters. Signs sessions |
| `DATABASE_URL` | Required in production (PostgreSQL). Empty on your computer |
| `APP_URL`, `ALLOWED_ORIGINS` | The address of the website, used in links and to block other sites |
| `ADMIN_EMAILS` | Accounts that can open `/admin` and buy with mock payments in production |
| `TESTER_EMAILS` | Listed testers can buy plans and the credit pack with no money (see section 5) |
| `SUPPORT_EMAIL` | Shown for billing, refunds and bugs. Falls back to the first admin email |
| `GOOGLE_CLIENT_ID` | Turns on Google sign-in |
| `SMTP_*`, `MAIL_FROM` | Turns on real email (codes and alerts) |
| `ALLOW_MOCK_PAYMENTS` | `true` only for testing. Keep `false` on the live site |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Real payments |
| `RAZORPAY_PLAN_BASIC`, `RAZORPAY_PLAN_PLUS` | Monthly subscription plan IDs from Razorpay |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, `TELEGRAM_WEBHOOK_SECRET` | Turns on Telegram |
| `ANTHROPIC_API_KEY`, `LLM_MODEL`, `AI_USD_INR` | Turns on AI. Model is `claude-haiku-5-5`; `AI_USD_INR` converts cost (default 90) |
| `BUSINESS_NAME`, `CONTACT_EMAIL`, `BUSINESS_ADDRESS`, `GRIEVANCE_NAME` | Shown on the About, Contact and legal pages. Empty fields show "to be published before launch". Nothing is invented |

## 4. Plans and credits

| | Basic | Plus |
|---|---|---|
| Price | Rs 99 a month | Rs 199 a month |
| Niches (job roles) | 1, can be switched | Up to 3 |
| Scored matches, dashboard, alerts | Yes | Yes |
| AI credits | 20, once, valid 14 days | 50 each billing month, no rollover |

The AI pack is Rs 499 once, for 500 credits valid 90 days. It needs an active plan, is refused if it would take the pack balance above 1,500, and buying again moves unused pack credits to the new expiry date.

Credit costs: resume check with Build Score 3, tailored resume 4, best-jobs pick 4, team chat 1 (short context) or 2 (longer). Hard limits per call are in `api/src/plans.ts` (`AI_CAPS`). A person may start 30 AI actions an hour. A monthly AI ceiling is Rs 40 per person with credits plus Rs 500 (see `/admin`).

The landing page shows the bundle as two separate payments: Basic at Rs 99 for the first month, then Rs 99 a month, and the pack at Rs 499 one time. Nothing is pre-ticked.

Refunds: only the Rs 99 Basic price is refunded, and only under the 7-day coverage rule or the niche rule in the refund policy. AI credits are never refunded.

## 5. Payments and test purchases

Three ways a purchase can happen, decided by the server:

1. **Real payments** (Razorpay keys set). Subscriptions for plans, a one-time order for the pack. Razorpay checks every signature.
2. **Mock payments** (`ALLOW_MOCK_PAYMENTS=true`, no keys). Purchases are simulated and labelled "Test payment, no money".
3. **Production mock** is owner-only: in production, mock payments work only for `ADMIN_EMAILS`. Everyone else sees "Payments are not switched on yet".

Listed testers (`TESTER_EMAILS`) can buy plans and the credit pack with no money while mock payments are on. AI answers still need an Anthropic key on the server. Leave `TESTER_EMAILS` empty before taking real payments.

Before taking real money:
- Create the two monthly plans in the Razorpay dashboard (Basic Rs 99, Plus Rs 199, both GST inclusive) and put their IDs in `.env`. A plan's price cannot be edited later, so create new plans for any change.
- Set `RAZORPAY_WEBHOOK_SECRET` and point the Razorpay webhook at `APP_URL/api/webhooks/razorpay`.
- Make one real Rs 99 purchase with your own UPI, check the Plans page, then stop the renewal.
- Set `ALLOW_MOCK_PAYMENTS=false` and empty `TESTER_EMAILS`.
- If Razorpay Subscriptions is not yet approved for the account, leave the plan IDs empty and set `BILLING_MODE=pass`. Plans then sell as one-time 30-day passes and the wording on the site changes to match.

## 6. Sign-in

- Google: create an OAuth Web client, add the website address as an authorised origin, and set `GOOGLE_CLIENT_ID`.
- Email codes: any SMTP provider. Codes are valid for 10 minutes, and there are limits per email and per day (`EMAIL_CODES_PER_DAY`).
- Both sign-in methods record the Terms and Privacy Policy version. Changing the terms text means reviewing `TERMS_VERSION` in both `api/src/legal.ts` and `web/src/terms.ts`.

## 7. Job sources

Company career boards only, managed in `/admin` (add a board by its kind and token, turn it on or off, see failures). Before adding any new kind of source, read its terms. Remote-job feeds and Adzuna are off.

## 8. Telegram

Create a bot with BotFather, set the token, username and webhook secret. A person connects in Settings with a one-time link that lasts 30 minutes. Telegram is off everywhere if the token is empty.

## 9. Deploying

See `docs/VPS_DEPLOY.md` and `deploy/setup-server.sh`. The server copy of `.env` must follow section 3 with `NODE_ENV=production`, PostgreSQL and `ALLOW_MOCK_PAYMENTS=false`. Mock payments in production are owner-only, and the API prints a warning at start if they are on.

## 10. Admin page (`/admin`, for `ADMIN_EMAILS`)

- **Overview**: users, subscribers, revenue this month, jobs, matches and alerts for the last 24 hours.
- **AI spend**: this month against the ceiling. AI pauses itself when the ceiling is reached.
- **Niche requests**: when someone asks for a niche we do not cover, it appears here, and support is emailed. When you add the niche, press "Mark added". The person is then emailed. Only mark it once the niche is live.
- **Job sources** and **latest users**.

## 11. Daily checks

- `/admin`: failed alerts in the last 24 hours, failing sources, and open niche requests.
- Mail inbox: support emails about billing and refunds. Reply within 48 hours.
- Razorpay dashboard: failed renewals and disputes.

## 12. Open decisions for the founder

- The bundle price: the spec writes "Rs 599 = 99 monthly + 499 one-time", but 99 + 499 is 598. The site shows the two parts and no total until this is decided.
- The terms text changed on 29 November 2026 but `TERMS_VERSION` was not bumped. Decide whether existing sign-ins must accept again.
- The dashboard "Saved" tab is not in the API. Only New, Applied and Not for me exist.
- WhatsApp is "coming soon" only. Nothing about WhatsApp is priced or built.
- The AI pack and the Plus credit amounts are provisional until the AI cost review is done.

## 13. Where to read code

| File | What it does |
|---|---|
| `api/src/plans.ts` | Plans, limits, credit costs, pack rules |
| `api/src/billing.ts` | Checkout, confirmation, webhooks, renewals, pack purchases |
| `api/src/credits.ts` | Credit grants, reservations, spend order, expiry |
| `api/src/routes.ts`, `api/src/routes-relaunch.ts` | Every HTTP route |
| `api/src/intake/` | The onboarding questions and their checks |
| `api/src/match.ts`, `api/src/pipeline.ts` | Scoring and the job worker |
| `api/src/chat.ts`, `api/src/llm.ts`, `api/src/ai-run.ts` | AI calls, chat safety and the spend guard |
| `web/src/api.ts` | Every call the website makes |
| `docs/TESTING.md` | The manual test checklist for testers |
