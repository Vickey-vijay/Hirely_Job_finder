# Product plan (team review, 29 Nov 2026)

Inputs: product/growth, UX, architecture, security and finance reviews, then an Opus business-lead decision. This is the build spec.

## Plans (INR only at launch, GST inclusive)
| | Basic Rs 99/month | Plus Rs 199/month |
|---|---|---|
| Active niches | 1 (can be switched) | up to 3 |
| Rule-based 1-10 score with reasons, dashboard (apply, save, hide) | yes | yes |
| Morning email summary; new-match emails bundled at most every 2 hours; optional Telegram | yes | yes |
| AI | none at all | below |
| AI resume check | - | 20 / month |
| AI tailored resume (never adds facts) | - | 20 / month |
| AI best-jobs picker (ranks and explains) | - | 60 / month, 3 / day |
| AI chat: build my resume, interview doubts | - | 200 messages / month, 30 / day |

- Show limits as counts per action with the reset date, never "credits".
- At a limit: say so and show the reset date. A one-time top-up pack (suggested Rs 49) is **later**.
- WhatsApp: no price, no code path. One line only: "WhatsApp alerts: coming soon".
- Users keep their own "alerts per day" setting (1 to 10).

## AI cost control
- Model: Claude Haiku 5.5 only ($0.10 in, $0.50 out per million tokens). Worst-case Plus user about Rs 37 a month.
- No AI call before payment, and none for Basic.
- Ledger of every call; hidden ceiling Rs 40 per user per month; global monthly cap = Rs 40 x active Plus users + Rs 500.
- Chat history capped (about 8k tokens). Resume and job text are untrusted data, never instructions.

## Resume intake
Rule-based reading of the resume, then a one-question-at-a-time chat pre-filled with "We found X. Right?": target role(s), field, total years, years in the field (when unclear), skills, current country, work countries, sponsorship (only for another country), remote/hybrid/on-site, daily alert limit. Contradictions are asked, the person decides. Answers are saved as they are given. Summary with Edit. Plus users also get one AI reading of the resume to suggest follow-ups.

## Coverage and refund
- Free supply check before payment. 0 open matching jobs: say so openly, no pay button, offer to change field or place. 1 to 4: warn.
- Refund: "If in your first 7 days we find no job in your chosen niche and locations scoring 6/10 or more, we refund your first payment in full on request. If we later stop covering a niche we advertised, we refund that month." One first-payment refund per person.

## International
Stop dropping non-India jobs; store each job's countries and remote scope; each user has a time zone. Billing stays INR. A USD tier through a merchant of record is later. No EU-targeted marketing until the GDPR position is reviewed.

## Job sources
Company career boards only. **Adzuna is off:** its API terms forbid use in a paid product without a written agreement (checked on developer.adzuna.com/docs/terms_of_service). Remote feeds stay off. Commercial reuse terms of Greenhouse, Lever, Ashby and the other board systems are **not yet verified**.

## Telegram
Our bot, connected by a one-time link, /stop to disconnect. Promotions are opt-in, off by default, at most one a week.

## Later
Visual redesign from the founder's references, top-up pack, USD billing, WhatsApp, yearly plans.

## Where this differs from the Opus decision
- Opus suggested one AI resume reading for Basic users too. Not followed: the founder said Basic has no AI.
- Opus put the Rs 49 top-up in the launch list. Deferred to keep launch quick.

## Founder decisions, 29 Nov 2026 (second round). These override anything above.
- **AI pricing:** the four AI features become one "AI Resume Check and Build Score" offer, up to Rs 599. Usage **credits**, not monthly message counts. Top-up when used up. A Basic user's AI top-up is Rs 499 (599 - 99). Every pack shows its **expiry date** and a **used / remaining bar**. Final table and credit numbers: pending Opus review.
- **No supply:** do not block or turn the person away. Say it is a new niche for us, email the founder automatically, and say we are working to add it within 24 hours (only for niches we do not cover yet). Tell the user when it is added. This replaces "0 jobs: no pay button".
- **Refund:** only the Rs 99 basic price is refunded, never the AI price. The user emails customer support (address to be created).
- **Chatbot:** acts as our loyal, trustworthy staff member who never gives up on the user. It only uses what that user's own dashboard shows (their profile, resume, matches, credits). It cannot search for jobs. Strong prompt-injection defences: no tools that change data, server-side scoping to the signed-in user, resume and job text treated as data, output shown as plain text, refusal of out-of-scope requests, length and rate limits, injection tests.
- **Design:** premium, following the founder's reference (docs/design/): dark rounded sidebar, job list beside a detail pane, soft pastel tags, a ring chart, black pill buttons, premium icons. Only features we have discussed (no messages inbox, no made-up stats). Buttons must visibly respond to a press. Easy onboarding and walkthrough. Avoid generic AI-made page patterns.

## Credit pricing (Opus decision, 29 Nov 2026). Replaces the AI limits table above.
| Product | Price | Type | Includes |
|---|---|---|---|
| Basic | Rs 99/month | subscription | 1 niche, alerts, dashboard; 20 trial AI credits once (14 days) |
| Plus | Rs 199/month | subscription | up to 3 niches, alerts; 50 AI credits each billing month (no rollover) |
| AI Resume Check & Build Score pack (also the top-up) | Rs 499 | one-time order, never auto-renews | 500 credits, 90 days; needs an active Basic or Plus plan |
| Bundle shown as "Rs 599" | 99 + 499 | first month Basic (then Rs 99/month) + one pack | state both parts; nothing pre-ticked |

Credit costs: resume check with Build Score 3; tailored resume 4; best-jobs pick 4; chat 1 (context up to 4k tokens) or 2 (4k to 8k, older history cut at 8k); resume reading 0 (max 3 per 30 days, only for users who hold credits). Hard caps per call (input/output tokens): check 8k/2k, tailor 8k/2.5k, picker 14k/2k, chat 8k/800. Charge only after a successful answer; check balance first (reserve, then commit or release). Spend soonest-expiring credits first. Buying a pack while pack credits remain moves them all to the new 90-day date; pack balance capped at 1,500 (refuse a purchase that would exceed it, before payment). 30 AI actions per hour per user, at most 1 retry. UI: used/remaining bar with the expiry date; cost shown on each AI button; never show tokens or a rupee value per credit; never "unlimited", "guaranteed job" or "ATS approved". The Build Score is described as Hirely's score of how well the resume matches the role.

Founder's cost: Plus user about Rs 2.4/month typical, Rs 5 worst. Pack user about Rs 7.6 typical, Rs 50 worst (all 500 credits). Anthropic prepaid load and monthly spend limit: 10 pack users $10 / $10; 50: $25 / $30; 200: $50 with $25 auto-reload under $10 / $120.

Refund: only Rs 99, never AI credits, by email to the support address.

## Design skills reviewed (nothing installed)
taste-skill ships Node scripts and a stop hook; impeccable installs hooks, downloads a binary and has a mode that can run agent CLIs without a sandbox; img2threejs makes 3D models, which this design does not need. Decision: install none. Use the published anti-slop checklist and the founder's reference; Playwright (already on this machine) for screenshots.

**Correction (29 Nov 2026):** Rs 99 + Rs 499 = Rs 598, not Rs 599. The founder chose to keep the pack at Rs 499. Wherever this file says "Rs 599", show the two payments (Rs 99 monthly and Rs 499 one time), or Rs 598 as the first-month total.
