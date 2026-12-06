import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, errorText, fmtDate, type Match, type ResumeCheck } from "../api";
import { useAccount } from "../account";
import JobMeta from "../components/JobMeta";
import { AI_SOON, AI_TOOLS_LIVE } from "../features";
import { AppFrame, CreditsLine, ErrorLine, Loading, useApp } from "../components/app";

const SCORE_LABELS: [keyof ResumeCheck["subscores"], string][] = [["match", "Fit to the role"], ["clarity", "Clarity"], ["impact", "Results shown"], ["skills", "Skills stated"]];
type Tool = "tailor" | "check" | "picks";
const TOOLS: [Tool, string][] = [["tailor", "Tailor resume"], ["check", "Check resume"], ["picks", "Best jobs"]];

export default function AiResume() {
  const { account, config } = useAccount();
  const { toast, credits, refreshCredits } = useApp();
  const [params] = useSearchParams();
  const preMatch = params.get("match");
  const [tool, setTool] = useState<Tool>("tailor");

  // Build Score
  const [check, setCheck] = useState<{ result: ResumeCheck; createdAt: string } | null | undefined>(undefined);
  const [target, setTarget] = useState("");
  const [checkBusy, setCheckBusy] = useState(false);
  const [checkErr, setCheckErr] = useState("");

  // Best jobs
  const [picks, setPicks] = useState<Awaited<ReturnType<typeof api.bestJobs>>["picks"] | null>(null);
  const [pickBusy, setPickBusy] = useState(false);
  const [pickErr, setPickErr] = useState("");

  // Tailored resume
  const [matches, setMatches] = useState<Match[] | null>(null);
  const [matchId, setMatchId] = useState(preMatch ?? "");
  const [tailored, setTailored] = useState<{ content: string; unverified: string[]; createdAt?: string; title?: string; company?: string } | null>(null);
  const [tailorBusy, setTailorBusy] = useState(false);
  const [tailorErr, setTailorErr] = useState("");
  const [jobSearch, setJobSearch] = useState("");

  useEffect(() => {
    api.resumeCheck().then((r) => { setCheck(r.check); }).catch(() => setCheck(null));
    api.matches("new").then((r) => setMatches(r.matches)).catch(() => setMatches([]));
  }, []);

  // Only ask for a saved tailored resume when the list says one exists. The server answers 404 for a job with none,
  // which showed as an untraced error in the browser console during the walkthrough.
  // Not in the "new" list (for example a saved job): ask once, since the list cannot say.
  const listed = matches?.find((m) => m.id === matchId);
  const mayHaveTailor = !!matchId && matches !== null && (listed ? listed.tailored : true);
  useEffect(() => {
    if (!matchId || !mayHaveTailor) { setTailored(null); return; }
    api.tailored(matchId).then((t) => setTailored(t)).catch(() => setTailored(null));
  }, [matchId, mayHaveTailor]);

  if (!account || !config) return <AppFrame><Loading label="Loading the AI tools" /></AppFrame>;

  const hasPlan = !!account.subscription;
  const hasResume = account.profile.hasResume;
  const aiOn = config.ai;
  const cost = config.creditCosts;
  const blocked = !AI_TOOLS_LIVE ? AI_SOON : !aiOn ? "AI features are not switched on yet." : !hasPlan ? "AI features are part of Basic and Plus. Choose a plan to use them." : !hasResume ? "Upload your resume first, so there is something to work from." : "";

  const runCheck = async () => {
    setCheckBusy(true); setCheckErr("");
    try {
      const r = await api.runResumeCheck(target.trim());
      setCheck({ result: r.result, createdAt: new Date().toISOString() });
      await refreshCredits();
      toast("Your Build Score is ready");
    } catch (e) { setCheckErr(errorText(e)); } finally { setCheckBusy(false); }
  };

  const runPicks = async () => {
    setPickBusy(true); setPickErr("");
    try {
      const r = await api.bestJobs();
      setPicks(r.picks);
      await refreshCredits();
    } catch (e) { setPickErr(errorText(e)); } finally { setPickBusy(false); }
  };

  const runTailor = async () => {
    if (!matchId) return;
    setTailorBusy(true); setTailorErr("");
    try {
      const r = await api.tailor(matchId);
      const m = matches?.find((x) => x.id === matchId);
      setTailored({ content: r.content, unverified: r.unverified, title: m?.title, company: m?.company });
      if (r.charged) await refreshCredits();
      toast(r.charged ? "Tailored resume ready" : "Opened your saved tailored resume");
    } catch (e) { setTailorErr(errorText(e)); } finally { setTailorBusy(false); }
  };

  const found = (matches ?? []).filter((m) => `${m.company} ${m.title}`.toLowerCase().includes(jobSearch.trim().toLowerCase()));
  const chosen = matches?.find((m) => m.id === matchId);

  return (
    <AppFrame labelledBy="ai-title">
      <div className="page-head">
        <h1 id="ai-title">AI tools</h1>
        <p className="lead">Optional help with your resume. Each action shows what it costs.</p>
        <CreditsLine credits={credits} />
      </div>

      {blocked && (
        <p className="hx-notice warn" role="status">
          {blocked}{" "}
          {!aiOn ? null : !hasPlan ? <Link to="/plans" data-t="ai-plans">See plans</Link> : <Link to="/profile" data-t="ai-profile">Add my resume</Link>}
        </p>
      )}

      <div className="hx-tabs" role="tablist" aria-label="AI tools">
        {TOOLS.map(([id, label]) => (
          <button key={id} type="button" role="tab" id={`tab-${id}`} aria-selected={tool === id} onClick={() => setTool(id)} data-t={`ai-tab-${id}`}>{label}</button>
        ))}
      </div>

      {tool === "tailor" && (
        <section className="hx-stack" role="tabpanel" aria-labelledby="tab-tailor">
          <p>Rewrites your resume for one job, using only facts in your resume. Saved for that job, so opening it again is free.</p>
          {matches === null && <Loading label="Loading your jobs" />}
          {matches && matches.length === 0 && <p className="hx-sub">No new matches yet. Jobs appear here as we find them.</p>}
          {matches && matches.length > 0 && (
            <>
              {matches.length > 5 && (
                <label className="hx-field"><span>Search your jobs</span>
                  <input className="hx-input" type="search" value={jobSearch} onChange={(e) => setJobSearch(e.target.value)} />
                </label>
              )}
              <ul className="rows" role="listbox" aria-label="Choose a job" style={{ maxHeight: 320, overflowY: "auto" }}>
                {found.map((m) => (
                  <li key={m.id} role="presentation">
                    <button type="button" role="option" aria-selected={matchId === m.id} className="item" onClick={() => { setMatchId(m.id); setTailorErr(""); }} data-t="ai-pick-job">
                      <span className="company">{m.company}</span>
                      <span className="hx-sub">{m.title}</span>
                      <span className="end">{matchId === m.id ? "Chosen" : ""}</span>
                    </button>
                  </li>
                ))}
                {!found.length && <li className="hx-empty">No job matches that search.</li>}
              </ul>
            </>
          )}
          <div className="hx-stack tight">
            <div>
              <button type="button" className="hx-pill" disabled={!!blocked || !matchId || tailorBusy} onClick={runTailor} data-t="ai-tailor">
                {tailorBusy ? <span className="hx-spin" aria-hidden /> : null} {tailored ? "Open saved resume" : `Write it (${cost.tailor} credits)`}
              </button>
            </div>
            <p className="hx-hint">{matchId ? `Chosen: ${chosen?.company ?? "your job"}` : "Choose a job from the list first."}</p>
          </div>
          <ErrorLine msg={tailorErr} />
          {tailored && (
            <div className="hx-stack">
              {tailored.unverified.length > 0 && (
                <p className="hx-notice warn" role="note"><b>Check these before you use the resume.</b> They are not clearly in your resume: {tailored.unverified.join(", ")}.</p>
              )}
              <p className="hx-hint">Check every line before you send it.</p>
              <pre className="doc-pre" tabIndex={0}>{tailored.content}</pre>
              <div><a className="hx-pill quiet" href={api.tailorWordUrl(matchId)} download data-t="ai-download">Download Word file</a></div>
            </div>
          )}
        </section>
      )}

      {tool === "check" && (
        <section className="hx-stack" role="tabpanel" aria-labelledby="tab-check">
          <p>A Build Score out of 100 and the fixes to try. It is our own score, not an employer or ATS rating, and it does not promise an interview.</p>
          <label className="hx-field">
            <span>Role you want (optional)</span>
            <input className="hx-input" value={target} maxLength={80} placeholder={account.profile.roles[0] ?? "for example, Data Analyst"} onChange={(e) => setTarget(e.target.value)} />
          </label>
          <div>
            <button type="button" className="hx-pill" disabled={!!blocked || checkBusy} onClick={runCheck} data-t="ai-check">
              {checkBusy ? <span className="hx-spin" aria-hidden /> : null} Check my resume ({cost.resumeCheck} credits)
            </button>
          </div>
          <ErrorLine msg={checkErr} />
          {check === undefined && <Loading label="Loading your last check" />}
          {check && (
            <div className="section">
              <h2>Build Score: {check.result.score} out of 100</h2>
              <div className="hx-bar" aria-hidden><span style={{ width: `${check.result.score}%` }} /></div>
              <h3>Fixes to try</h3>
              <ol className="numbered">{check.result.fixes.map((s) => <li key={s}>{s}</li>)}</ol>
              <h3>What is working</h3>
              <ul className="reasons">{check.result.strengths.map((s) => <li key={s}>{s}</li>)}</ul>
              <dl className="hx-dl">
                {SCORE_LABELS.map(([k, label]) => <div key={k}><dt>{label}</dt><dd>{check.result.subscores[k]} out of 100</dd></div>)}
              </dl>
              <p className="hx-hint">Checked on {fmtDate(check.createdAt)}.</p>
            </div>
          )}
        </section>
      )}

      {tool === "picks" && (
        <section className="hx-stack" role="tabpanel" aria-labelledby="tab-picks">
          <p>Picks up to five of your current new matches and says why each one stands out.</p>
          <div>
            <button type="button" className="hx-pill" disabled={!!blocked || pickBusy} onClick={runPicks} data-t="ai-best-jobs">
              {pickBusy ? <span className="hx-spin" aria-hidden /> : null} Pick my best jobs ({cost.bestJobs} credits)
            </button>
          </div>
          <ErrorLine msg={pickErr} />
          {picks && picks.length === 0 && <p className="hx-sub">No picks came back. Try again after new matches arrive.</p>}
          {picks && picks.length > 0 && (
            <ol className="rows">
              {picks.map((p) => (
                <li key={p.matchId}>
                  <Link className="item" to={`/jobs?job=${encodeURIComponent(p.matchId)}`} data-t="ai-open-pick">
                    <span className="company">{p.company}</span>
                    <span>{p.title}</span><JobMeta location={p.location} score={p.score} />
                    <span className="hx-sub">{p.reason}</span>
                    <span className="end" aria-hidden>&rsaquo;</span>
                  </Link>
                </li>
              ))}
            </ol>
          )}
        </section>
      )}
    </AppFrame>
  );
}
