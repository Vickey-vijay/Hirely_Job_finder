import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Briefcase, CheckCircle, Circle, ShieldCheck, Sparkle, Star, PaperPlaneTilt } from "@phosphor-icons/react";
import { api, errorText, fmtDate, type Dashboard } from "../api";
import { useAuth } from "../auth";
import { useAccount } from "../account";
import { AppFrame, CreditRing, CreditsSummary, ErrorLine, Loading, useApp } from "../components/app";
import { FeedbackButton } from "../components/launch";

const dayName = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { weekday: "short" });

export default function Home() {
  const { user } = useAuth();
  const { account, config } = useAccount();
  const { credits } = useApp();
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState("");

  useEffect(() => { api.dashboard().then(setData).catch((e) => setError(errorText(e))); }, []);

  if (!account || (!data && !error)) return <AppFrame variant="wide"><Loading label="Opening your dashboard" /></AppFrame>;

  const p = account.profile;
  const sub = account.subscription;
  const first = (account.user.name || "there").split(/\s+/)[0];
  const peak = Math.max(1, ...(data?.week.map((d) => d.count) ?? [1]));
  const weekTotal = data?.week.reduce((s, d) => s + d.count, 0) ?? 0;
  const checklist: [boolean, string, string][] = [
    [p.roles.length > 0, "Job roles chosen", "/profile"],
    [p.hasResume, "Resume uploaded", "/profile"],
    [p.skills.length >= 3, "At least 3 skills", "/profile"],
    [p.locations.length > 0 || p.remotePref === "remote", "Preferred cities or remote only", "/profile"],
    [!!sub, "Plan active, so alerts are on", "/plans"],
  ];
  const done = checklist.filter(([ok]) => ok).length;
  const tiles = data ? [
    { label: "New matches", value: data.counts.new, note: `${data.counts.today} added in the last 24 hours`, Icon: Briefcase, tone: "t-mint" },
    { label: "Strong matches", value: data.counts.strong, note: "New jobs scoring 8 or more", Icon: Sparkle, tone: "t-sand" },
    { label: "Saved", value: data.counts.saved, note: "Jobs you starred", Icon: Star, tone: "t-sky" },
    { label: "Applied", value: data.counts.applied, note: "Jobs you marked applied", Icon: PaperPlaneTilt, tone: "t-rose" },
  ] : [];

  return (
    <AppFrame variant="wide">
      <main className="hx-main onb" aria-labelledby="home-title">
        <header>
          <div>
            <h1 id="home-title" className="hx-h1">Good to see you, {first}</h1>
            <p className="hx-sub">{p.alertsPaused ? "Your alerts are paused." : sub ? `Your alerts are on. Telegram alerts come as soon as a match qualifies${p.maxAlertsPerDay ? `, up to ${p.maxAlertsPerDay} a day` : ""}. One email summary a day.` : "Alerts start when you choose a plan."}</p>
          </div>
          <div className="hx-row" style={{ justifyContent: "flex-end" }}>
            {user?.isAdmin && !config?.site?.adminHostConfigured && <Link to="/admin" className="hx-press hx-pill quiet small"><ShieldCheck size={16} weight="fill" aria-hidden /> Admin</Link>}
            <FeedbackButton className="hx-press hx-pill quiet small" />
            <Link to="/jobs" className="hx-press hx-pill">Open my jobs <ArrowRight size={16} weight="bold" aria-hidden /></Link>
          </div>
        </header>
        <ErrorLine msg={error} />

        {data && (
          <>
            <ul className="hx-tiles">
              {tiles.map(({ label, value, note, Icon, tone }) => (
                <li key={label}>
                  <Link to="/jobs" className="hx-press hx-tile">
                    <span className={`ic ${tone}`} aria-hidden><Icon size={20} weight="fill" /></span>
                    <b>{value}</b><strong>{label}</strong><span>{note}</span>
                  </Link>
                </li>
              ))}
            </ul>

            <div className="hx-aigrid">
              <div className="hx-aicol">
                <section className="hx-card plain hx-stack" aria-labelledby="top-title">
                  <div className="hx-row"><h2 id="top-title" className="hx-h2">Your top new matches</h2><Link to="/jobs" className="hx-link">See all</Link></div>
                  {data.top.length === 0 && <p className="hx-sub">No new matches yet. We check company career boards through the day, and new ones appear here.</p>}
                  {data.top.map((m) => (
                    <Link key={m.id} to="/jobs" className="hx-press hx-pickrow">
                      <span className="mono" aria-hidden>{m.company.slice(0, 1)}</span>
                      <span className="text"><b>{m.company}</b><span>{m.title}{m.location ? ` · ${m.location}` : ""}</span></span>
                      <span className="pts">{m.score}/10</span>
                    </Link>
                  ))}
                </section>
              </div>

              <div className="hx-aicol">
                <section className="hx-card plain hx-stack" aria-labelledby="week-title">
                  <div className="hx-row"><h2 id="week-title" className="hx-h2">Matches found, last 7 days</h2><span className="hx-hint">{weekTotal} in total</span></div>
                  <ul className="hx-week" aria-label="Matches found each day">
                    {data.week.map((d) => (
                      <li key={d.day} aria-label={`${dayName(d.day)}: ${d.count}`}>
                        <em>{d.count}</em>
                        <span className="col"><span style={{ height: `${(d.count / peak) * 100}%` }} /></span>
                        <small>{dayName(d.day)}</small>
                      </li>
                    ))}
                  </ul>
                </section>

                <section className="hx-card plain hx-stack" aria-labelledby="plan-title">
                  <h2 id="plan-title" className="hx-h2">Plan and AI credits</h2>
                  <p className="hx-sub">{sub ? `${sub.planName} plan${sub.periodEnd ? `, ${sub.autoRenews ? "renews" : "ends"} ${fmtDate(sub.periodEnd)}` : ""}` : "No plan yet."}</p>
                  {credits && credits.granted > 0 ? (
                    <div className="hx-row" style={{ justifyContent: "flex-start", gap: 18 }}>
                      <div className="hx-ringink"><CreditRing remaining={credits.remaining} granted={credits.granted} used={credits.used} /></div>
                      <div style={{ flex: "1 1 200px" }}><CreditsSummary credits={credits} /></div>
                    </div>
                  ) : <p className="hx-hint">You have no AI credits.</p>}
                  <div className="hx-row" style={{ justifyContent: "flex-start" }}>
                    <Link to="/plans" className="hx-press hx-pill quiet small">{sub ? "Manage plan or top up" : "Choose a plan"}</Link>
                    {!sub && <Link to="/plans#coupon" className="hx-press hx-pill quiet small">Have a coupon?</Link>}
                    <Link to="/ai" className="hx-press hx-pill quiet small">AI Resume</Link>
                  </div>
                </section>

                <section className="hx-card plain hx-stack" aria-labelledby="ready-title">
                  <div className="hx-row"><h2 id="ready-title" className="hx-h2">Profile readiness</h2><span className="hx-hint">{done} of {checklist.length} done</span></div>
                  <div className="hx-bar" role="progressbar" aria-valuemin={0} aria-valuemax={checklist.length} aria-valuenow={done}><span style={{ width: `${(done / checklist.length) * 100}%` }} /></div>
                  <ul className="hx-checks">
                    {checklist.map(([ok, label, to]) => (
                      <li key={label}>
                        {ok ? <CheckCircle size={20} weight="fill" aria-label="Done" /> : <Circle size={20} weight="bold" aria-label="To do" />}
                        <span>{label}</span>
                        {!ok && <Link to={to} className="hx-link">Add</Link>}
                      </li>
                    ))}
                  </ul>
                </section>
              </div>
            </div>
          </>
        )}
      </main>
    </AppFrame>
  );
}
