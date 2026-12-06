import { Link } from "react-router-dom";
import { useAccount } from "../account";
import { useAuth } from "../auth";
import { More } from "../components/app";
import { PublicFrame, PlanCards } from "../components/public";
import PetCompanion from "../design/PetCompanion";

const FAQ = [
  ["Is this a job board?", "No. We read your resume, watch company career boards, and show you only the openings that fit, scored 1 to 10 with the reasons. You apply on the company's own site."],
  ["What is the score?", "A rule-based fit score from 1 to 10 that compares the job with your roles, skills, places and experience. It is our estimate, not the employer's view."],
  ["Which jobs and countries do you cover?", "Jobs and internships from the company boards we are connected to, in the countries on your profile. If your niche is new to us, we tell you straight away and say we are working to add it within 24 hours. When it is added, we email you."],
  ["Do I need to pay before I see anything?", "No. Finish your profile and see how many open jobs fit before you pay. Paying turns on alerts."],
  ["How do alerts reach me?", "Telegram as soon as a match qualifies, and one email summary a day at 9 AM. WhatsApp alerts are coming soon."],
  ["Is there a free option?", "Some people get a coupon from us. It gives Plus for 30 days, with no card and no renewal."],
  ["What are AI credits?", "AI tools are coming soon. AI credits are an optional extra for Basic and Plus, used for the resume check, tailored resumes, the best-jobs pick and chat. You can always see how many you have."],
  ["Do you guarantee a job?", "No. We do not guarantee a job or an interview."],
];

export default function Landing() {
  const { user } = useAuth();
  const { config } = useAccount();
  return (
    <PublicFrame>
      <section className="hero" aria-labelledby="hero-title">
        <h1 id="hero-title">Jobs that fit your resume, checked every day.</h1>
        <p className="lead">Tell us about you once. We watch company career boards and show the jobs that fit, with reasons.</p>
        <div className="hx-row">
          <Link to={user ? "/dashboard" : "/login"} className="hx-pill" data-t="home-start">{user ? "Open my jobs" : "Get started"}</Link>
        </div>
        {config && config.stats.jobs > 0 && <p className="hx-hint">{config.stats.jobs} open jobs from {config.stats.companies} companies today.</p>}
      </section>

      <section className="section" aria-labelledby="how-title">
        <h2 id="how-title">How it works</h2>
        <ol className="numbered">
          <li><b>Add your resume</b>, or answer a few short questions.</li>
          <li><b>We check every day</b> and skip jobs outside your places.</li>
          <li><b>You apply</b> on the company's own site.</li>
        </ol>
      </section>

      {config && (
        <section className="section" aria-labelledby="price-title">
          <h2 id="price-title">Pricing</h2>
          <PlanCards plans={config.plans} full={false} />
          <p><Link className="hx-link" to="/pricing" data-t="home-pricing">See what each plan includes</Link></p>
        </section>
      )}

      <section className="section" aria-labelledby="faq-title">
        <h2 id="faq-title">Questions</h2>
        <div className="more-list">
          {FAQ.map(([q, a]) => <More key={q} title={q}><p>{a}</p></More>)}
        </div>
      </section>
      <PetCompanion />
    </PublicFrame>
  );
}
