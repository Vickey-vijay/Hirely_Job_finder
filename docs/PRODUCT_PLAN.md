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
