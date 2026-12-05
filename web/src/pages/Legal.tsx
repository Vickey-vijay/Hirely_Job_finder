import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { useAccount } from "../account";
import { PublicFrame, supportAddress } from "../components/public";
import { cardLive } from "./Pricing";
import { rupees } from "../api";

/**
 * Policy pages. Business name, email, address and grievance officer come from server settings
 * (BUSINESS_NAME, CONTACT_EMAIL, BUSINESS_ADDRESS, GRIEVANCE_NAME). Plain-language drafts: have a lawyer read them before taking money at scale.
 */
const UPDATED = "6 December 2026";

function Doc({ title, children }: { title: string; children: ReactNode }) {
  return (
    <PublicFrame>
      <article className="hx-doc hx-stack">
        <div className="page-head">
          <h1>{title}</h1>
          <p className="hx-hint">Last updated: {UPDATED}</p>
        </div>
        {children}
      </article>
    </PublicFrame>
  );
}

function useBiz() {
  const { config } = useAccount();
  const b = config?.business;
  return {
    name: b?.name || "Get Me Deployed",
    email: supportAddress(config),
    // Shown only when set on the server. Nothing is made up here.
    address: b?.address ?? "",
    officer: b?.grievanceName ?? "",
    basic: config?.plans.find((p) => p.id === "basic")?.pricePaise ?? 9900,
    plans: config?.plans ?? [],
    pack: config?.creditPack,
  };
}

export function Terms() {
  const b = useBiz();
  return (
    <Doc title="Terms of Service">
      <h2>1. What {b.name} is</h2>
      <p>{b.name} is a job-matching service. You tell us the roles you want. We read company career boards, score how well each new job fits your profile from 1 to 10, and show you the matches on your dashboard and in the alerts you choose. You apply on the employer's own site.</p>
      <h2>2. What we do not promise</h2>
      <ul>
        <li>We are not an employer or a recruitment agency. We do not guarantee an interview, a job offer or any number of matches.</li>
        <li>Job details come from the employer's listing. We do not verify employers. Never pay anyone for a job or an interview.</li>
        <li>The fit score is our estimate. The Build Score is Get Me Deployed's own score of how well your resume matches the role. It is not an employer or ATS rating.</li>
        <li>A tailored resume is a draft written by software from the resume you gave us. You must check it is accurate before using it.</li>
        <li>Our coverage is limited to the company boards we are connected to. A niche we do not cover yet is marked as new to us.</li>
      </ul>
      <h2>3. Your account</h2>
      <p>You must be 18 or older and give accurate information. One account is for one person. Keep access to your email and Google account safe, because they are how you sign in.</p>
      <h2>4. Plans, credits and price</h2>
      <ul>
        {b.plans.map((p) => <li key={p.id}><b>{p.name}</b>: {rupees(p.pricePaise)} a month, no extra charges. {p.tagline}</li>)}
        {b.pack && <li><b>{b.pack.name}</b>: {rupees(b.pack.pricePaise)} one time, no extra charges, {b.pack.credits} AI credits valid {b.pack.validDays} days. It does not renew and needs an active plan.</li>}
      </ul>
      <p>AI credits are a usage allowance for AI features. They are not money, cannot be exchanged, and have an expiry date shown in your account. If we change a price we will tell you by email before it applies to your next payment.</p>
      <h2>5. Billing, delivery, renewal and cancellation</h2>
      <ul>
        <li><b>Billing period</b>: Basic and Plus are billed for one month at a time. The AI credits pack is paid once.</li>
        <li><b>Delivery</b>: this is an online service and nothing is shipped. After an online payment your plan or credits show in your account instantly. A WhatsApp and UPI payment is switched on by hand after we see it.</li>
        <li><b>Renewal</b>: a monthly card plan renews automatically each month. A plan paid by WhatsApp and UPI does not renew. The AI pack never renews.</li>
        <li><b>Cancellation</b>: stop renewal any time in your account. You keep access until the period you paid for ends.</li>
        <li><b>Refunds</b>: approved refunds reach your original payment method within 5 to 7 working days.</li>
        <li><b>No guarantee</b>: we do not guarantee a job, an interview or a number of matches.</li>
      </ul>
      <p>You can pay in two ways. <b>Pay by WhatsApp and UPI</b> (for people in India): you pay the UPI ID shown, quoting your order code, and we switch the plan on by hand after we see the payment in our bank or UPI app. A plan paid this way does not renew by itself. It ends on the date shown, and you pay again to continue. <b>Online payment</b> is handled by Razorpay. When it is open, a monthly plan renews automatically until you stop renewal in your account. Full details are in our <Link className="hx-link" to="/refunds">Refund and Cancellation Policy</Link>, which forms part of these terms.</p>
      <p>A <b>coupon</b> is free. We never ask for a card for it, it never renews, and it never shortens a plan you already pay for. Receiving free access is not a condition of any review, and any review of free access must say that the person received it free.</p>
      <h2>6. Alerts</h2>
      <p>We send Telegram alerts as soon as a new match qualifies, after you connect our bot yourself. Telegram has no daily limit unless you set one. We also send one email summary a day at 9 AM in your time zone, and only when there is a new match. You can change or turn off the summary in Settings. WhatsApp alerts are coming soon and are not available yet.</p>
      <h2>7. Acceptable use</h2>
      <p>Do not resell the alerts, copy our data in bulk, share your account, or try to break or overload the service. We may suspend an account that does.</p>
      <h2>8. Liability</h2>
      <p>We provide the service with reasonable care, but job sources can be late, wrong or unavailable. To the extent the law allows, our total liability to you is limited to the amount you paid us in the three months before the claim.</p>
      <h2>9. Changes and law</h2>
      <p>We may update these terms and will show the date above. These terms are governed by the laws of India, and courts at the place of our registered address have jurisdiction.</p>
      <h2>10. Contact</h2>
      <p>{[b.name, b.address].filter(Boolean).join(", ")}. Email: <a href={`mailto:${b.email}`}>{b.email}</a>.{b.officer && ` Grievance officer: ${b.officer}.`}</p>
    </Doc>
  );
}

export function Privacy() {
  const b = useBiz();
  return (
    <Doc title="Privacy Policy">
      <p>This notice explains what personal data {b.name} collects, why, how long we keep it, and your choices. We follow the principles of India's Digital Personal Data Protection Act, 2023: notice, a clear purpose, the least data we need, easy withdrawal, deletion, a grievance contact and breach notice. Its main duties apply from about May 2027, and we follow these principles now.</p>
      <h2>What we collect and why</h2>
      <ul>
        <li><b>Name, email and profile photo</b> (from Google sign-in or the email you type): to create your account and sign you in.</li>
        <li><b>Your confirmation that you are 18 or older</b>, and the time you gave it.</li>
        <li><b>Sign-in log</b>: the time of each sign-in attempt, whether it worked, the method, your IP address and the kind of browser and operating system (not the full browser details). It protects accounts against misuse and is seen only by the owner.</li>
        <li><b>Mobile number</b>: to contact you about your account and, when they are ready, WhatsApp alerts. You give it with a consent tick. You can change it in Profile. It is included in your data download, removed when you delete your account, and never written to logs or analytics.</li>
        <li><b>Telegram chat ID</b>: given by Telegram when you connect our bot, used only to send the alerts you asked for. Disconnecting deletes it.</li>
        <li><b>Job preferences</b> (roles, skills, places, experience, time zone) and <b>the text of your resume</b>: to match jobs to you and, with AI credits, to write checks and tailored resumes. We store the extracted text, not the uploaded file.</li>
        <li><b>Activity</b> (matches, jobs you marked as applied or not for you, feedback): to improve your matches.</li>
        <li><b>Payment records</b> (plan, amount, date, receipt number, and the UPI or bank reference): to give you access and meet tax and accounts rules. Card details are entered on Razorpay's pages and never reach our servers.</li>
        <li><b>Usage records</b>: the pages you open (by page name), the buttons and links you press (by a fixed button name), when you open an AI tool or the plans, when you start signing up, the days you use the service, and features you use such as saving or applying to a job. When you are signed in they are linked to your account; when you are signed out they carry no identifier. We never record what you type, button text, web addresses with query strings, or your IP address with these records. We use them to fix problems and improve the product. We use no third-party trackers or advertising cookies. Turn this off in your account at any time. Your browser's Do Not Track or Global Privacy Control setting also stops it.</li>
        <li><b>AI usage</b>: which AI feature you used, how much of the AI service it used and its estimated cost, to keep credits correct and control our costs.</li>
        <li><b>Feedback you send</b>: the kind of problem, an optional rating, your comment and the page you were on. Quoting a comment publicly needs your separate, optional consent.</li>
        <li><b>Error reports</b>: when the site fails, a page name and a short message with emails and tokens removed. They do not include your name or email.</li>
        <li><b>AI chat messages and AI results</b>: to answer you and to keep your credit balance correct.</li>
      </ul>
      <h2>Who else handles your data</h2>
      <ul>
        <li><b>Razorpay</b>: payments.</li>
        <li><b>Telegram</b>: delivery of Telegram alerts to your chat, if you connect it.</li>
        <li><b>Our email delivery provider</b>: sign-in codes and the daily summary email.</li>
        <li><b>Anthropic (the Claude AI service)</b>: only when you use AI features (resume check and Build Score, tailored resume, best-jobs pick, and Ask the team). For each request we send the resume text from your profile, your target role or your message, and, for a tailored resume, the job title, company and job description. For the best-jobs pick we send a short list of jobs from your matches. We do not send your name, email or account ID. Anthropic returns the result to us.</li>
        <li><b>WhatsApp (Meta)</b>: only if you message us there. Their handling of messages is governed by their own terms.</li>
        <li><b>Our hosting provider</b>: the servers where the service runs. Some providers process data outside India.</li>
      </ul>
      <p>We do not sell your data, show ads, or share your details with employers. You apply to jobs yourself.</p>
      <h2>How long we keep it</h2>
      <ul>
        <li><b>While your account is open</b>: your profile, resume text, matches, history and feedback.</li>
        <li><b>Usage records</b>: page and button records are kept 90 days, then only totals with no identifier remain. Feature records are kept 180 days, then deleted. The list of days you used the service is kept 400 days.</li>
        <li><b>Sign-in log</b>: 180 days, then deleted.</li>
        <li><b>AI usage</b>: each use is kept 90 days, then as daily totals while your account is open.</li>
        <li><b>Server logs</b> (request, status and time, with no names, emails or tokens): 14 days. Web server access logs, which hold IP addresses, are rotated at 14 days.</li>
        <li><b>Payment records</b> (receipts, amounts, dates, UPI or bank references): at least 8 years, because tax and accounts rules require it.</li>
      </ul>
      <p>When you delete your account, your profile, resume text, mobile number, matches, feedback, usage records and sign-in log entries are erased from our database straight away and from backups within 30 days. Payment records are kept, but your name and email are removed from them. Only the amount, date, receipt number and reference remain.</p>
      <h2>Your choices and rights</h2>
      <ul>
        <li>See and change your answers in your profile.</li>
        <li>Download a copy of your data (a JSON file) from Settings.</li>
        <li>Delete your resume, or your whole account, in Settings.</li>
        <li>Switch off email or Telegram alerts at any time. Offers are off unless you turn them on.</li>
        <li>Switch off usage records at any time in your account, under Alerts and settings. Turning it off stops new records. The sign-in log is kept for security.</li>
        <li>Withdraw any optional consent, such as quoting your feedback, at any time.</li>
        <li>Raise a complaint with us (below). If we do not resolve it, you may complain to the Data Protection Board of India.</li>
      </ul>
      <h2>Security</h2>
      <p>The site uses HTTPS. Sign-in codes are stored only as hashes, sessions use secure cookies, and access to the database is restricted.</p>
      <h2>Children</h2>
      <p>The service is for people aged 18 and above.</p>
      <h2>Contact</h2>
      <p>Data and grievance contact: {[b.officer, b.name, b.address].filter(Boolean).join(", ")}. Email: <a href={`mailto:${b.email}`}>{b.email}</a>. We acknowledge a complaint within 48 hours and aim to resolve it within one month. If a breach of personal data could harm you, we will tell you and the Data Protection Board of India, as the law requires.</p>
    </Doc>
  );
}

export function Refunds() {
  const b = useBiz();
  const { config } = useAccount();
  const upi = config?.manualPay?.enabled;
  return (
    <Doc title="Refunds and cancellation">
      <p className="lead">Approved refunds reach your original payment method within 5 to 7 working days.</p>

      <h2>Cancelling a plan</h2>
      <p>Stop renewal any time: open Account, then Plans and payment, and press Stop renewal. You keep access until the period you paid for ends, and nothing more is charged. The AI pack never renews, so there is nothing to cancel.</p>
      <p>Got a job? Press "I got a job" in Alerts and settings and alerts and renewal stop straight away.</p>

      <h2>Online card payments</h2>
      <p>{config?.refund.text ?? "Loading the refund rule."}</p>
      {config && !cardLive(config) && <p className="hx-hint">Online card payment is not open yet.</p>}

      <h2>WhatsApp and UPI payments</h2>
      <ul>
        <li>Full refund if you ask within 7 days of payment and have used no AI credits.</li>
        <li>The money goes back only to the same UPI ID or bank account that paid.</li>
        <li>A plan paid this way does not renew by itself.</li>
      </ul>
      {upi && <p className="hx-hint">{config?.manualPay?.refundPolicy}</p>}

      <h2>Other cases</h2>
      <ul>
        <li>Charged twice, or a payment failed but money was taken: we return the extra amount to the payment method that paid.</li>
        <li>If we stop covering a niche we advertised to you, we refund that month's plan price for that niche.</li>
        <li>Used AI credits are not refunded. Months that have already started are not refunded, except as set out above. Coupons are free, so there is nothing to refund.</li>
      </ul>

      <h2>How to ask</h2>
      <p>Email <a href={`mailto:${b.email}`}>{b.email}</a> from your account email, with the payment date, the amount and the payment or UPI reference. We acknowledge it within 48 hours and aim to resolve it within one month.</p>
      <p>Refunding access is done together with the money: when a refund is recorded, your access ends at the same time.</p>
      <h2>Contact</h2>
      <p>{[b.name, b.address].filter(Boolean).join(", ")}.{b.officer && ` Grievance officer: ${b.officer}.`}</p>
    </Doc>
  );
}

export function Contact() {
  const b = useBiz();
  return (
    <Doc title="Contact us">
      <p className="lead">Email <a href={`mailto:${b.email}`}>{b.email}</a>.</p>
      <p>We acknowledge a complaint within 48 hours and aim to resolve it within one month.</p>
      <dl className="hx-dl">
        <div><dt>Business</dt><dd>{b.name}</dd></div>
        <div><dt>Support email</dt><dd>{b.email}</dd></div>
        {b.address && <div><dt>Address</dt><dd>{b.address}</dd></div>}
        {b.officer && <div><dt>Grievance officer</dt><dd>{b.officer}</dd></div>}
      </dl>
      <p>For billing questions, include the payment date and amount. For a problem, say what you did, what you expected and what happened, and include your account email.</p>
      <p><Link to="/about">About Get Me Deployed</Link></p>
    </Doc>
  );
}
