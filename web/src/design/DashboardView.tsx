import { useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, ArrowSquareOut, Briefcase, ChatCircleDots, FadersHorizontal, GearSix, House, MagnifyingGlass, SignOut, Sparkle, Star } from "@phosphor-icons/react";
import Pet, { type PetMood } from "./Pet";
import "./system.css";

export type ViewJob = { id: string; title: string; company: string; location: string; mode: string; score: number; tags: string[]; why: string[]; about: string; url: string; kind: "job" | "internship"; status: "new" | "saved" | "applied" | "hidden" };
export type ViewCredits = { remaining: number; total: number; expires: string; spent: { label: string; used: number }[] } | null;

const TONES = ["t-mint", "t-rose", "t-sage", "t-sky"];
const SLICE = ["var(--blush)", "var(--leaf)", "var(--sand)", "var(--sky)"];
const tone = (s: string) => TONES[[...s].reduce((a, c) => a + c.charCodeAt(0), 0) % TONES.length];

/** Credit ring: each coloured arc is what one AI tool has used; the grey track is what is left. */
function Ring({ credits }: { credits: NonNullable<ViewCredits> }) {
  const r = 52, c = 2 * Math.PI * r;
  let offset = 0;
  return (
    <div className="hx-ring" role="img" aria-label={`${credits.remaining} of ${credits.total} AI credits left`}>
      <svg width="116" height="116" viewBox="0 0 116 116" style={{ transform: "rotate(-90deg)" }}>
        <circle cx="58" cy="58" r={r} fill="none" stroke="rgba(255,255,255,.14)" strokeWidth="10" />
        {credits.spent.map((s, i) => {
          const len = (s.used / credits.total) * c;
          const arc = <circle key={s.label} cx="58" cy="58" r={r} fill="none" stroke={SLICE[i % SLICE.length]} strokeWidth="10" strokeLinecap="round" strokeDasharray={`${Math.max(len - 10, 0.1)} ${c}`} strokeDashoffset={-offset - 5} />;
          offset += len;
          return arc;
        })}
      </svg>
      <b>{credits.remaining}<small>credits left</small></b>
    </div>
  );
}

const NAV = [["Home", House], ["Jobs", Briefcase], ["AI Resume", Sparkle], ["Ask the team", ChatCircleDots], ["Settings", GearSix]] as const;
const TABS = [["new", "New"], ["saved", "Saved"], ["applied", "Applied"], ["hidden", "Not for me"]] as const;

export default function DashboardView({ name, jobs: initial, credits }: { name: string; jobs: ViewJob[]; credits: ViewCredits }) {
  const [jobs, setJobs] = useState(initial);
  const [tab, setTab] = useState<ViewJob["status"]>("new");
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<ViewJob["kind"]>("job");
  const [strongOnly, setStrongOnly] = useState(false);
  const [picked, setPicked] = useState(initial[0]?.id);
  const [open, setOpen] = useState(false);
  const [toast, setToast] = useState("");
  const [pet, setPet] = useState<{ mood: PetMood; message?: string }>({ mood: "idle", message: `Hi ${name}, your best match today is on top.` });
  const timer = useRef(0);
  const petSay = (mood: PetMood, message?: string) => { window.clearTimeout(timer.current); setPet({ mood, message }); timer.current = window.setTimeout(() => setPet({ mood: "idle" }), 3200); };
  const say = (t: string) => { setToast(t); window.setTimeout(() => setToast(""), 2200); };
  const shown = useMemo(() => jobs.filter((j) => j.status === tab && j.kind === kind && (!strongOnly || j.score >= 8) && `${j.title} ${j.company} ${j.location}`.toLowerCase().includes(query.toLowerCase())), [jobs, tab, kind, query, strongOnly]);
  const job = shown.find((j) => j.id === picked) ?? shown[0];
  const move = (id: string, status: ViewJob["status"], msg: string) => { setJobs((all) => all.map((j) => (j.id === id ? { ...j, status } : j))); setOpen(false); say(msg); };
  const used = credits ? credits.total - credits.remaining : 0;

  return (
    <div className="hx">
      <div className="hx-window">
        <aside className="hx-rail">
          <div className="hx-me">
            <div className="hx-avatar" aria-hidden>{name.slice(0, 1)}</div>
            <h2>Hi, {name}!</h2>
            <p>{jobs.filter((j) => j.status === "new").length} new jobs fit you</p>
          </div>
          <nav className="hx-nav" aria-label="Main">
            {NAV.map(([label, Icon]) => (
              <button key={label} type="button" className="hx-press" aria-current={label === "Jobs" ? "page" : undefined}><Icon size={20} weight="fill" />{label}</button>
            ))}
          </nav>
          <div className="hx-credits">
            {credits && (<>
              <Ring credits={credits} />
              <div className="hx-legend">{credits.spent.map((s, i) => <span key={s.label}><i style={{ background: SLICE[i % SLICE.length] }} />{s.label} {s.used}</span>)}</div>
              <div className="hx-bar" role="progressbar" aria-valuemin={0} aria-valuemax={credits.total} aria-valuenow={used} aria-label="AI credits used"><span style={{ width: `${(used / credits.total) * 100}%` }} /></div>
              <div className="hx-barline"><span>{used} used</span><span>Ends {credits.expires}</span></div>
              <button type="button" className="hx-press hx-topup">Top up credits</button>
            </>)}
            <nav className="hx-nav hx-logout"><button type="button" className="hx-press"><SignOut size={20} weight="fill" />Log out</button></nav>
          </div>
        </aside>

        <section className="hx-listcol" aria-label="Your matched jobs">
          <div className="hx-search">
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search your matches" aria-label="Search your matches" />
            <button type="button" className="hx-press hx-round square quiet" aria-pressed={strongOnly} aria-label="Show only scores 8 and above" title="Scores 8 and above" onClick={() => { setStrongOnly(!strongOnly); say(strongOnly ? "Showing all scores" : "Showing scores 8 and above"); }}><FadersHorizontal size={18} weight={strongOnly ? "fill" : "bold"} /></button>
            <button type="button" className="hx-press hx-round" aria-label="Search"><MagnifyingGlass size={17} weight="bold" /></button>
          </div>
          <div className="hx-seg" role="group" aria-label="Jobs or internships">
            {(["job", "internship"] as const).map((k) => <button key={k} type="button" className="hx-press" aria-pressed={kind === k} onClick={() => setKind(k)}>{k === "job" ? "Jobs" : "Internships"}</button>)}
          </div>
          <div className="hx-tabs" role="tablist">
            {TABS.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} className="hx-press" onClick={() => setTab(id)}>{label}</button>)}
          </div>
          <ul className="hx-list">
            {shown.map((j) => (
              <li key={j.id}>
                <button type="button" className="hx-press hx-job" aria-pressed={job?.id === j.id} onClick={() => { setPicked(j.id); setOpen(true); if (j.score >= 9) petSay("cheer", "A 9 out of 10! This one is worth applying today."); }}>
                  <span className="title">{j.title}</span>
                  <span className="meta">{j.company} &middot; {j.mode}</span>
                  <span className="score">{j.score}/10 match</span>
                  <span className="hx-tags">{j.tags.slice(0, 3).map((t, i) => <span key={t} className={`hx-tag ${TONES[i]}`}>{t}</span>)}</span>
                  <span className="side"><span className={`hx-mono ${tone(j.company)}`}>{j.company.slice(0, 1)}</span><span className="hx-go"><ArrowRight size={15} weight="bold" /></span></span>
                </button>
              </li>
            ))}
            {shown.length === 0 && <li className="hx-empty">Nothing here yet. New matches appear on their own.</li>}
          </ul>
        </section>

        <article className={`hx-detail ${open ? "open" : ""}`}>
          {job ? (<>
            <button type="button" className="hx-press hx-round square hx-back" aria-label="Back to list" onClick={() => setOpen(false)}><ArrowLeft size={18} weight="bold" /></button>
            <button type="button" className="hx-press hx-round square hx-star" aria-label={job.status === "saved" ? "Remove from saved" : "Save this job"} onClick={() => move(job.id, job.status === "saved" ? "new" : "saved", job.status === "saved" ? "Removed from saved" : "Saved")}><Star size={18} weight={job.status === "saved" ? "fill" : "bold"} /></button>
            <div className="hx-detail-scroll">
              <div className="hx-heroes" aria-hidden><span className={tone(job.company)}>{job.company.slice(0, 1)}</span><span>{job.score}</span></div>
              <h1>{job.title}</h1>
              <p className="hx-sub">{job.company}</p>
              <div className="hx-tags">{job.tags.map((t, i) => <span key={t} className={`hx-tag ${TONES[i % 4]}`}>{t}</span>)}</div>
              <h3>Why it scored {job.score} out of 10</h3>
              <ol className="hx-why">{job.why.map((w) => <li key={w}>{w}</li>)}</ol>
              <h3>About the job</h3>
              <p className="body">{job.about}</p>
            </div>
            <div className="hx-actions">
              <a className="hx-press hx-pill" href={job.url} target="_blank" rel="noreferrer">Apply on company site <ArrowSquareOut size={16} weight="bold" /></a>
              <button type="button" className="hx-press hx-pill quiet" onClick={() => { move(job.id, "applied", "Marked as applied"); petSay("cheer", "Well done. I am rooting for you!"); }}>I applied</button>
              <button type="button" className="hx-press hx-pill quiet" onClick={() => { move(job.id, "hidden", "Moved to Not for me"); petSay("think", "Noted. There are better ones for you."); }}>Not for me</button>
            </div>
          </>) : <div className="hx-empty">Pick a job to see why it fits you.</div>}
        </article>
      </div>
      <Pet mood={pet.mood} message={pet.message} onOpen={() => petSay("happy", "I am here. Ask me anything about your matches or resume.")} />
      {toast && <div className="hx-toast" role="status">{toast}</div>}
    </div>
  );
}
