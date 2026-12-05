import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, ArrowRight, ArrowSquareOut, FadersHorizontal, MagnifyingGlass, Star } from "@phosphor-icons/react";
import { api, errorText, type Match } from "../api";
import { useAccount } from "../account";
import { track } from "../telemetry";
import { AppFrame, ErrorLine, Loading, useApp } from "../components/app";

type Tab = "new" | "saved" | "applied" | "dismissed";
const TABS: [Tab, string][] = [["new", "New"], ["saved", "Saved"], ["applied", "Applied"], ["dismissed", "Not for me"]];
const TONES = ["t-mint", "t-rose", "t-sage", "t-sky", "t-sand", "t-blush", "t-leaf"];
const tone = (s: string) => TONES[[...s].reduce((a, c) => a + c.charCodeAt(0), 0) % TONES.length];
const TOUR_KEY = "hirely-tour-done";

export default function Jobs() {
  const { account } = useAccount();
  const { say, toast } = useApp();
  const [tab, setTab] = useState<Tab>("new");
  const [kind, setKind] = useState<"job" | "internship">("job");
  const [minScore, setMinScore] = useState(0);
  const [query, setQuery] = useState("");
  const [cache, setCache] = useState<Partial<Record<Tab, Match[]>>>({});
  const [subscribed, setSubscribed] = useState<boolean | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [tour, setTour] = useState(() => { try { return localStorage.getItem(TOUR_KEY) !== "1"; } catch { return true; } });
  const [tourStep, setTourStep] = useState(0);

  const load = async (t: Tab) => {
    setError("");
    try {
      const r = await api.matches(t);
      setCache((c) => ({ ...c, [t]: r.matches }));
      setSubscribed(r.subscribed);
    } catch (e) { setError(errorText(e)); }
  };
  useEffect(() => { void load(tab); }, [tab]); // eslint-disable-line react-hooks/exhaustive-deps

  const all = cache[tab];
  const shown = useMemo(() => (all ?? []).filter((m) =>
    m.jobType === kind &&
    m.score >= minScore &&
    `${m.title} ${m.company} ${m.location}`.toLowerCase().includes(query.trim().toLowerCase())), [all, kind, minScore, query]);
  const selected = shown.find((m) => m.id === picked) ?? shown[0];

  useEffect(() => {
    if (selected && selected.score >= 9 && tab === "new") say("cheer", "A 9 or higher. This one is worth a look today.");
  }, [selected?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const move = async (m: Match, status: Match["status"], msg: string) => {
    setBusyId(m.id);
    try {
      await api.updateMatch(m.id, { status });
      setCache((c) => ({ ...c, [tab]: (c[tab] ?? []).filter((x) => x.id !== m.id) }));
      setOpen(false);
      toast(msg);
      if (status === "applied") say("cheer", "Well done. I am rooting for you.");
      else say("think", "Noted. There are other matches for you.");
    } catch (e) { setError(errorText(e)); } finally { setBusyId(null); }
  };

  const feedback = async (m: Match, f: "good" | "bad") => {
    try {
      await api.updateMatch(m.id, { feedback: f });
      setCache((c) => ({ ...c, [tab]: (c[tab] ?? []).map((x) => (x.id === m.id ? { ...x, feedback: f } : x)) }));
      toast(f === "good" ? "Thanks. We will show more like this." : "Thanks. We will show less like this.");
    } catch (e) { setError(errorText(e)); }
  };

  const toggleSaved = async (m: Match) => {
    const next = !m.saved;
    try {
      await api.updateMatch(m.id, { saved: next });
      setCache((c) => {
        const here = (c[tab] ?? []).map((x) => (x.id === m.id ? { ...x, saved: next } : x));
        // Other tabs are reloaded when opened, so drop them from the cache.
        return { [tab]: tab === "saved" && !next ? here.filter((x) => x.id !== m.id) : here };
      });
      toast(next ? "Saved. Find it in the Saved tab." : "Removed from Saved");
    } catch (e) { setError(errorText(e)); }
  };

  const endTour = () => { setTour(false); try { localStorage.setItem(TOUR_KEY, "1"); } catch { /* storage blocked: tour shows again */ } };
  const TOUR = [
    "These are your matches. Each job has a score from 1 to 10 and the reasons behind it.",
    "Open the company's site with Apply. Then press I applied, so you keep track.",
    "The rail shows your AI credits and the ask-the-team button. Tap the pet any time to ask us something.",
  ];

  const newCount = account?.matches.total ?? 0;

  return (
    <AppFrame variant="jobs">
      <section className="hx-listcol" aria-label="Your matches">
        <div className="hx-search">
          <label className="sr" htmlFor="q">Search your matches</label>
          <input id="q" className="hx-input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search your matches" />
          <button type="button" className="hx-press hx-round quiet square" aria-label={minScore ? "Showing scores 6 and up. Tap to show all" : "Show only scores 6 and up"} title="Score filter"
            onClick={() => setMinScore(minScore ? 0 : 6)}><FadersHorizontal size={18} weight={minScore ? "fill" : "bold"} /></button>
          <span className="hx-round" aria-hidden><MagnifyingGlass size={17} weight="bold" /></span>
        </div>
        <div className="hx-seg" role="group" aria-label="Jobs or internships">
          {(["job", "internship"] as const).map((k) => (
            <button key={k} type="button" className="hx-press" aria-pressed={kind === k} onClick={() => setKind(k)}>{k === "job" ? "Jobs" : "Internships"}</button>
          ))}
        </div>
        <div className="hx-tabs" role="tablist" aria-label="Match status">
          {TABS.map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} className="hx-press" onClick={() => { setTab(id); setPicked(null); }}>{label}</button>
          ))}
        </div>
        <div className="hx-filter" aria-label="Score filter">
          {[[0, "All scores"], [6, "6 and up"], [8, "8 and up"]].map(([v, l]) => (
            <button key={v} type="button" className="hx-press hx-chip" aria-pressed={minScore === v} onClick={() => setMinScore(v as number)}>{l}</button>
          ))}
        </div>
        {subscribed === false && (
          <p className="hx-notice warn" style={{ margin: "0 6px 8px" }}>Alerts are off until you choose a plan. <Link to="/plans" className="hx-link">See plans</Link></p>
        )}
        <ErrorLine msg={error} />
        {!all && !error && <Loading label="Loading your matches" />}
        {all && (
          <ul className="hx-list" aria-label="Matches">
            {shown.map((m) => (
              <li key={m.id}>
                <button type="button" className="hx-press hx-job" aria-pressed={selected?.id === m.id} onClick={() => { setPicked(m.id); setOpen(true); }}>
                  <span className="company">{m.company}</span>
                  <span className="title">{m.title}</span>
                  <span className="meta">{m.remote ? "Remote" : m.location || "Location not stated"}{m.saved ? " · Saved" : ""}</span>
                  <span className="score">{m.score}/10 match</span>
                  <span className="hx-tags">{(m.countries.length ? m.countries.slice(0, 2) : []).map((c, i) => <span key={c} className={`hx-tag ${TONES[i % TONES.length]}`}>{c}</span>)}</span>
                  <span className="side"><span className={`hx-mono ${tone(m.company)}`} aria-hidden>{m.company.slice(0, 1)}</span><span className="hx-go" aria-hidden><ArrowRight size={15} weight="bold" /></span></span>
                </button>
              </li>
            ))}
            {!shown.length && (
              <li className="hx-empty">
                {subscribed === false && tab === "new" && !query && !minScore
                  ? "Choose a plan to start your alerts. Your matches appear here once alerts are on."
                  : tab === "saved" && !query && !minScore
                    ? "No saved jobs yet. Tap the star on a job to keep it here."
                  : tab === "new" && !query && !minScore
                    ? "No new matches yet. We check company boards every day, and new matches appear here on their own."
                    : "Nothing matches these filters."}
              </li>
            )}
          </ul>
        )}
      </section>

      <article className={`hx-detail ${open ? "open" : ""}`} aria-label="Match details">
        {selected ? (
          <>
            <button type="button" className="hx-press hx-round square hx-back" aria-label="Back to the list" onClick={() => setOpen(false)}><ArrowLeft size={18} weight="bold" /></button>
            <div className="hx-detail-top">
              <button type="button" className="hx-press hx-round square quiet" aria-label={selected.saved ? "Remove from Saved" : "Save this job"} title={selected.saved ? "Remove from Saved" : "Save this job"} aria-pressed={selected.saved} onClick={() => toggleSaved(selected)}>
                <Star size={18} weight={selected.saved ? "fill" : "bold"} />
              </button>
            </div>
            <div className="hx-detail-scroll">
              <div className="hx-heroes" aria-hidden><span className={tone(selected.company)}>{selected.company.slice(0, 1)}</span><span>{selected.score}</span></div>
              <p className="hx-company">{selected.company}</p>
              <h1>{selected.title}</h1>
              <p className="hx-sub">{selected.salary ? `Salary: ${selected.salary}` : "Salary not stated by the employer"}</p>
              <div className="hx-tags">
                {selected.location && <span className="hx-tag t-mint">{selected.location}</span>}
                {selected.remote && <span className="hx-tag t-sky">Remote</span>}
                {selected.tailored && <span className="hx-tag t-sage">Tailored resume ready</span>}
              </div>
              <h3>Why it scored {selected.score} out of 10</h3>
              {selected.reasons.length > 0 ? (
                <ol className="hx-why">{selected.reasons.map((r) => <li key={r}>{r}</li>)}</ol>
              ) : (
                <p className="hx-sub">{selected.why || "No reasons were saved for this match."}</p>
              )}
              {!selected.active && <p className="hx-notice warn" style={{ marginTop: 16 }}>This listing may be closed. Check the company site before you apply.</p>}
              <h3>Your next step</h3>
              <div className="hx-row" style={{ justifyContent: "flex-start" }}>
                <Link className="hx-press hx-pill quiet small" to={`/ai?match=${encodeURIComponent(selected.id)}`}>Tailored resume for this job (AI, 4 credits)</Link>
              </div>
              <div className="hx-feedback" aria-label="Was this match useful?">
                Was this useful?
                <button type="button" className="hx-press hx-chip" aria-pressed={selected.feedback === "good"} onClick={() => feedback(selected, "good")}>Yes</button>
                <button type="button" className="hx-press hx-chip" aria-pressed={selected.feedback === "bad"} onClick={() => feedback(selected, "bad")}>No</button>
              </div>
            </div>
            <div className="hx-actions">
              {/^https?:\/\//i.test(selected.url ?? "") && (
                <a className="hx-press hx-pill" href={selected.url} target="_blank" rel="noreferrer" onClick={() => track("apply_link_click")}>Apply on company site <ArrowSquareOut size={16} weight="bold" /></a>
              )}
              {tab !== "applied" && <button type="button" className="hx-press hx-pill quiet" disabled={busyId === selected.id} onClick={() => move(selected, "applied", "Marked as applied")}>I applied</button>}
              {tab !== "dismissed" && <button type="button" className="hx-press hx-pill quiet" disabled={busyId === selected.id} onClick={() => move(selected, "dismissed", "Moved to Not for me")}>Not for me</button>}
              {tab !== "new" && <button type="button" className="hx-press hx-pill quiet" disabled={busyId === selected.id} onClick={() => move(selected, "new", "Moved back to New")}>Move to New</button>}
            </div>
          </>
        ) : (
          <div className="hx-empty">{all ? "Pick a job to see why it fits you." : ""}</div>
        )}
      </article>

      {tour && (
        <div className="hx-tour" role="dialog" aria-label="Quick tour" aria-live="polite">
          <div className="hx-row"><span className="hx-badge">Tour {tourStep + 1} of 3</span><button type="button" className="hx-press hx-link" onClick={endTour}>Skip tour</button></div>
          <p>{TOUR[tourStep]}</p>
          <div className="hx-row">
            {tourStep > 0 ? <button type="button" className="hx-press hx-pill quiet small" onClick={() => setTourStep(tourStep - 1)}>Back</button> : <span />}
            {tourStep < 2
              ? <button type="button" className="hx-press hx-pill small" onClick={() => setTourStep(tourStep + 1)}>Next</button>
              : <button type="button" className="hx-press hx-pill small" onClick={endTour}>Got it</button>}
          </div>
        </div>
      )}
      <span className="sr" aria-live="polite">{newCount} new matches</span>
    </AppFrame>
  );
}
