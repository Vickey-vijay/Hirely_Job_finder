import { Bell, Briefcase, FileText, Target } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, errorText, fmtDate, type Dashboard } from "../api";
import { useAccount } from "../account";
import JobMeta from "../components/JobMeta";
import { AppFrame, CreditsLine, ErrorLine, Loading, More, useApp } from "../components/app";
import { FeedbackButton } from "../components/launch";
import { replayTour } from "../components/Tour";
import PetCompanion from "../design/PetCompanion";

const dayName = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { weekday: "long" });
const n = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

export default function Home() {
  const { account } = useAccount();
  const { credits } = useApp();
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState("");

  useEffect(() => { if (new URLSearchParams(window.location.search).get("tour") === "1") replayTour(); }, []);
  useEffect(() => { api.dashboard().then(setData).catch((e) => setError(errorText(e))); }, []);

  if (!account || (!data && !error)) return <AppFrame><Loading label="Opening your home page" /></AppFrame>;

  const p = account.profile;
  const sub = account.subscription;
  const first = (account.user.name || "there").split(/\s+/)[0];
  const weekTotal = data?.week.reduce((s, d) => s + d.count, 0) ?? 0;
  const todo: [boolean, string, string][] = ([
    [p.roles.length > 0, "Choose your job roles", "/profile"],
    [p.hasResume, "Upload your resume", "/profile"],
    [p.skills.length >= 3, "Add at least 3 skills", "/profile"],
    [p.locations.length > 0 || p.remotePref === "remote", "Add your cities, or choose remote only", "/profile"],
    [!!sub, "Choose a plan to turn alerts on", "/plans"],
  ] as [boolean, string, string][]).filter(([ok]) => !ok);
  const alerts = p.alertsPaused ? "Your alerts are paused." : sub ? "Your alerts are on." : "Alerts start when you choose a plan.";

  return (
    <AppFrame labelledBy="home-title">
      <div className="page-head">
        <h1 id="home-title">Hello, {first}</h1>
        {data && <p className="lead">{data.counts.new === 0 ? "No new jobs yet." : `You have ${n(data.counts.new, "new job")}${data.counts.strong ? `, ${data.counts.strong} of them a strong fit` : ""}.`} {alerts}</p>}
      </div>
      <ErrorLine msg={error} />

      <nav className="quick" aria-label="What would you like to do?">
        <Link to="/jobs" className="quick-tile primary" data-t="home-open-jobs"><Briefcase size={30} aria-hidden /><span>See my jobs</span></Link>
        <Link to="/profile#want" className="quick-tile" data-t="home-roles"><Target size={30} aria-hidden /><span>Change what I want</span></Link>
        <Link to="/profile#resume" className="quick-tile" data-t="home-resume"><FileText size={30} aria-hidden /><span>My resume</span></Link>
        <Link to="/settings#alerts" className="quick-tile" data-t="home-alerts"><Bell size={30} aria-hidden /><span>Alerts and email</span></Link>
      </nav>

      {data && (
        <section className="hx-stack" aria-labelledby="top-title">
          <h2 id="top-title">Best new matches</h2>
          {data.top.length === 0 && <p className="hx-sub">We check company career boards through the day. New matches appear here on their own.</p>}
          {data.top.length > 0 && (
            <ul className="rows">
              {data.top.slice(0, 4).map((m) => (
                <li key={m.id}>
                  <Link to={`/jobs?job=${encodeURIComponent(m.id)}`} className="item" data-t="home-job">
                    <span className="company">{m.company}</span>
                    <span>{m.title}</span>
                    <JobMeta location={m.location} score={m.score} />
                    <span className="end" aria-hidden>&rsaquo;</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <div className="more-list">
        {todo.length > 0 && (
          <More title="Finish setting up" hint={`${n(todo.length, "step")} left`} open={todo.length > 0 && !sub}>
            <ul className="rows">
              {todo.map(([, label, to]) => <li key={label}><Link to={to} className="item" data-t="home-todo"><span>{label}</span><span className="end" aria-hidden>&rsaquo;</span></Link></li>)}
            </ul>
            {!sub && <p><Link to="/plans#coupon" className="hx-link" data-t="home-coupon">Have a coupon?</Link></p>}
          </More>
        )}
        {data && (
          <More title="Your activity" hint={`${data.counts.saved} saved, ${data.counts.applied} applied`} t="home-activity">
            <dl className="hx-dl">
              <div><dt>Added in the last 24 hours</dt><dd>{data.counts.today}</dd></div>
              <div><dt>Saved jobs</dt><dd><Link to="/jobs?tab=saved">{data.counts.saved}</Link></dd></div>
              <div><dt>Jobs you applied to</dt><dd><Link to="/jobs?tab=applied">{data.counts.applied}</Link></dd></div>
              <div><dt>Matches found in 7 days</dt><dd>{weekTotal}</dd></div>
              {data.week.map((d) => <div key={d.day}><dt>{dayName(d.day)}</dt><dd>{d.count}</dd></div>)}
            </dl>
          </More>
        )}
        <More title="Plan and AI credits" hint={sub ? `${sub.planName} plan${sub.periodEnd ? `, ${sub.autoRenews ? "renews" : "ends"} ${fmtDate(sub.periodEnd)}` : ""}` : "No plan yet"}>
          <CreditsLine credits={credits} />
          {(!credits || credits.granted === 0) && <p className="hx-hint">You have no AI credits.</p>}
          <p><Link to="/plans" className="hx-link" data-t="home-plans">{sub ? "Manage plan or add credits" : "Choose a plan"}</Link></p>
        </More>
      </div>

      <div><FeedbackButton /></div>
      <PetCompanion />
    </AppFrame>
  );
}
