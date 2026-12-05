import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, errorText, fmtDate, ago, type Match, type ResumeCheck } from "../api";
import { useAccount } from "../account";
import { AppFrame, CreditRing, CreditsSummary, ErrorLine, Loading, useApp } from "../components/app";

const SCORE_LABELS: [keyof ResumeCheck["subscores"], string][] = [["match", "Fit to the role"], ["clarity", "Clarity"], ["impact", "Results shown"], ["skills", "Skills stated"]];

export default function AiResume() {
  const { account, config } = useAccount();
  const { say, toast, credits, refreshCredits } = useApp();
  const [params] = useSearchParams();
  const preMatch = params.get("match");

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

  if (!account || !config) return <AppFrame variant="wide"><Loading label="Loading AI" /></AppFrame>;

  const hasPlan = !!account.subscription;
  const hasResume = account.profile.hasResume;
  const aiOn = config.ai;
  const cost = config.creditCosts;
  const blocked = !aiOn ? "AI features are not switched on yet." : !hasPlan ? "AI features are part of Basic and Plus. Choose a plan to use them." : !hasResume ? "Upload your resume first, so there is something to check." : "";

  const afterSpend = async () => { await refreshCredits(); };

  const runCheck = async () => {
    setCheckBusy(true); setCheckErr("");
    try {
      const r = await api.runResumeCheck(target.trim());
      setCheck({ result: r.result, createdAt: new Date().toISOString() });
      await afterSpend();
      say(r.result.score >= 70 ? "cheer" : "think", "Build Score ready. Start with the first fix.");
    } catch (e) { setCheckErr(errorText(e)); } finally { setCheckBusy(false); }
  };

  const runPicks = async () => {
    setPickBusy(true); setPickErr("");
    try {
      const r = await api.bestJobs();
      setPicks(r.picks);
      await afterSpend();
    } catch (e) { setPickErr(errorText(e)); } finally { setPickBusy(false); }
  };

  const runTailor = async () => {
    if (!matchId) return;
    setTailorBusy(true); setTailorErr("");
    try {
      const r = await api.tailor(matchId);
      const m = matches?.find((x) => x.id === matchId);
      setTailored({ content: r.content, unverified: r.unverified, title: m?.title, company: m?.company });
      if (r.charged) await afterSpend();
      toast(r.charged ? "Tailored resume ready" : "Opened your saved tailored resume");
    } catch (e) { setTailorErr(errorText(e)); } finally { setTailorBusy(false); }
  };


  const remaining = credits?.remaining ?? 0;

  return (
    <AppFrame variant="wide">
      <main className="hx-main onb" aria-labelledby="ai-title">
        <header>
          <div>
            <h1 id="ai-title" className="hx-h1">AI Resume</h1>
            <p className="hx-sub">Optional help with your resume. Each action uses AI credits, shown on its button.</p>
          </div>
          {credits && credits.granted > 0 && (
            <div className="hx-card plain" style={{ display: "flex", gap: 16, alignItems: "center", padding: 14, minWidth: 260 }}>
              <div style={{ transform: "scale(.6)", transformOrigin: "left center", width: 70, height: 70, margin: "-12px -16px -12px -10px" }}>
                <CreditRing remaining={remaining} granted={credits.granted} used={credits.used} />
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <b className="hx-h2" style={{ fontSize: 15 }}>{remaining} credits left</b>
                <CreditsSummary credits={credits} />
              </div>
            </div>
          )}
        </header>

        {blocked && (
          <div className="hx-notice warn" role="status">
            {blocked}{" "}
            {!aiOn ? null : !hasPlan ? <Link className="hx-link" to="/plans">See plans</Link> : <Link className="hx-link" to="/welcome">Set up my profile</Link>}
          </div>
        )}

        <div className="hx-aigrid">
          <div className="hx-aicol">
        {/* Tailored resume */}
        <section className="hx-card plain hx-stack" aria-labelledby="tr-title" style={{ gap: 12 }}>
          <div>
            <h2 id="tr-title" className="hx-h2">Tailored resume for one job</h2>
            <p className="hx-hint">Rewrites your resume for one job. It only uses facts from your resume. Check every line before you send it. Once written, it is saved for that job and opening it again is free.</p>
          </div>
          <input className="hx-input" value={jobSearch} onChange={(e) => setJobSearch(e.target.value)} placeholder="Search by company or job title" aria-label="Search your jobs" disabled={!matches?.length} />
          {matches === null && <Loading label="Loading your jobs" />}
          {matches && matches.length === 0 && <p className="hx-sub">No new matches yet. Jobs appear here as we find them.</p>}
          {matches && matches.length > 0 && (
            <div className="hx-pick" role="listbox" aria-label="Choose a job">
              {matches.filter((m) => `${m.company} ${m.title}`.toLowerCase().includes(jobSearch.trim().toLowerCase())).map((m) => (
                <button key={m.id} type="button" role="option" aria-selected={matchId === m.id} className="hx-press hx-pickrow" onClick={() => { setMatchId(m.id); setTailorErr(""); }}>
                  <span className="mono" aria-hidden>{m.company.slice(0, 1)}</span>
                  <span className="text"><b>{m.company}</b><span>{m.title}</span></span>
                  <span className="pts">{m.score}/10</span>
                </button>
              ))}
              {!matches.some((m) => `${m.company} ${m.title}`.toLowerCase().includes(jobSearch.trim().toLowerCase())) && <p className="hx-sub" style={{ padding: 12 }}>No job matches that search.</p>}
            </div>
          )}
          <div className="hx-row" style={{ justifyContent: "flex-start" }}>
            <button type="button" className={`hx-press hx-pill ${tailorBusy ? "is-busy" : ""}`} disabled={!!blocked || !matchId || tailorBusy} onClick={runTailor}>
              {tailorBusy ? <span className="hx-spin" aria-hidden /> : null} {tailored ? "Open saved tailored resume" : `Write tailored resume (${cost.tailor} credits)`}
            </button>
            <span className="hx-hint">{matchId ? `Chosen: ${matches?.find((m) => m.id === matchId)?.company ?? "your job"}` : "Choose a job from the list."}</span>
          </div>
          <ErrorLine msg={tailorErr} />
          {tailored && (
            <div className="hx-stack" style={{ gap: 12 }}>
              {tailored.unverified.length > 0 && (
                <div className="hx-notice warn" role="note">
                  <b>Check these before you use the resume.</b> They are not clearly in your resume: {tailored.unverified.join(", ")}.
                </div>
              )}
              <pre style={{ whiteSpace: "pre-wrap", fontFamily: "inherit", background: "var(--window)", borderRadius: 20, padding: 18, margin: 0, fontSize: 14, lineHeight: 1.55, maxHeight: 420, overflow: "auto", fontWeight: 600 }}>{tailored.content}</pre>
              <div className="hx-row" style={{ justifyContent: "flex-start" }}>
                <a className="hx-press hx-pill quiet small" href={api.tailorWordUrl(matchId)} download>Download Word file</a>
              </div>
            </div>
          )}
        </section>
          </div>
          <div className="hx-aicol">
        {/* Build Score */}
        <section className="hx-card plain hx-stack" aria-labelledby="bs-title" style={{ gap: 14 }}>
          <div className="hx-row">
            <div>
              <h2 id="bs-title" className="hx-h2">Resume check and Build Score</h2>
              <p className="hx-hint">Get Me Deployed's own score of how well your resume matches the role you want. It is not an employer or ATS rating, and it does not promise an interview.</p>
            </div>
          </div>
          <div className="hx-row" style={{ alignItems: "flex-end", justifyContent: "flex-start" }}>
            <label className="hx-field" style={{ flex: "1 1 220px", maxWidth: 360 }}>
              <span>Role you want (optional)</span>
              <input className="hx-input" value={target} maxLength={80} placeholder={account.profile.roles[0] ?? "for example, Data Analyst"} onChange={(e) => setTarget(e.target.value)} />
            </label>
            <button type="button" className={`hx-press hx-pill ${checkBusy ? "is-busy" : ""}`} disabled={!!blocked || checkBusy} onClick={runCheck}>
              {checkBusy ? <span className="hx-spin" aria-hidden /> : null} Check my resume ({cost.resumeCheck} credits)
            </button>
          </div>
          <ErrorLine msg={checkErr} />
          {check === undefined && <Loading label="Loading your last check" />}
          {check && (
            <div className="hx-stack" style={{ gap: 16 }}>
              <div className="hx-row" style={{ justifyContent: "flex-start", gap: 22 }}>
                <div className="hx-scorering" role="img" aria-label={`Build Score ${check.result.score} out of 100`}>
                  <svg width="120" height="120" viewBox="0 0 120 120" style={{ transform: "rotate(-90deg)" }} aria-hidden>
                    <circle cx="60" cy="60" r="52" fill="none" stroke="var(--line)" strokeWidth="10" />
                    <circle cx="60" cy="60" r="52" fill="none" stroke="var(--leaf)" strokeWidth="10" strokeLinecap="round" strokeDasharray={`${(check.result.score / 100) * 326.7} 400`} />
                  </svg>
                  <b>{check.result.score}<small>of 100</small></b>
                </div>
                <div className="hx-stack" style={{ flex: "1 1 240px", gap: 10 }}>
                  {SCORE_LABELS.map(([k, label]) => (
                    <div key={k}>
                      <div className="hx-row" style={{ fontSize: 13.5, fontWeight: 700 }}><span>{label}</span><span>{check.result.subscores[k]}</span></div>
                      <div className="hx-bar" aria-hidden><span style={{ width: `${check.result.subscores[k]}%` }} /></div>
                    </div>
                  ))}
                </div>
              </div>
              <div className="hx-stack" style={{ gap: 6 }}>
                <h3 className="hx-h2" style={{ fontSize: 15 }}>What is working</h3>
                <ul className="hx-stack" style={{ gap: 6, listStyle: "disc", paddingLeft: 20, fontSize: 14, fontWeight: 600, color: "var(--soft)" }}>{check.result.strengths.map((s) => <li key={s}>{s}</li>)}</ul>
              </div>
              <div className="hx-stack" style={{ gap: 6 }}>
                <h3 className="hx-h2" style={{ fontSize: 15 }}>Fixes to try</h3>
                <ol className="hx-stack" style={{ gap: 6, listStyle: "decimal", paddingLeft: 20, fontSize: 14, fontWeight: 600, color: "var(--soft)" }}>{check.result.fixes.map((s) => <li key={s}>{s}</li>)}</ol>
              </div>
              <p className="hx-hint">Checked {ago(check.createdAt)} ({fmtDate(check.createdAt)}).</p>
            </div>
          )}
        </section>

        {/* Best jobs */}
        <section className="hx-card plain hx-stack" aria-labelledby="bj-title" style={{ gap: 12 }}>
          <div className="hx-row">
            <div>
              <h2 id="bj-title" className="hx-h2">Best jobs picker</h2>
              <p className="hx-hint">Picks up to five of your current new matches and says why each one stands out. It only uses jobs we already matched for you.</p>
            </div>
            <button type="button" className={`hx-press hx-pill ${pickBusy ? "is-busy" : ""}`} disabled={!!blocked || pickBusy} onClick={runPicks}>
              {pickBusy ? <span className="hx-spin" aria-hidden /> : null} Pick my best jobs ({cost.bestJobs} credits)
            </button>
          </div>
          <ErrorLine msg={pickErr} />
          {picks && picks.length === 0 && <p className="hx-sub">No picks came back. Try again after new matches arrive.</p>}
          {picks && picks.length > 0 && (
            <ol className="hx-stack" style={{ gap: 10 }}>
              {picks.map((p) => (
                <li key={p.matchId} className="hx-card" style={{ display: "grid", gap: 4 }}>
                  <b className="hx-h2" style={{ fontSize: 15 }}>{p.title}</b>
                  <span className="hx-sub">{p.company}{p.location ? `, ${p.location}` : ""} &middot; {p.score}/10</span>
                  <span style={{ fontSize: 14, fontWeight: 600 }}>{p.reason}</span>
                  <span><Link className="hx-link" to="/jobs">Open it in my jobs</Link></span>
                </li>
              ))}
            </ol>
          )}
        </section>
          </div>
        </div>
      </main>
    </AppFrame>
  );
}
