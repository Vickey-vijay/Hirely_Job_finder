import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { useAccount } from "../account";
import { PublicFrame } from "../components/public";
import { rupees } from "../api";

/**
 * Policy pages. Business name, email, address and grievance officer come from server settings
 * (BUSINESS_NAME, CONTACT_EMAIL, BUSINESS_ADDRESS, GRIEVANCE_NAME). Plain-language drafts: have a lawyer read them before taking money at scale.
 */
const UPDATED = "29 November 2026";

function Doc({ title, children }: { title: string; children: ReactNode }) {
  return (
    <PublicFrame>
      <article className="hx-sheet hx-doc">
        <h1 className="hx-h1">{title}</h1>
        <p className="hx-hint">Last updated: {UPDATED}</p>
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
    email: b?.contactEmail || config?.supportEmail || "the contact email shown on the contact page",
    address: b?.address || "Address to be published before launch",
    officer: b?.grievanceName || "To be published before launch",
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
        {b.plans.map((p) => <li key={p.id}><b>{p.name}</b>: {rupees(p.pricePaise)} a month, including GST. {p.tagline}</li>)}
        {b.pack && <li><b>{b.pack.name}</b>: {rupees(b.pack.pricePaise)} one time, {b.pack.credits} AI credits valid {b.pack.validDays} days. It does not renew and needs an active plan.</li>}
      </ul>
      <p>AI credits are a usage allowance for AI features. They are not money, cannot be exchanged, and have an expiry date shown in your account. If we change a price we will tell you by email before it applies to your next payment.</p>
      <h2>5. Payment and renewal</h2>
      <p>Payments are handled by Razorpay. A monthly plan renews automatically until you stop renewal in Settings or in the plans page. Full details are in our <Link className="hx-link" to="/refunds">Refund and Cancellation Policy</Link>, which forms part of these terms.</p>
      <h2>6. Alerts</h2>
      <p>We send email alerts (bundled, at most one email every 2 hours), an optional morning summary, and Telegram alerts only after you connect our bot yourself. WhatsApp alerts are coming soon and are not available yet. You set how many instant alerts you get a day (1 to 10).</p>
      <h2>7. Acceptable use</h2>
      <p>Do not resell the alerts, copy our data in bulk, share your account, or try to break or overload the service. We may suspend an account that does.</p>
      <h2>8. Liability</h2>
      <p>We provide the service with reasonable care, but job sources can be late, wrong or unavailable. To the extent the law allows, our total liability to you is limited to the amount you paid us in the three months before the claim.</p>
      <h2>9. Changes and law</h2>
      <p>We may update these terms and will show the date above. These terms are governed by the laws of India, and courts at the place of our registered address have jurisdiction.</p>
      <h2>10. Contact</h2>
      <p>{b.name}, {b.address}. Email: {b.email}. Grievance officer: {b.officer}.</p>
    </Doc>
  );
}

export function Privacy() {
  const b = useBiz();
  return (
    <Doc title="Privacy Policy">
      <p>This notice explains what personal data {b.name} collects, why, and your choices, in line with India's Digital Personal Data Protection Act, 2023.</p>
      <h2>What we collect and why</h2>
      <ul>
        <li><b>Name, email and profile photo</b> (from Google sign-in or the email you type): to create your account and sign you in.</li>
        <li><b>Telegram chat ID</b>: given by Telegram when you connect our bot, used only to send the alerts you asked for. Disconnecting deletes it.</li>
        <li><b>Job preferences</b> (roles, skills, places, experience, time zone) and <b>the text of your resume</b>: to match jobs to you and, with AI credits, to write checks and tailored resumes. We store the extracted text, not the uploaded file.</li>
        <li><b>Activity</b> (matches, jobs you marked as applied or not for you, feedback): to improve your matches.</li>
        <li><b>Payment records</b> (plan, amount, date, payment ID): to give you access and meet tax rules. Card and UPI details are entered on Razorpay's pages and never reach our servers.</li>
        <li><b>AI chat messages and AI results</b>: to answer you and to keep your credit balance correct.</li>
      </ul>
      <h2>Who else handles your data</h2>
      <ul>
        <li><b>Razorpay</b>: payments.</li>
        <li><b>Telegram</b>: delivery of Telegram alerts to your chat, if you connect it.</li>
        <li><b>Our email delivery provider</b>: sign-in codes and email alerts.</li>
        <li><b>Anthropic (Claude)</b>: only when you use AI features. The text you need checked, and the job posting for a tailored resume, are sent for that one request. Anthropic returns the result to us.</li>
        <li><b>Our hosting provider</b>: the servers where the service runs. Some providers process data outside India.</li>
      </ul>
      <p>We do not sell your data, show ads, or share your details with employers. You apply to jobs yourself.</p>
      <h2>How long we keep it</h2>
      <p>While your account is open. When you delete your account, your profile, resume text, matches and history are erased from our database straight away and from backups within 30 days. Payment records keep only the plan, amount, date and payment ID for as long as tax law requires.</p>
      <h2>Your choices and rights</h2>
      <ul>
        <li>See and change your answers in Settings and the profile editor.</li>
        <li>Download a copy of your data (a JSON file) from Settings.</li>
        <li>Delete your resume, or your whole account, in Settings.</li>
        <li>Switch off email or Telegram alerts at any time. Offers are off unless you turn them on.</li>
        <li>Raise a complaint with us (below). If we do not resolve it, you may complain to the Data Protection Board of India.</li>
      </ul>
      <h2>Security</h2>
      <p>The site uses HTTPS. Sign-in codes are stored only as hashes, sessions use secure cookies, and access to the database is restricted.</p>
      <h2>Children</h2>
      <p>The service is for people aged 18 and above.</p>
      <h2>Contact</h2>
      <p>Data and grievance contact: {b.officer}, {b.name}, {b.address}. Email: {b.email}.</p>
    </Doc>
  );
}

export function Refunds() {
  const b = useBiz();
  const { config } = useAccount();
  return (
    <Doc title="Refund and Cancellation Policy">
      <h2>The short version</h2>
      <ul>
        <li>Refunds cover only the Basic plan price of {rupees(b.basic)}. AI credits are never refunded.</li>
        <li>You can stop renewal at any time in Settings or on the plans page. You keep access until the period you paid for ends.</li>
        <li>Got a job? Tap "I got a job" in Settings and alerts and renewal stop straight away.</li>
      </ul>
      <h2>The 7-day coverage refund</h2>
      <p>If, in your first 7 days, we find no job in your chosen niche and locations scoring 6 out of 10 or more, we refund your first Basic payment in full on request. This applies once, to your first Basic payment.</p>
      <h2>If we stop covering a niche</h2>
      <p>If we later stop covering a niche we advertised to you, we refund that month's plan price for that niche.</p>
      <h2>How to ask</h2>
      <p>Email {b.email} from your account email, with the payment ID (shown in Plans and payment). Approved refunds go back to the original payment method, normally within 5 to 7 working days.</p>
      <h2>Not refunded</h2>
      <p>AI credit packs, credits you have used, and months that have already started, except as set out above.</p>
      <h2>Failed or duplicate payments</h2>
      <p>If you were charged twice, or charged after you had stopped renewal, we return the extra amount. If a renewal fails, your plan ends and nothing is owed.</p>
      <p className="hx-hint">{config?.refund.text}</p>
      <h2>Contact</h2>
      <p>{b.name}, {b.address}. Email: {b.email}.</p>
    </Doc>
  );
}

export function Contact() {
  const b = useBiz();
  const { config } = useAccount();
  return (
    <Doc title="Contact us">
      <dl className="hx-dl">
        <div><dt><span>Business</span></dt><dd><span>{b.name}</span></dd></div>
        <div><dt><span>Support email</span></dt><dd><span>{config?.supportEmail ? <a className="hx-link" href={`mailto:${config.supportEmail}`}>{config.supportEmail}</a> : "Published before launch"}</span></dd></div>
        <div><dt><span>Address</span></dt><dd><span>{b.address}</span></dd></div>
        <div><dt><span>Grievance officer</span></dt><dd><span>{b.officer}</span></dd></div>
      </dl>
      <p>For billing questions, include the payment ID from Plans and payment. For a bug, say what you did, what you expected and what happened, and include your account email.</p>
      <p><Link className="hx-link" to="/about">About Get Me Deployed</Link></p>
    </Doc>
  );
}
