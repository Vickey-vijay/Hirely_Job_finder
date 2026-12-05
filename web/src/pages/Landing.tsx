import { Link } from "react-router-dom";
import { useAccount } from "../account";
import { useAuth } from "../auth";
import { PublicFrame, PlanCards, BundleNote, PackCard } from "../components/public";
import { rupees } from "../api";

const FAQ = [
  ["Is this a job board?", "No. Get Me Deployed reads your resume, watches company career boards, and shows you only the openings that fit your niche, scored 1 to 10 with the reasons. You apply on the company's own site."],
  ["What is the score?", "A rule-based fit score from 1 to 10 that compares the job with your roles, skills, places and experience. It is our estimate, not the employer's view."],
  ["Which countries and jobs do you cover?", "The company boards we are connected to, in the countries shown on your profile. Coverage grows as we add boards. A job we do not cover yet simply does not appear."],
  ["Do I need to pay before I see anything?", "You can finish your profile and see how many open jobs fit before you pay. Paying turns on alerts: Telegram alerts as soon as a match qualifies, and one email summary a day."],
  ["Is there a free option?", "Some people get a coupon from us. A coupon gives Plus for 30 days, with no card and no renewal. Enter it under Have a coupon? on the Plans page."],
  ["What are AI credits?", "An optional extra for Basic and Plus. The resume check with Build Score, tailored resumes, the best-jobs pick and chat each use credits. You can see your balance and expiry date at all times."],
];

export default function Landing() {
  const { user } = useAuth();
  const { config } = useAccount();
  const start = user ? "/dashboard" : "/login";
  return (
    <PublicFrame>
      <div className="hx-sheet">
        <section className="hx-hero" aria-labelledby="hero-title">
          <h1 id="hero-title">Jobs that fit your resume, checked every day.</h1>
          <p className="hx-sub" style={{ fontSize: 16 }}>
            Get Me Deployed reads your resume once, watches company career boards for your niche, and scores each new job from 1 to 10
            with the reasons. You decide what to apply to.
          </p>
          <div className="hx-row" style={{ justifyContent: "flex-start" }}>
            <Link to={start} className="hx-pill">{user ? "Open my jobs" : "Get started"}</Link>
            <Link to="/pricing" className="hx-pill quiet">See pricing</Link>
          </div>
          {config && config.stats.jobs > 0 && (
            <p className="hx-hint">Right now: {config.stats.jobs} open jobs from {config.stats.companies} companies on the boards we watch.</p>
          )}
        </section>

        <section aria-labelledby="how-title" className="hx-stack">
          <h2 id="how-title" className="hx-h1">How it works</h2>
          <ol className="hx-steps">
            <li><b className="hx-h2">Tell us about you</b><span className="hx-sub">Upload your resume, or answer a few short questions. Check every answer before you go on.</span></li>
            <li><b className="hx-h2">We check every day</b><span className="hx-sub">We look at company career boards for your niche and skip jobs outside your countries and places.</span></li>
            <li><b className="hx-h2">You apply</b><span className="hx-sub">Read the score and the reasons, open the company's site, and mark what you applied to.</span></li>
          </ol>
        </section>

        <section aria-labelledby="cover-title" className="hx-stack">
          <h2 id="cover-title" className="hx-h1">Jobs and internships</h2>
          <p className="hx-sub">
            Pick jobs, internships or both. We only cover the niches we have company sources for. If your niche is new to us,
            we tell you so straight away, email our team, and say we are working to add it within 24 hours. When it is added,
            we email you. Coverage changes as we add boards, so check the dashboard for what is new.
          </p>
        </section>

        {config && (
          <section aria-labelledby="price-title" className="hx-stack">
            <h2 id="price-title" className="hx-h1">Pricing</h2>
            <PlanCards plans={config.plans} />
            <BundleNote config={config} />
            <PackCard config={config} />
            <p className="hx-hint">{config.refund.text}</p>
            <p><Link className="hx-link" to="/pricing">Full pricing and refund details</Link></p>
          </section>
        )}

        <section aria-labelledby="msg-title" className="hx-notice">
          <b id="msg-title">Alerts today:</b> Telegram alerts as soon as a match qualifies, and one email summary a day at 9 AM. <b>WhatsApp alerts: coming soon.</b>
        </section>

        <section aria-labelledby="faq-title" className="hx-stack hx-faq">
          <h2 id="faq-title" className="hx-h1">Questions</h2>
          {FAQ.map(([q, a]) => (
            <details key={q}><summary>{q}</summary><p>{a}</p></details>
          ))}
        </section>
      </div>
    </PublicFrame>
  );
}

export function Pricing() {
  const { user } = useAuth();
  const { config } = useAccount();
  return (
    <PublicFrame>
      <div className="hx-sheet">
        <h1 className="hx-h1">Pricing</h1>
        {!config && <p className="hx-sub">Loading prices.</p>}
        {config && (
          <>
            <p className="hx-sub">All prices are in Indian rupees and include GST. You pay in rupees only for now.</p>
            <PlanCards plans={config.plans} />
            <BundleNote config={config} />
            <PackCard config={config} />
            <div className="hx-card plain" style={{ display: "grid", gap: 8 }}>
              <h2 className="hx-h2">Refunds</h2>
              <p className="hx-sub">{config.refund.text}</p>
              <p className="hx-sub">The Basic price is {rupees(config.plans[0]?.pricePaise ?? 9900)}. Only that price can be refunded. AI credits are never refunded.</p>
            </div>
            <p><Link className="hx-pill" to={user ? "/plans" : "/login"}>{user ? "Choose a plan" : "Sign in to choose a plan"}</Link></p>
          </>
        )}
      </div>
    </PublicFrame>
  );
}
