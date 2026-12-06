# Launch decisions, 5 Dec 2026 (Opus as launch lead; founder asked it to decide)

| # | Decision | Can it go ahead without the founder? |
|---|---|---|
| 1 | Deploy to the current server tonight as a closed beta; move to the friend's server later with the migration script | Yes |
| 2 | "Launch" means deployed and ready for invites: up to 20 hand-picked reviewers, free, no payments | Deploy yes; invites no |
| 3 | Domain: buy getmedeployed.in (and .com if affordable) rather than rely on a free .tech/.cloud; stay on the temporary address until then | Buying no |
| 4 | Google sign-in stays in Testing mode; add each reviewer's Gmail; publish only after the domain | No |
| 5 | WhatsApp payments built but left OFF tonight (no PAY_WHATSAPP set) | Switching on no |
| 6 | Licences: 20 codes (15 reviewers, 5 spare), Plus, 60 days, unused codes expire in 14 days, no AI credits while AI is off, no auto-renew | Creating yes; handing out no |
| 7 | Tell reviewers plainly: beta, narrow job coverage, AI/email/Telegram off, temporary address, Google "testing" screen, data collected, honest reviews, quotes only with consent and labelled as free access | Drafting yes |

## Go / no-go for deploying
Go only if all are true: tests, type check and build pass; backup taken and restore-test passed on a copy; rollback tried once; new migration applies to a copy of the live data; after deploy the health check stays green, at least 120 MB memory is free and the other apps on the server still answer; Google sign-in works for a test user; licence redeem, manual grant, feedback and analytics each work once; no page can take real money; Telegram is off; Terms and Privacy promise nothing that is not true and show missing contact details as not yet published. If tests or restore fail, free memory drops under 100 MB or another app is affected: roll back.

## Only the founder can do these, in order
1. Revoke the Telegram bot token that was pasted into chat (BotFather /revoke).
2. Send the new server's IP, user and key file path (not the key), and who else has access.
3. Check the name on the trademark register, then buy the domain.
4. Choose reviewers and add their Gmail addresses as Google test users.
5. Give support email, grievance officer and business address.
6. Send the invites and codes.
7. A separate WhatsApp Business number and payment account, before switching manual payments on (cap about 30 people or 30 days, record every payment, publish the refund rule first).
8. Email sending service. 9. Anthropic key with a spend limit. 10. Razorpay KYC, then publish the Google app and take paid plans.
11. Before charging anyone: confirm we may use the job-board data commercially.
