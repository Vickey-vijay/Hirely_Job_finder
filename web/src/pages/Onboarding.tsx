import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api, errorText, MOBILE_CONSENT_TEXT, mobileKey, type IntakeView, type Option, type Preview, type Question, type ResumeGuess } from "../api";
import { useAccount } from "../account";
import { AppFrame, ErrorLine, Loading, useApp } from "../components/app";
import Pet from "../design/Pet";

type Stage = "resume" | "chat" | "summary" | "preview";

const yesNo = (v: unknown) => (v === true ? "Yes" : v === false ? "No" : "");
/** Human text for a saved answer. */
function show(q: { kind: Question["kind"]; options: Option[] | null }, v: unknown): string {
  if (v === null || v === undefined || v === "") return "Not set";
  if (q.kind === "bool") return yesNo(v);
  const label = (x: unknown) => q.options?.find((o) => o.value === x)?.label ?? String(x);
  if (Array.isArray(v)) return v.length ? v.map(label).join(", ") : "Not set";
  return label(v);
}

export default function Onboarding() {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const review = params.get("review") === "1";
  const { account, refresh } = useAccount();
  const { say, toast } = useApp();
  const [view, setView] = useState<IntakeView | null>(null);
  const [stage, setStage] = useState<Stage | null>(null);
  const [editing, setEditing] = useState<string | null>(null); // key of an answer being changed
  const [backTo, setBackTo] = useState<Stage | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [guess, setGuess] = useState<ResumeGuess | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [niche, setNiche] = useState<string>("");
  const [summary, setSummary] = useState<{ key: string; label: string; value: unknown }[]>([]);
  const started = useRef(false);

  const load = async () => {
    const v = await api.intake();
    setView(v);
    return v;
  };

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      try {
        const v = await load();
        const hasResume = !!account?.profile.hasResume;
        const answered = v.progress.answered > 0;
        if (review && v.complete) setStage("summary");
        else if (!hasResume && !answered) setStage("resume");
        else if (v.complete) setStage("summary");
        else setStage("chat");
      } catch (e) { setError(errorText(e)); }
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (stage === "summary") void api.intakeSummary().then((s) => setSummary(s.items)).catch(() => setSummary([]));
    if (stage === "preview") void loadPreview();
  }, [stage]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadPreview = async () => {
    try {
      const p = await api.preview();
      setPreview(p);
      if (!p.covered) {
        // A new niche never blocks. Ask for it, once per role that has no open jobs yet.
        const missing = p.roles.filter((r) => r.count === 0).map((r) => r.role);
        const list = missing.length ? missing : (view?.questions.find((q) => q.key === "roles")?.value as string[] | undefined) ?? [];
        if (list[0]) {
          setNiche(list[0]);
          const r = await api.requestNiche(list[0]).catch(() => null);
          if (r) say("think", r.message);
        }
      } else {
        say("cheer", `I found ${p.count} open ${p.count === 1 ? "job" : "jobs"} that fit. Let's keep watching.`);
      }
    } catch (e) { setError(errorText(e)); }
  };

  const current: Question | null = useMemo(() => {
    if (!view) return null;
    if (editing) return view.questions.find((q) => q.key === editing) ?? null;
    return view.next;
  }, [view, editing]);

  /** The answered questions shown above the current one, as a transcript. */
  const transcript = useMemo(() => (view ? view.questions.filter((q) => q.answered && !q.contradiction) : []), [view]);

  const finishAnswer = async (key: string, value: unknown) => {
    setBusy(true); setError("");
    try {
      const r = await api.answer(key, value);
      const v = await load();
      await refresh();
      if (editing) {
        setEditing(null);
        setStage(backTo ?? "summary");
        setBackTo(null);
        toast("Saved");
        return;
      }
      if (r.complete || v.complete) {
        say("happy", "Thank you. Now let's check the summary together.");
        setStage("summary");
      } else say("think");
    } catch (e) {
      setError(errorText(e));
    } finally { setBusy(false); }
  };

  const goBack = () => {
    if (!view || !current) return;
    const idx = view.questions.findIndex((q) => q.key === current.key);
    const prev = [...view.questions.slice(0, Math.max(idx, 0))].reverse().find((q) => q.answered);
    if (prev) { setEditing(prev.key); setStage("chat"); setError(""); }
  };

  const editFromSummary = (key: string) => {
    setBackTo("summary");
    setEditing(key);
    setStage("chat");
    setError("");
  };

  if (!account || (!view && !error)) return <AppFrame variant="wide"><Loading label="Getting your questions ready" /></AppFrame>;

  const progress = view?.progress ?? { answered: 0, total: 0 };
  const n = Math.min(progress.answered + 1, Math.max(progress.total, 1));

  return (
    <AppFrame variant="wide">
      <main className="hx-main onb" id="main" aria-labelledby="onb-title">
        <header>
          <h1 id="onb-title" className="hx-h1">{stage === "resume" ? "Start with your resume" : stage === "summary" ? "Check your details" : stage === "preview" ? "Your first look" : "A few quick questions"}</h1>
          {stage === "chat" && progress.total > 0 && <span className="hx-badge">Question {n} of {progress.total}</span>}
        </header>
        {stage === "chat" && progress.total > 0 && (
          <div className="hx-progress" role="progressbar" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.answered}><span style={{ width: `${(progress.answered / progress.total) * 100}%` }} /></div>
        )}

        {stage === "resume" && <ResumeStep guess={guess} setGuess={setGuess} onDone={async () => { await refresh(); const v = await load(); setStage(v.complete ? "summary" : "chat"); }} />}

        {stage === "chat" && current && (
          <section className="hx-chat" aria-live="polite">
            {transcript.map((q) => (
              <div key={q.key} className="hx-stack" style={{ gap: 8 }}>
                <div className="hx-speaker"><div className="hx-bubble bot">{q.prompt}</div></div>
                <div className="hx-bubble me">{show(q, q.value)}</div>
              </div>
            ))}
            <QuestionInput key={current.key} q={current} busy={busy} onAnswer={(v) => finishAnswer(current.key, v)} onBack={editing ? undefined : goBack} canBack={!!view && view.questions.findIndex((q) => q.key === current.key) > 0} onCancelEdit={editing ? () => { setEditing(null); setStage(backTo ?? "summary"); setBackTo(null); } : undefined} />
            <ErrorLine msg={error} />
          </section>
        )}

        {stage === "summary" && (
          <section className="hx-stack" aria-label="Your answers">
            <div className="hx-speaker"><Pet inline mood="cheer" /><div className="hx-bubble bot">Here is what I have. Edit anything that is wrong.</div></div>
            <div className="hx-card plain hx-dl" style={{ padding: "4px 18px" }}>
              {summary.map((s) => {
                const q = view?.questions.find((x) => x.key === s.key);
                return (
                  <div key={s.key}>
                    <span>{s.label}</span>
                    <span style={{ display: "flex", gap: 10, alignItems: "center" }}>
                      {q ? show(q, s.value) : String(s.value)}
                      <button type="button" className="hx-press hx-link" onClick={() => editFromSummary(s.key)} aria-label={`Edit ${s.label}`}>Edit</button>
                    </span>
                  </div>
                );
              })}
              {!summary.length && <div><span>Loading</span><span /></div>}
            </div>
            <ErrorLine msg={error} />
            <MobileStep saved={account?.profile.mobileNumber ?? null} onSaved={refresh} />
            <div className="hx-row" style={{ justifyContent: "flex-start" }}>
              <button type="button" className="hx-press hx-pill" onClick={() => setStage("preview")} disabled={!view?.complete || !account?.profile.mobileNumber}>Looks right</button>
              <button type="button" className="hx-press hx-pill quiet" onClick={() => nav("/jobs")}>Skip to my jobs</button>
            </div>
          </section>
        )}

        {stage === "preview" && (
          <section className="hx-stack">
            {!preview && <Loading label="Looking at open jobs" />}
            {preview && preview.covered && (
              <div className="hx-notice ok">
                <b>{preview.count} open {preview.count === 1 ? "job" : "jobs"} fit this profile right now</b>
                {preview.strong > 0 && <>, {preview.strong} of them scored 7 or more</>}. Turn on alerts with a plan, or look at them first.
              </div>
            )}
            {preview && !preview.covered && (
              <div className="hx-notice warn">
                <b>{niche ? `${niche} is a new niche for us.` : "This is a new niche for us."}</b> We are working to add it within 24 hours.
                We will email you when it is added. You can still carry on.
              </div>
            )}
            {preview && preview.examples.length > 0 && (
              <div className="hx-found">
                {preview.examples.map((ex, i) => (
                  // The index keeps keys unique: two real postings can share a title and company.
                  <div key={`${i}-${ex.title}-${ex.company}`} className="hx-card plain">
                    <p className="hx-company">{ex.company}</p>
                    <b className="hx-h2">{ex.title}</b>
                    <p className="hx-sub">{ex.location ? `${ex.location} · ` : ""}{ex.score}/10 match</p>
                  </div>
                ))}
              </div>
            )}
            <div className="hx-row" style={{ justifyContent: "flex-start" }}>
              <button type="button" className="hx-press hx-pill" onClick={() => nav("/jobs")}>Go to my jobs</button>
              <button type="button" className="hx-press hx-pill quiet" onClick={() => nav("/plans")}>Choose a plan</button>
            </div>
          </section>
        )}
      </main>
    </AppFrame>
  );
}

/** The mobile number is needed to finish set-up. It is saved here, once, and can be changed later in Profile. */
function MobileStep({ saved, onSaved }: { saved: string | null; onSaved: () => Promise<void> }) {
  const [value, setValue] = useState(saved ?? "");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const unchanged = !!saved && mobileKey(value) === saved;
  const save = async () => {
    setBusy(true); setError("");
    try { await api.saveMobile({ mobileNumber: value.trim(), mobileConsent: consent }); await onSaved(); }
    catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };
  return (
    <section className="hx-card plain hx-stack" aria-labelledby="mob-title" style={{ gap: 12 }}>
      <h2 id="mob-title" className="hx-h2">Your mobile number</h2>
      {unchanged ? (
        <p className="hx-notice ok">Saved: {saved}. You can change it in Profile.</p>
      ) : (
        <>
          <p className="hx-sub">We need it to finish set-up.</p>
          <label className="hx-field">
            <span>Mobile number</span>
            <input className="hx-input" type="tel" inputMode="tel" autoComplete="tel" value={value} placeholder="+91 98765 43210" onChange={(e) => setValue(e.target.value)} />
            <span className="hx-hint">Start with + and the country code.</span>
          </label>
          <label className="hx-check">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            <span>{MOBILE_CONSENT_TEXT}</span>
          </label>
          <ErrorLine msg={error} />
          <div>
            <button type="button" className={`hx-press hx-pill small ${busy ? "is-busy" : ""}`} onClick={save} disabled={busy || !consent || !value.trim()}>
              {busy ? <span className="hx-spin" aria-hidden /> : null} Save number
            </button>
          </div>
        </>
      )}
    </section>
  );
}

function ResumeStep({ guess, setGuess, onDone }: { guess: ResumeGuess | null; setGuess: (g: ResumeGuess) => void; onDone: () => Promise<void> }) {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { say } = useApp();

  const upload = async (e: FormEvent) => {
    e.preventDefault();
    if (!file) return;
    setBusy(true); setError("");
    try {
      const r = await api.uploadResume(file);
      setGuess(r.guess);
      say("cheer", "Got it. I read your resume. Check what I found.");
    } catch (err) {
      setError(errorText(err));
    } finally { setBusy(false); }
  };

  return (
    <section className="hx-stack">
      <div className="hx-speaker"><Pet inline mood="idle" /><div className="hx-bubble bot">Upload your resume and I will read it for your roles, skills and places. You can skip this and answer questions instead.</div></div>
      {!guess && (
        <form onSubmit={upload} className="hx-stack">
          <p className="hx-hint">Your profile comes first: the other pages open once it is set up. It takes about two minutes.</p>
          <label className="hx-field">
            <span>Resume (PDF, DOCX or TXT, up to 5 MB)</span>
            <input className="hx-input hx-file" type="file" accept=".pdf,.docx,.txt,application/pdf,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              onChange={(e) => { setFile(e.target.files?.[0] ?? null); setError(""); }} />
          </label>
          <div className="hx-row" style={{ justifyContent: "flex-start" }}>
            <button type="submit" className={`hx-press hx-pill ${busy ? "is-busy" : ""}`} disabled={!file || busy}>
              {busy ? <span className="hx-spin" aria-hidden /> : null} {busy ? "Reading" : "Upload and read"}
            </button>
            <button type="button" className="hx-press hx-pill quiet" onClick={() => void onDone()}>Skip for now</button>
          </div>
          {!file && <p className="hx-hint">Choose a file to enable Upload and read, or skip for now and answer questions instead.</p>}
          <ErrorLine msg={error} />
        </form>
      )}
      {guess && (
        <div className="hx-stack">
          <div className="hx-card plain hx-dl" style={{ padding: "4px 18px" }}>
            <div><span>Roles</span><span>{guess.roles.join(", ") || "Not found"}</span></div>
            <div><span>Skills</span><span>{guess.skills.slice(0, 8).join(", ") || "Not found"}{guess.skills.length > 8 ? ` and ${guess.skills.length - 8} more` : ""}</span></div>
            <div><span>Places</span><span>{guess.locations.join(", ") || "Not found"}</span></div>
            <div><span>Experience</span><span>{guess.experienceYears !== null ? `${guess.experienceYears} years` : "Not found"}</span></div>
          </div>
          <p className="hx-hint">These are a starting point. Each one is asked again next, so you can confirm or change it.</p>
          <div><button type="button" className="hx-press hx-pill" onClick={() => void onDone()}>Continue</button></div>
        </div>
      )}
    </section>
  );
}

function QuestionInput({ q, busy, onAnswer, onBack, canBack, onCancelEdit }: {
  q: Question; busy: boolean; onAnswer: (v: unknown) => void; onBack?: () => void; canBack: boolean; onCancelEdit?: () => void;
}) {
  const [picked, setPicked] = useState<string[]>(() => (Array.isArray(q.value) ? (q.value as string[]) : []));
  const [text, setText] = useState(typeof q.value === "number" ? String(q.value) : "");
  const [custom, setCustom] = useState("");
  const [filter, setFilter] = useState("");
  const [localErr, setLocalErr] = useState("");
  // "We found X. Right?" is shown until the person answers it, unless they pick their own.
  const [chooseOwn, setChooseOwn] = useState(!q.prefilledText);
  const askPrefill = !!q.prefilledText && !chooseOwn && !q.answered;
  const editingNow = q.answered;

  const submit = (v: unknown) => { setLocalErr(""); onAnswer(v); };

  const header = (
    <div className="hx-speaker">
      <Pet inline mood="think" />
      <div className="hx-bubble bot">
        {q.contradiction && <span className="hx-badge" style={{ marginBottom: 6, display: "inline-block" }}>A quick check</span>}
        {q.contradiction && <br />}
        {q.prompt}
        {askPrefill && <><br /><br />{q.prefilledText}</>}
      </div>
    </div>
  );

  const controls = (
    <div className="hx-stack" style={{ gap: 10 }}>
      {askPrefill && (
        <div className="hx-chips">
          <button type="button" className="hx-press hx-chip big" aria-pressed="false" disabled={busy} onClick={() => submit(q.value)}>Yes, that is right</button>
          <button type="button" className="hx-press hx-chip big" aria-pressed="false" disabled={busy} onClick={() => setChooseOwn(true)}>No, let me choose</button>
        </div>
      )}
      {!askPrefill && q.kind === "single" && q.options && (
        <div className="hx-chips" role="group" aria-label={q.prompt}>
          {q.options.map((o) => (
            <button key={o.value} type="button" className="hx-press hx-chip big" aria-pressed={q.value === o.value} disabled={busy} onClick={() => submit(o.value)}>{o.label}</button>
          ))}
        </div>
      )}
      {!askPrefill && q.kind === "bool" && (
        <div className="hx-chips">
          <button type="button" className="hx-press hx-chip big" aria-pressed={q.value === true} disabled={busy} onClick={() => submit(true)}>Yes</button>
          <button type="button" className="hx-press hx-chip big" aria-pressed={q.value === false} disabled={busy} onClick={() => submit(false)}>No</button>
        </div>
      )}
      {!askPrefill && q.kind === "number" && (
        <form className="hx-row" style={{ justifyContent: "flex-start" }} onSubmit={(e) => { e.preventDefault(); const n = Number(text); if (text.trim() === "" || !Number.isFinite(n)) { setLocalErr("Enter a number."); return; } submit(n); }}>
          <label className="hx-field" style={{ width: 160 }}>
            <span className="sr">Answer</span>
            <input className="hx-input" type="number" inputMode="decimal" min={0} max={q.max ?? 50} step={q.key === "expected_salary" ? 1 : 0.5}
              value={text} onChange={(e) => setText(e.target.value)} autoFocus aria-describedby="num-hint" />
          </label>
          <button type="submit" className={`hx-press hx-pill ${busy ? "is-busy" : ""}`} disabled={busy}>{busy ? <span className="hx-spin" aria-hidden /> : null} Save</button>
          <span id="num-hint" className="hx-hint" style={{ width: "100%" }}>{q.key === "expected_salary" ? "A yearly amount, numbers only. Enter 0 for no preference." : `Between 0 and ${q.max ?? 50}.`}</span>
        </form>
      )}
      {!askPrefill && q.kind === "multi" && q.options && (
        <div className="hx-stack" style={{ gap: 10 }}>
          <input className="hx-input" placeholder="Search or type your own" aria-label="Search the list" value={filter} onChange={(e) => setFilter(e.target.value)} />
          <div className="hx-chips" role="group" aria-label={q.prompt} style={{ maxHeight: 260, overflowY: "auto" }}>
            {q.options
              .filter((o) => o.label.toLowerCase().includes(filter.toLowerCase()))
              .slice(0, 250)
              .map((o) => (
                <button key={o.value} type="button" className="hx-press hx-chip" aria-pressed={picked.includes(o.value)} disabled={busy}
                  onClick={() => setPicked((p) => (p.includes(o.value) ? p.filter((x) => x !== o.value) : p.length >= (q.max ?? 10) ? p : [...p, o.value]))}>{o.label}</button>
              ))}
          </div>
          {q.key !== "work_countries" && (
            <div className="hx-row" style={{ justifyContent: "flex-start" }}>
              <input className="hx-input" style={{ maxWidth: 280 }} placeholder="Not in the list? Type it, then press Enter" aria-label="Add your own" value={custom} onChange={(e) => setCustom(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); const c = custom.trim(); if (c && !picked.includes(c)) setPicked([...picked, c].slice(0, q.max ?? 10)); setCustom(""); } }} />
            </div>
          )}
          <div className="hx-row" style={{ justifyContent: "flex-start" }}>
            <button type="button" className={`hx-press hx-pill ${busy ? "is-busy" : ""}`} disabled={busy || (picked.length === 0 && q.key !== "locations")}
              onClick={() => { const c = custom.trim(); const list = c && !picked.includes(c) ? [...picked, c] : picked; submit(list.slice(0, q.max ?? 10)); }}>
              {busy ? <span className="hx-spin" aria-hidden /> : null} Save {picked.length ? `(${picked.length})` : ""}
            </button>
            <span className="hx-hint">{picked.length} of up to {q.max ?? 10} chosen</span>
          </div>
        </div>
      )}
      {!askPrefill && q.kind === "multi" && !q.options && <p className="hx-error">This question has no choices. Refresh the page.</p>}
      <div className="hx-row" style={{ justifyContent: "flex-start" }}>
        {onBack && canBack && <button type="button" className="hx-press hx-pill quiet small" onClick={onBack} disabled={busy}>Back</button>}
        {onCancelEdit && <button type="button" className="hx-press hx-pill quiet small" onClick={onCancelEdit} disabled={busy}>Cancel edit</button>}
      </div>
      <p className="sr" role="status">{editingNow ? "Editing an earlier answer" : ""}</p>
      <ErrorLine msg={localErr} />
    </div>
  );

  return <div className="hx-stack" style={{ gap: 14 }}>{header}{controls}</div>;
}
