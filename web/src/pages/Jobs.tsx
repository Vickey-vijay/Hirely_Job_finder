import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, errorText, type Match } from "../api";
import { track, usage } from "../telemetry";
import { AppFrame, ErrorLine, Loading, More, useApp } from "../components/app";

type Tab = "new" | "saved" | "applied" | "dismissed";
const TABS: [Tab, string][] = [["new", "New"], ["saved", "Saved"], ["applied", "Applied"], ["dismissed", "Hidden"]];
const TOUR_KEY = "hirely-tour-done";
const TOUR = [
  "These are your matches. Each one has a fit score from 1 to 10 and the reasons.",
  "Open a job, apply on the company's site, then press I applied so you keep track.",
  "Press Ask in the menu to ask our team about your resume or interviews.",
];

export default function Jobs() {
  const { toast } = useApp();
  const [params] = useSearchParams();
  const wantTab = params.get("tab");
  const wantJob = params.get("job");
  const [tab, setTab] = useState<Tab>(TABS.some(([t]) => t === wantTab) ? (wantTab as Tab) : "new");
  const [kind, setKind] = useState<"job" | "internship">("job");
  const [minScore, setMinScore] = useState(0);
  const [query, setQuery] = useState("");
  const [cache, setCache] = useState<Partial<Record<Tab, Match[]>>>({});
  const [subscribed, setSubscribed] = useState<boolean | null>(null);
  const [picked, setPicked] = useState<string | null>(wantJob);
  const [open, setOpen] = useState(!!wantJob); // phones: one job fills the screen
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [tour, setTour] = useState(() => { try { return localStorage.getItem(TOUR_KEY) !== "1"; } catch { return true; } });
  const [tourStep, setTourStep] = useState(0);
  const detailTitle = useRef<HTMLHeadingElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const load = async (t: Tab) => {
    setError("");
    try {
      const r = await api.matches(t);
      setCache((c) => ({ ...c, [t]: r.matches }));
      setSubscribed(r.subscribed);
      // A job linked from another page may be an internship: show the list it is in.
      const linked = wantJob ? r.matches.find((m) => m.id === wantJob) : undefined;
      if (linked) setKind(linked.jobType);
    } catch (e) { setError(errorText(e)); }
  };
  useEffect(() => { void load(tab); }, [tab]); // eslint-disable-line react-hooks/exhaustive-deps

  const all = cache[tab];
  const shown = useMemo(() => (all ?? []).filter((m) =>
    m.jobType === kind &&
    m.score >= minScore &&
    `${m.title} ${m.company} ${m.location}`.toLowerCase().includes(query.trim().toLowerCase())), [all, kind, minScore, query]);
  const selected = shown.find((m) => m.id === picked) ?? shown[0];
  const filtered = !!query || !!minScore;

  const choose = (m: Match) => {
    setPicked(m.id);
    setOpen(true);
    // On a phone the job replaces the list: start at its top and tell screen readers where they are.
    if (window.matchMedia("(max-width: 860px)").matches) requestAnimationFrame(() => { window.scrollTo(0, 0); detailTitle.current?.focus({ preventScroll: true }); });
  };
  const back = () => {
    setOpen(false);
    requestAnimationFrame(() => listRef.current?.querySelector<HTMLElement>("[aria-current='true']")?.focus());
  };

  const move = async (m: Match, status: Match["status"], msg: string) => {
    setBusyId(m.id);
    try {
      await api.updateMatch(m.id, { status });
      setCache({ [tab]: (cache[tab] ?? []).filter((x) => x.id !== m.id) });
      setOpen(false);
      toast(msg);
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
      toast(next ? "Saved. Find it under Saved." : "Removed from Saved");
    } catch (e) { setError(errorText(e)); }
  };

  const endTour = () => { setTour(false); try { localStorage.setItem(TOUR_KEY, "1"); } catch { /* storage blocked: tour shows again */ } };

  const empty = subscribed === false && tab === "new" && !filtered
    ? "Choose a plan to start your alerts. Your matches appear here once alerts are on."
    : filtered ? "Nothing matches your search or filter."
      : tab === "saved" ? "No saved jobs yet. Open a job and press Save."
        : tab === "new" ? "No new matches yet. We check company boards every day."
          : "Nothing here yet.";

  return (
    <AppFrame wide labelledBy="jobs-title">
      <div className={`jobs ${open && selected ? "open" : ""}`}>
        <section className="job-list hx-stack" aria-label="Your matches">
          <h1 id="jobs-title">Jobs</h1>

          {tour && (
            <div className="hx-notice hx-stack tight" role="region" aria-label="Quick tour">
              <p aria-live="polite">{TOUR[tourStep]}</p>
              <div className="hx-row between">
                <button type="button" className="hx-link" onClick={() => (tourStep < TOUR.length - 1 ? setTourStep(tourStep + 1) : endTour())} data-t="jobs-tour-next">
                  {tourStep < TOUR.length - 1 ? `Next tip (${tourStep + 1} of ${TOUR.length})` : "Got it"}
                </button>
                {tourStep < TOUR.length - 1 && <button type="button" className="hx-link" onClick={endTour} data-t="jobs-tour-skip">Skip</button>}
              </div>
            </div>
          )}

          <div className="hx-chips" role="group" aria-label="Jobs or internships">
            {(["job", "internship"] as const).map((k) => (
              <button key={k} type="button" className="hx-chip" aria-pressed={kind === k} onClick={() => { setKind(k); setPicked(null); }} data-t={`jobs-kind-${k}`}>{k === "job" ? "Jobs" : "Internships"}</button>
            ))}
          </div>
          <div className="hx-tabs" role="tablist" aria-label="Which jobs">
            {TABS.map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => { setTab(id); setPicked(null); }} data-t={`jobs-tab-${id}`}>{label}</button>
            ))}
          </div>
          <More title="Search and filter" hint={filtered ? [query && `"${query}"`, minScore ? `fit ${minScore} and up` : ""].filter(Boolean).join(", ") : undefined} t="jobs-filter">
            <label className="hx-field"><span>Search company, title or place</span>
              <input className="hx-input" value={query} onChange={(e) => setQuery(e.target.value)} type="search" />
            </label>
            <div className="hx-chips" role="group" aria-label="Fit score">
              {[[0, "Any fit"], [6, "6 and up"], [8, "8 and up"]].map(([v, l]) => (
                <button key={v} type="button" className="hx-chip" aria-pressed={minScore === v} onClick={() => setMinScore(v as number)}>{l}</button>
              ))}
            </div>
          </More>

          {subscribed === false && <p className="hx-notice warn">Alerts are off until you choose a plan. <Link to="/plans" data-t="jobs-plans">See plans</Link></p>}
          <ErrorLine msg={error} />
          {!all && !error && <Loading label="Loading your matches" />}
          {all && !shown.length && <p className="hx-empty">{empty}</p>}
          {all && shown.length > 0 && (
            <ul className="rows" aria-label="Matches" ref={listRef}>
              {shown.map((m) => (
                <li key={m.id}>
                  <button type="button" className="item" aria-current={selected?.id === m.id ? "true" : undefined} onClick={() => choose(m)} data-t="jobs-open">
                    <span className="company">{m.company}</span>
                    <span>{m.title}</span>
                    <span className="hx-sub">{m.remote ? "Remote" : m.location || "Location not stated"} · Fit {m.score}/10{m.saved ? " · Saved" : ""}</span>
                    <span className="end" aria-hidden>&rsaquo;</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <article className="job-view" aria-label="Job details">
          {selected ? (
            <>
              <button type="button" className="hx-link job-back" onClick={back} data-t="jobs-back">&lsaquo; Back to the list</button>
              <div className="hx-stack tight">
                <p className="company">{selected.company}</p>
                <h2 tabIndex={-1} ref={detailTitle}>{selected.title}</h2>
                <p className="hx-sub">{[selected.location || (selected.remote ? "" : "Location not stated"), selected.remote ? "Remote" : "", selected.countries.slice(0, 3).join(", ")].filter(Boolean).join(" · ")}</p>
                <p className="hx-sub">{selected.salary ? `Salary: ${selected.salary}` : "The employer did not state a salary."}</p>
              </div>
              {!selected.active && <p className="hx-notice warn">This listing may be closed. Check the company site before you apply.</p>}
              <div className="hx-row">
                {/^https?:\/\//i.test(selected.url ?? "") && (
                  <a className="hx-pill" href={selected.url} target="_blank" rel="noreferrer" onClick={() => track("apply_link_click")} data-t="jobs-apply">Apply on company site</a>
                )}
                <button type="button" className="hx-pill quiet" aria-pressed={selected.saved} onClick={() => toggleSaved(selected)} data-t="jobs-save">{selected.saved ? "Saved" : "Save"}</button>
              </div>
              <div className="hx-stack tight">
                <h3>Why it fits: {selected.score} out of 10</h3>
                {selected.reasons.length > 0
                  ? <ul className="reasons">{selected.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
                  : <p className="hx-sub">{selected.why || "No reasons were saved for this match."}</p>}
              </div>
              <div className="hx-row">
                {tab !== "applied" && <button type="button" className="hx-pill quiet small" disabled={busyId === selected.id} onClick={() => move(selected, "applied", "Marked as applied")} data-t="jobs-applied">I applied</button>}
                {tab !== "dismissed" && <button type="button" className="hx-pill quiet small" disabled={busyId === selected.id} onClick={() => move(selected, "dismissed", "Hidden. Find it under Hidden.")} data-t="jobs-dismiss">Not for me</button>}
                {tab !== "new" && <button type="button" className="hx-pill quiet small" disabled={busyId === selected.id} onClick={() => move(selected, "new", "Moved back to New")} data-t="jobs-restore">Move to New</button>}
              </div>
              <div className="more-list">
                <More title="Tailor your resume for this job" hint={selected.tailored ? "Ready to open" : "Uses 4 AI credits"} t="jobs-tailor-more">
                  <p><Link className="hx-link" to={`/ai?match=${encodeURIComponent(selected.id)}`} onClick={() => usage("click", "jobs-tailor")}>Open the resume tool for {selected.company}</Link></p>
                </More>
                <More title="Was this match useful?" hint={selected.feedback === "good" ? "You said yes" : selected.feedback === "bad" ? "You said no" : undefined}>
                  <div className="hx-chips">
                    <button type="button" className="hx-chip" aria-pressed={selected.feedback === "good"} onClick={() => feedback(selected, "good")} data-t="jobs-useful-yes">Yes</button>
                    <button type="button" className="hx-chip" aria-pressed={selected.feedback === "bad"} onClick={() => feedback(selected, "bad")} data-t="jobs-useful-no">No</button>
                  </div>
                </More>
              </div>
            </>
          ) : (
            <p className="hx-empty">{all ? "Your jobs and the reasons they fit show here." : ""}</p>
          )}
        </article>
      </div>
    </AppFrame>
  );
}
