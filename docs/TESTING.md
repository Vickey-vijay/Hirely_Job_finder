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
| 8.3 | Move the "Instant alerts per day" slider | The number changes and a message confirms. Values go from 1 to 10 |
| 8.4 | Press "Download my data" | A JSON file downloads |
| 8.5 | Press "Edit my answers" | The onboarding summary opens |
| 8.6 | Press "Delete my resume" and confirm | The resume is removed. Your answers stay |
| 8.7 | Press "Appearance: Dark", then "Light", then "Device" | The page changes colour each time and keeps the choice after a reload |
| 8.8 | Press "I got a job" and "Keep it" | Nothing changes |
| 8.9 | Use a test account: press "Delete my account", type DELETE, confirm | You are signed out and sent to the home page. Signing in again starts a new account |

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
| 10.2 | Open Admin as the owner | Overview, AI spend, niche requests and sources show |
| 10.3 | Press "Mark added" and confirm | A message says whether the person was emailed |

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
