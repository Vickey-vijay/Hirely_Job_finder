# Manual testing checklist

For testers. You do not need to pay anything to test. Work down the list, mark each line Pass, Fail or Skipped, and report every Fail the way described at the end.

## Before you start

- Open the test website address you were sent. Use Chrome, Edge or Safari, on a computer and on a phone.
- Sign in with **Google**, using the address the owner added to the tester list. Email-code sign-in is not switched on yet on the live site, so skip steps 2.2 to 2.5.
- Telegram and email alerts are not switched on yet. Mark those Skipped.
- Plans and the AI credit pack: listed testers can buy them with **no money**. The button says "Test payment, no money". No card, UPI or bank details are asked for.
- AI features (resume check, tailored resume, best-jobs pick, team chat) answer only when the server has an AI key. If a screen says "AI features are not switched on yet", that is expected on this test site. Mark it Skipped, not Fail.
- Do not enter real passwords, bank details or government IDs anywhere on this site.

## 1. Public pages (signed out)

| # | Step | Expected result |
|---|---|---|
| 1.1 | Open the home page | Headline, how it works (3 steps), jobs and internships text, pricing, a line that says WhatsApp alerts are coming soon, up to 5 questions. No layout overlap |
| 1.2 | Read the pricing on the home page | Basic Rs 99 a month, Plus Rs 199 a month, the AI pack Rs 499 one time, and a note that these are two separate payments |
| 1.3 | Open Pricing from the top bar | Same prices, refund summary, and a button to sign in |
| 1.4 | Open About | Business details are shown. Anything not yet published says "To be published before launch" |
| 1.5 | Open Terms, Privacy, Refunds and Contact from the footer | Each page opens with a date and the business details. Links between them work |
| 1.6 | Press the browser Back button after each page | You return to the page you came from |

## 2. Sign-in

| # | Step | Expected result |
|---|---|---|
| 2.1 | Open Sign in without ticking the terms box | Email or Google buttons are disabled. The box is not ticked when the page opens |
| 2.2 | Tick the terms box, type your email, press "Email me a code" | "Enter the 6-digit code" appears. The code arrives by email |
| 2.3 | Enter a wrong code | A message says the code is wrong or expired. You stay signed out |
| 2.4 | Enter the right code | You reach the first onboarding step |
| 2.5 | Press "Send again" before 30 seconds have passed | The button shows the countdown and does nothing |
| 2.6 | Sign out from the rail (desktop) or Settings | You return to the home page. Opening a signed-in page now sends you to Sign in |

## 3. Onboarding

| # | Step | Expected result |
|---|---|---|
| 3.1 | Upload a PDF or Word resume (under 5 MB) | "Reading" shows, then what was found (roles, skills, places, experience). A message appears if the file cannot be read |
| 3.2 | Upload a file that is not PDF, DOCX or TXT | A plain message says which types are allowed |
| 3.3 | Press "Skip for now" at the resume step | The questions start without a resume |
| 3.4 | Answer a "We found ... Right?" question with "Yes, that is right" | The answer is saved and the next question appears |
| 3.5 | Press "No, let me choose" on a found answer | You can choose your own answer |
| 3.6 | Answer a question with chips, a number, or Yes/No | Each saves and moves on. The "Question n of m" counter updates |
| 3.7 | Type a number above the limit for alerts per day (above 10) | A message asks for a number between 1 and 10 |
| 3.8 | Press "Back" on a question | The earlier answer opens for changing. "Cancel edit" returns you |
| 3.9 | A "A quick check" question appears | Answer it. It is asked at most twice per setup |
| 3.10 | On the summary, press Edit on one line, change it, save | You return to the summary with the new value shown |
| 3.11 | Press "Looks right" | "Your first look" shows how many open jobs fit, or says it is a new niche and that we will add it within 24 hours. You can still go on |
| 3.12 | Press "Go to my jobs" | The dashboard opens with the first-run tour |

## 4. Jobs dashboard

| # | Step | Expected result |
|---|---|---|
| 4.1 | Look at the list and the detail panel | The first job is selected. The score and the reasons are shown |
| 4.2 | Switch between Jobs and Internships | The list changes. Empty lists show a clear message, not a blank panel |
| 4.3 | Use the score filter (All, 6 and up, 8 and up) | The list narrows. "Nothing matches these filters" appears when none do |
| 4.4 | Type in the search box | The list narrows. Clearing the box brings it back |
| 4.5 | Press "Apply on company site" | The company page opens in a new tab |
| 4.6 | Press "I applied" | A message confirms. The job moves to Applied |
| 4.7 | Press "Not for me" | The job moves to Not for me. "Move to New" brings it back |
| 4.8 | Press Yes or No under "Was this useful?" | The chip changes state and a message thanks you |
| 4.9 | Press "Tailored resume for this job" | The AI Resume page opens with that job selected |
| 4.10 | Dismiss the first-run tour with "Skip tour" | The tour disappears and stays hidden after you reload |
| 4.11 | Reload the page | Your tab and filters reset, your matches are still there |
| 4.12 | On a phone, tap a job | The detail opens full screen. The back arrow returns to the list |

## 5. Plans and test payments

| # | Step | Expected result |
|---|---|---|
| 5.1 | Open Plans | Basic and Plus are shown with their features. Nothing is pre-selected |
| 5.2 | Read the bundle note and the pack card | Two separate payments are described. Refund wording matches the Refunds page |
| 5.3 | Press "Choose Basic, Test payment, no money" | A message says it is a test and your plan is active. Your rail shows Basic and the credit ring |
| 5.4 | Press "Buy the pack, Rs 499" | A message says 500 credits were added and they last 90 days. The ring and the bar update |
| 5.5 | Open Payments at the bottom of Plans | The test payments are listed with the word "(test)" |
| 5.6 | Press "Stop renewal" and then "Keep it" | Nothing changes |
| 5.7 | Press "Stop renewal" and confirm | The plan shows that it ends at the period end. Access stays until then |
| 5.8 | Open Plans again as a Plus-eligible tester | Plus is offered. Choosing a lower plan says you must stop renewal first |

## 6. AI Resume (needs an AI key; otherwise expect the plain notice)

| # | Step | Expected result |
|---|---|---|
| 6.1 | Open AI Resume without a plan | The page says a plan is needed, with a link to plans |
| 6.2 | Open AI Resume with a plan and no key | The page says AI is not switched on yet. Buttons are disabled |
| 6.3 | With a key: press "Check my resume (3 credits)" | A score out of 100, four sub-scores, strengths and fixes appear. The text says it is Get Me Deployed's own score, not an employer or ATS rating |
| 6.4 | With a key: press "Pick my best jobs (4 credits)" | Up to five picks with a reason each. Each links to your jobs |
| 6.5 | With a key: choose a job and press "Write tailored resume (4 credits)" | A draft appears. Any unverified line is listed with a warning. "Download Word file" saves a .docx |
| 6.6 | Open the same job's tailored resume again | It opens without spending credits |

## 7. Ask the team (needs an AI key)

| # | Step | Expected result |
|---|---|---|
| 7.1 | Open Ask the team | Two modes: Build my resume and Interview doubts. Your credit balance shows |
| 7.2 | Send a message | Your message appears at once. The reply appears as plain text. Each message shows its cost |
| 7.3 | Type a message over 1,000 characters | The counter turns red and Send is disabled |
| 7.4 | Ask it to do something outside its scope | It refuses politely. Nothing changes on your account |
| 7.5 | Switch modes | The other conversation opens |
| 7.6 | Press the pet in the rail or bottom bar | Ask the team opens |

## 8. Settings

| # | Step | Expected result |
|---|---|---|
| 8.1 | Turn "Pause all alerts" on and off | Each change shows a message. The switch position matches |
| 8.2 | Turn on "Send me occasional offers" | It turns on. It is off when you first open Settings |
| 8.3 | Telegram alerts per day: tick "No limit" (the default), then untick it and move the slider | "No limit" is the default. Unticking shows the slider from 1 to 10, and a message confirms |
| 8.3a | Look at "Daily summary email" and "WhatsApp alerts" | The summary says one email a day at 9 AM, only when there is a new match. WhatsApp is marked "Coming soon" and cannot be turned on |
| 8.4 | Press "Download my data" | A JSON file downloads |
| 8.5 | Press "Edit my answers" | The onboarding summary opens |
| 8.6 | Press "Delete my resume" and confirm | The resume is removed. Your answers stay |
| 8.7 | Press "Appearance: Dark", then "Light", then "Device" | The page changes colour each time and keeps the choice after a reload |
| 8.8 | Press "I got a job" and "Keep it" | Nothing changes |
| 8.9 | Use a test account: press "Delete my account", type DELETE, confirm | You are signed out and sent to the home page. Signing in again starts a new account |

## 8A. Home dashboard

| # | Step | Expected result |
|---|---|---|
| 8A.1 | Open Home (the first rail item) after sign-in | Hi, [first name]. Four counts (new, today, strong matches, saved, applied). The 7-day bar chart and "Your top matches" list |
| 8A.2 | Press a top match | It opens in Jobs with that job selected |
| 8A.3 | Look at the setup checklist | Each line ticks when done (roles, resume, skills). Pressing a line opens Profile |
| 8A.4 | With no matches yet | A plain message says matches appear here, not a blank panel |
| 8A.5 | Check the page at 375 px | Tiles stack two to a row. No sideways scrolling |

## 8B. Profile

| # | Step | Expected result |
|---|---|---|
| 8B.1 | Open Profile from the avatar or the rail | Your name, headline, experience, resume, roles, skills and places are shown in editable fields |
| 8B.2 | Type a headline and press Save | A message confirms. Reloading keeps the change |
| 8B.3 | Leave the Expected salary blank and save | Saves. A hint says salary does not filter matches yet |
| 8B.4 | Choose a file with the Replace resume button | The file picker shows the pill "Choose file" style and the file name, not the browser default grey box |
| 8B.5 | Upload a PDF over 5 MB | A plain message says the file is over 5 MB |
| 8B.6 | Click a field and look at its border | Every text box has a visible border, including on white and grey cards |
| 8B.7 | Type a mobile number without the + and press Save | A plain message asks for the number in international form, starting with + and the country code |
| 8B.8 | Type +91 98765 43210, press Save without ticking the box | "Tick the box to confirm we can use this mobile number." Nothing is saved |
| 8B.9 | Tick the box and save | "Profile saved". The number shows with the consent line above it. Saving again without changes needs no tick |

## 8C. Saved jobs

| # | Step | Expected result |
|---|---|---|
| 8C.1 | On Jobs, press the save control on a job | A message says Saved. Find it in the Saved tab |
| 8C.2 | Open the Saved tab | The saved job is listed. Empty lists show a clear message |
| 8C.3 | Unsave the job in Saved | It leaves the list with a message |
| 8C.4 | Open AI Resume with a saved job | The job appears in the picker. With no tailored resume yet, nothing is requested for it and no error shows in the browser console |

## 8D. Pay by WhatsApp and UPI (India only, while card payment is off)

| # | Step | Expected result |
|---|---|---|
| 8D.1 | Open Plans from India | A section "Pay by WhatsApp and UPI" is shown. Nothing is pre-selected. No checkbox to tick |
| 8D.2 | Choose Basic, press "Get my payment code" | A code like GMD-XXXXXX, the UPI ID, the price "Rs 99, no extra charges" and the refund rule appear |
| 8D.3 | Press Copy next to the code and the UPI ID | A message says it was copied. The text is in the clipboard |
| 8D.4 | Press "Open WhatsApp" | WhatsApp opens in a new tab with a message that carries the order code |
| 8D.5 | Read the seller block | Seller name, address, email and grievance officer are shown. Paid to is shown |
| 8D.6 | Open Plans from outside India (or on a test account abroad) | The section says it is for India only. No code is issued |
| 8D.7 | Choose "AI pack" before a plan is active | The option is disabled with a note that a plan comes first |
| 8D.8 | After a payment is switched on by the owner | Plans shows "Manual plan, does not renew, ends on <date>" under Renewal |

## 8E. Coupon

| # | Step | Expected result |
|---|---|---|
| 8E.1 | Open Plans and look at "Have a coupon?" | A code box with a visible border. No card is asked for |
| 8E.1a | With no plan, open Home | A "Have a coupon?" button is shown next to "Choose a plan". It opens Plans at the coupon box |
| 8E.2 | Type a wrong code and press "Use coupon" | "That code is not valid." The same message for used, expired and turned-off codes |
| 8E.3 | Use a valid coupon | "Free coupon access, ends <date>." is shown. Plus appears in your rail and on Plans |
| 8E.4 | Try a second coupon on the same account | "This account already has a coupon. One coupon per account." |
| 8E.5 | Try more than 5 wrong codes in an hour | "Too many tries. Please wait an hour and try again." |
| 8E.6 | Plans after redeeming | The plan line reads "Free coupon access, ends <date>". The coupon never renews |

## 8F. Receipts

| # | Step | Expected result |
|---|---|---|
| 8F.1 | Open Plans, then "Open my receipts" | The Receipts list opens with newest first. Empty state explains a receipt appears after a payment |
| 8F.2 | Open a receipt | Receipt number, date in IST, account email, item, amount "Rs 99, no extra charges", method, reference, Paid to, refund rule and status are shown |
| 8F.3 | Look at the wording | The page does not say "tax invoice" and shows no GST number |
| 8F.4 | Press Print | The browser print dialog opens |
| 8F.5 | Open another person's receipt address | "We could not find that." No details appear |

## 8G. Tell us what was hard

| # | Step | Expected result |
|---|---|---|
| 8G.1 | Press "Tell us what was hard" in the rail (desktop) or on Home (phone). It does not cover any other button | A dialog opens asking what kind of problem: Confusing, Broken, Slow, An idea, Other. Send is off until you pick one and add a rating or some words |
| 8G.2 | Pick "Confusing", write a few words, leave "You may quote" unticked, press Send | "Thank you. We read every one." The dialog closes. The page you were on is sent with it, not typed by you |
| 8G.3 | Send six reviews in one hour | "You have sent a few reviews already. Thank you. Please try again later." |
| 8G.4 | Type past 1,000 characters | The text stops at 1,000 and the counter shows 1000/1000 |
| 8G.5 | Check the quote box | It is off when the dialog opens. Nothing is pre-ticked anywhere |

## 8H. Analytics switch and sign-up notice

| # | Step | Expected result |
|---|---|---|
| 8H.1 | Open the sign-in page | Under the terms box, a short note says we record which features you use, for 180 days, and that Settings turns it off |
| 8H.2 | Settings, "Usage analytics" | The switch matches its state. It is on by default |
| 8H.3 | Turn it off | A message confirms. Turn it on again and the message changes |
| 8H.4 | With Do Not Track or Global Privacy Control on in the browser | A line says nothing is recorded while that setting is on |
| 8H.5 | Settings, "Delete my account" | The text says payment records are kept for 8 years with your name and email removed, and feedback is deleted |

## 8I. Errors shown to the person

| # | Step | Expected result |
|---|---|---|
| 8I.1 | Anything that fails on a page (you may not see it) | The page shows a plain message or a Reload button. Nothing crashes to a white screen |
| 8I.2 | Check the browser console | No "404" for a job that has no tailored resume (see 8C.4) |

## 9. Phone checks (any phone or a browser at 375 px wide)

| # | Step | Expected result |
|---|---|---|
| 9.1 | Open each signed-in page | No sideways scrolling. The bottom bar shows Jobs, AI Resume, Ask the team, Plans and Settings |
| 9.2 | Open each public page | Text fits the screen with a margin on each side |
| 9.3 | Turn the phone sideways | Pages still fit. Nothing is cut off |

## 10. Admin (owner only; skip if you are not the owner)

| # | Step | Expected result |
|---|---|---|
| 10.1 | Open Admin as a non-admin | You are sent to Jobs |
| 10.2 | Open Admin as the owner | Tabs show: Overview, Users, Payments, Coupons, Feedback, Analytics, Error log, Audit log, Job sources and niches. The tab stays when you reload (it is in the address) |
| 10.2a | Users | Every person, with the mobile number shown in its own column. Nothing else about the number is shown |
| 10.3 | Niches and sources: press "Mark added" and confirm | A message says whether the person was emailed |
| 10.4 | Grant and payments: look up a test account | Plan, end date, AI credits and the ledger rows show |
| 10.5 | Grant: fill the form and press "Review and confirm" | A dialog shows email, product, days and amount. Grant stays off until you type the email exactly |
| 10.6 | Grant with method "Cash" | Cash is not offered in the list |
| 10.7 | Grant with UPI and a reference that is not 12 digits | A plain message asks for the 12-digit reference. Nothing is granted |
| 10.8 | Coupons: make a batch with only the labels filled in | Plan is Plus, days 30, AI credits 0, and "Redeem by" is 14 days ahead. The dialog states the count, days, credits and the time. After confirming, the codes show once with a warning. "Download CSV" saves a file. Clearing the screen hides the codes |
| 10.9 | Licences: type more than 50 labels | The button stays off |
| 10.10 | Feedback: the list and CSV | Rows show rating, comment, page, quote consent and free access. The CSV downloads |
| 10.11 | Analytics: the numbers | Totals, active users, signups per day, funnel, features, plan mix and revenue show as tables and numbers. No chart |
| 10.12 | Errors and Audit | Errors show the scrubbed message and the request id. Audit shows each grant, revoke, refund and licence action |
| 10.13 | Sign in as a non-admin and open /admin | You are sent to Jobs |
| 10.14 | Admin host (only when ADMIN_HOST is set): open the admin address | Only the sign-in and the admin screens. No member tabs, no Feedback button, no Pricing or About links |
| 10.15 | Admin host: sign in as a non-admin | "This account is not an admin." and a Sign out button. No data |
| 10.16 | Main site (only when ADMIN_HOST is set): look for an Admin link, then open /admin | There is no Admin link. /admin goes to the home page |
| 10.17 | Admin host: open the owner's API address in the browser (for example /api/admin/users) | A plain "not_found" or "unauthenticated" answer, never data |

## 11. Founder changes (December 2026): automated checks

Run these before a release. Both must pass with no skipped tests.

| Check | Command | Expected |
|---|---|---|
| API tests (alerts, mobile, coupons, admin host, feedback, and all earlier tests) | `cd api && npm test` | All tests pass. The founder tests are in `api/test/founder.test.ts` and `api/test/alerts.test.ts` |
| API types | `cd api && npx tsc --noEmit` | No output |
| Web build | `cd web && npm run build` | Build succeeds |

What the new tests cover:

- **One summary email a day**: sent once at 09:00 in the person's time zone, covering the new matches from the past 24 hours, capped at 10 with "and N more in your dashboard", with a link to Settings. No email on a day with no new match, and none if the person turned it off.
- **Telegram**: each qualifying match goes out on the next pass, with no daily limit unless set. A 429 from Telegram is retried after the wait it asks for. One chat is never sent faster than one message every 1.1 seconds.
- **Mobile number**: validated to international form; required to finish onboarding; consent needed for a new number; exported; removed with the account; never in logs, analytics, error records or the audit log.
- **Coupons**: the defaults (Plus, 30 days, no AI credits, redeem for 14 days) are filled in by the server when the admin leaves them out.
- **Admin host**: `/api/admin` answers only for the admin host name, and only to the owner. The main host gets a 404 even with an owner session. The session cookie has no Domain. The admin origin is accepted. With ADMIN_HOST empty, behaviour is unchanged.

For the visual check, walk the changed screens at 1920 px wide and at 375 px wide, in light and dark. The Playwright check used during the build is a developer tool and is not part of this repo.

## How to report a bug

Send one message per bug with:

1. **Where**: the full address of the page, for example `/plans`.
2. **Steps**: what you pressed, in order, starting from a known state (signed in or not, which phone or computer).
3. **Expected**: what you thought should happen.
4. **Actual**: what happened. Copy any red or plain error message word for word.
5. **Screenshot**: attach one. Hide anything private.
6. **Device**: computer or phone, browser name and version, and the window width if you know it.
7. **Time**: the approximate time in India (IST).
8. **Account email**: the email you signed in with, so we can look at your account. Never send a password or a sign-in code.

Send bug reports directly to the person who invited you (there is no support address yet). For billing questions, include the payment ID from Plans and payment. Do not send bank or card details.
