import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api, errorText, MOBILE_CONSENT_TEXT, mobileKey, type IntakeView, type Option, type Preview, type Question, type ResumeGuess } from "../api";
import { useAccount } from "../account";
import { AppFrame, ErrorLine, Loading, More, useApp } from "../components/app";
import Pet from "../design/Pet";
import PhoneInput from "../components/PhoneInput";
import GroupedChoices from "../components/GroupedChoices";
import { inRupees, lakhsPreview, toLakhs } from "../salary";
import JobMeta from "../components/JobMeta";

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
  const { toast } = useApp();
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
          await api.requestNiche(list[0]).catch(() => null);
        }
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
      if (r.complete || v.complete) setStage("summary");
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

  if (!account || (!view && !error)) return <AppFrame><Loading label="Getting your questions ready" /></AppFrame>;

  const progress = view?.progress ?? { answered: 0, total: 0 };
  const n = Math.min(progress.answered + 1, Math.max(progress.total, 1));

  const saved = !!account.profile.mobileNumber;

  return (
    <AppFrame labelledBy="onb-title">
      <StepGuide stage={stage} answered={progress.answered} total={progress.total} />
      <div className="page-head">
        <h1 id="onb-title">{stage === "resume" ? "Start with your resume" : stage === "summary" ? "Check your details" : stage === "preview" ? "Your first look" : "A few quick questions"}</h1>
        {stage === "chat" && progress.total > 0 && <p className="hx-sub">Question {n} of {progress.total}</p>}
        {stage === "chat" && progress.total > 0 && (
          <div className="hx-bar" role="progressbar" aria-label="Questions answered" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.answered}><span style={{ width: `${(progress.answered / progress.total) * 100}%` }} /></div>
        )}
      </div>

      {stage === "resume" && <ResumeStep guess={guess} setGuess={setGuess} onDone={async () => {
        await refresh();
        let v = await load();
        // Everything the resume gave us is accepted for the person; the check screen lets them change any of it.
        for (let i = 0; i < 14 && v.next && v.next.foundText && v.next.value != null; i++) {
          const val = Array.isArray(v.next.value) ? v.next.value.slice(0, v.next.max ?? 10) : v.next.value;
          try { await api.answer(v.next.key, val); } catch { break; }
          v = await load();
        }
        await refresh();
        setStage(v.complete ? "summary" : "chat");
      }} />}

      {stage === "chat" && current && (
        <section className="talk" aria-live="polite">
          <QuestionInput key={current.key} q={current} busy={busy} onAnswer={(v) => finishAnswer(current.key, v)} onBack={editing ? undefined : goBack} canBack={!!view && view.questions.findIndex((q) => q.key === current.key) > 0} onCancelEdit={editing ? () => { setEditing(null); setStage(backTo ?? "summary"); setBackTo(null); } : undefined} />
          <ErrorLine msg={error} />
          {transcript.length > 0 && (
            <More title="Your earlier answers" hint={`${transcript.length} answered`} t="onboarding-history">
              <div className="talk">
                {transcript.map((q) => (
                  <div key={q.key} className="talk">
                    <div className="hx-bubble bot">{q.prompt}</div>
                    <div className="hx-bubble me">{show(q, q.value)}</div>
                  </div>
                ))}
              </div>
            </More>
          )}
        </section>
      )}

      {stage === "summary" && (
        <section className="hx-stack" aria-label="Your answers">
          <p>Here is what I have. Change anything that is wrong.</p>
          <div className="hx-dl">
            {summary.map((s) => {
              const q = view?.questions.find((x) => x.key === s.key);
              return (
                <div key={s.key}>
                  <span>{s.label}</span>
                  <span>
                    {q ? show(q, s.value) : String(s.value)}{" "}
                    <button type="button" className="hx-link" onClick={() => editFromSummary(s.key)} aria-label={`Change ${s.label}`} data-t="onboarding-edit">Change</button>
                  </span>
                </div>
              );
            })}
            {!summary.length && <div><span>Loading</span><span /></div>}
          </div>
          <ErrorLine msg={error} />
          <MobileStep saved={account.profile.mobileNumber ?? null} onSaved={refresh} />
          <div className="hx-row">
            <button type="button" className={`hx-pill ${saved ? "" : "quiet"}`} onClick={() => setStage("preview")} disabled={!view?.complete || !saved} data-t="onboarding-confirm">Looks right</button>
            <button type="button" className="hx-link" onClick={() => nav("/jobs")} data-t="onboarding-skip">Skip to my jobs</button>
          </div>
        </section>
      )}

      {stage === "preview" && (
        <section className="hx-stack">
          {!preview && <Loading label="Looking at open jobs" />}
          {preview && preview.covered && (
            <p className="hx-notice ok">
              <b>{preview.count} open {preview.count === 1 ? "job fits" : "jobs fit"} your profile right now.</b>
              {preview.strong > 0 && <> {preview.strong} scored 7 or more.</>} Choose a plan to turn alerts on, or look first.
            </p>
          )}
          {preview && !preview.covered && (
            <p className="hx-notice warn">
              <b>{niche ? `${niche} is a new niche for us.` : "This is a new niche for us."}</b> We are working to add it within 24 hours.
              We will email you when it is added. You can still carry on.
            </p>
          )}
          <div className="hx-row">
            <button type="button" className="hx-pill" onClick={() => nav("/jobs")} data-t="onboarding-jobs">Go to my jobs</button>
            <button type="button" className="hx-pill quiet" onClick={() => nav("/plans")} data-t="onboarding-plans">Choose a plan</button>
          </div>
          {preview && preview.examples.length > 0 && (
            <ul className="rows">
              {preview.examples.map((ex, i) => (
                // The index keeps keys unique: two real postings can share a title and company.
                <li key={`${i}-${ex.title}-${ex.company}`} className="hx-stack tight" style={{ padding: "16px 0" }}>
                  <p className="company">{ex.company}</p>
                  <p>{ex.title}</p>
                  <JobMeta location={ex.location} score={ex.score} />
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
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
    <section className="section" aria-labelledby="mob-title">
      <h2 id="mob-title">Your mobile number</h2>
      {unchanged ? (
        <p className="hx-notice ok">Saved: {saved}. You can change it in your profile.</p>
      ) : (
        <>
          <label className="hx-field">
            <span>Mobile number (needed to finish)</span>
            <PhoneInput value={value} onChange={setValue} />
            <span className="hx-hint">India (+91) is chosen for you. Tap the code to change the country.</span>
          </label>
          <label className="hx-check">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            <span>{MOBILE_CONSENT_TEXT}</span>
          </label>
          <ErrorLine msg={error} />
          <div>
            <button type="button" className={`hx-pill ${saved ? "quiet" : ""}`} onClick={save} disabled={busy || !consent || !value.trim()} data-t="onboarding-save-mobile">
              {busy ? <span className="hx-spin" aria-hidden /> : null} Save number
            </button>
          </div>
        </>
      )}
    </section>
  );
}

const STEPS: [Stage, string][] = [["resume", "Resume"], ["chat", "Questions"], ["summary", "Check"], ["preview", "Your jobs"]];
const SAYS: Record<Stage, string> = {
  resume: "Hi, I am Sprout. Upload your resume and I will fill in everything I can. For most people that is the only big step.",
  chat: "I filled in what I could. Just a few things are left, and you can go back any time.",
  summary: "Check my work. Change anything wrong, add your mobile number, then tap Looks right.",
  preview: "This is your first look. Open your jobs, or choose a plan to turn alerts on.",
};

/** The chain of steps in one line, with the mascot saying what to do on this screen. */
function StepGuide({ stage, answered, total }: { stage: Stage | null; answered: number; total: number }) {
  if (!stage) return null;
  const at = STEPS.findIndex(([k]) => k === stage);
  return (
    <div className="hx-stack tight">
      <ol className="steps" aria-label="Your steps">
        {STEPS.map(([k, label], i) => (
          <li key={k} className={i < at ? "done" : i === at ? "now" : ""} aria-current={i === at ? "step" : undefined}>
            <span className="dot" aria-hidden>{i < at ? "✓" : i + 1}</span><span>{label}</span>
          </li>
        ))}
      </ol>
      <div className="hx-speaker"><Pet /><div className="hx-bubble bot">{SAYS[stage]}{stage === "chat" && total > 0 ? ` ${Math.max(total - answered, 0)} left.` : ""}</div></div>
    </div>
  );
}

function ResumeStep({ guess, setGuess, onDone }: { guess: ResumeGuess | null; setGuess: (g: ResumeGuess) => void; onDone: () => Promise<void> }) {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const upload = async (e: FormEvent) => {
    e.preventDefault();
    if (!file) return;
    setBusy(true); setError("");
    try {
      const r = await api.uploadResume(file);
      setGuess(r.guess);
      await onDone(); // no extra click: what we found is filled in, and the next screen is where it is checked
    } catch (err) {
      setError(errorText(err));
    } finally { setBusy(false); }
  };

  return (
    <section className="hx-stack">
      {!guess && (
        <form onSubmit={upload} className="hx-stack">
          <label className="hx-field">
            <span>Resume (PDF, DOCX or TXT, up to 5 MB)</span>
            <input className="hx-input hx-file" type="file" accept=".pdf,.docx,.txt,application/pdf,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              onChange={(e) => { setFile(e.target.files?.[0] ?? null); setError(""); }} />
          </label>
          <div className="hx-row">
            <button type="submit" className="hx-pill" disabled={!file || busy} data-t="onboarding-upload">
              {busy ? <span className="hx-spin" aria-hidden /> : null} {busy ? "Reading your resume and filling in your answers" : "Upload and read"}
            </button>
            <button type="button" className="hx-pill quiet" onClick={() => void onDone()} data-t="onboarding-skip-resume">Skip for now</button>
          </div>
          <p className="hx-hint">Your profile comes first: the other pages open once it is set up. About two minutes.</p>
          <ErrorLine msg={error} />
        </form>
      )}
      {guess && (
        <div className="hx-stack">
          <div className="hx-dl">
            <div><span>Roles</span><span>{guess.roles.join(", ") || "Not found"}</span></div>
            <div><span>Skills</span><span>{guess.skills.slice(0, 8).join(", ") || "Not found"}{guess.skills.length > 8 ? ` and ${guess.skills.length - 8} more` : ""}</span></div>
            <div><span>Places</span><span>{guess.locations.join(", ") || "Not found"}</span></div>
            <div><span>Experience</span><span>{guess.experienceYears !== null ? `${guess.experienceYears} years` : "Not found"}</span></div>
          </div>
          <p className="hx-hint">A starting point. Each one is asked next, so you can confirm or change it.</p>
          <div><button type="button" className="hx-pill" onClick={() => void onDone()} data-t="onboarding-continue">Continue</button></div>
        </div>
      )}
    </section>
  );
}

function QuestionInput({ q, busy, onAnswer, onBack, canBack, onCancelEdit }: {
  q: Question; busy: boolean; onAnswer: (v: unknown) => void; onBack?: () => void; canBack: boolean; onCancelEdit?: () => void;
}) {
  const [picked, setPicked] = useState<string[]>(() => (Array.isArray(q.value) ? (q.value as string[]) : []));
  const lakhs = q.key === "expected_salary" && /lakhs/.test(q.prompt);
  const [text, setText] = useState(typeof q.value === "number" ? (lakhs ? toLakhs(q.value) : String(q.value)) : "");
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
      <Pet />
      <div className="hx-bubble bot">
        {q.contradiction && <b>A quick check. </b>}
        {q.prompt}
        {askPrefill && <><br /><br />{q.prefilledText}</>}
      </div>
    </div>
  );

  const controls = (
    <div className="hx-stack">
      {askPrefill && (
        <div className="hx-chips">
          <button type="button" className="hx-chip" aria-pressed="false" disabled={busy} onClick={() => submit(q.value)}>Yes, that is right</button>
          <button type="button" className="hx-chip" aria-pressed="false" disabled={busy} onClick={() => setChooseOwn(true)}>No, let me choose</button>
        </div>
      )}
      {!askPrefill && q.kind === "single" && q.options && (
        q.options.some((o) => o.group) ? (
          <div className="hx-stack">
            <input className="hx-input" placeholder="Search the list" aria-label="Search the list" value={filter} onChange={(e) => setFilter(e.target.value)} />
            <GroupedChoices label={q.prompt} options={q.options} chosen={typeof q.value === "string" ? [q.value] : []} filter={filter} disabled={busy} showChosen={false} onPick={(v) => submit(v)} />
          </div>
        ) : (
          <div className="hx-chips" role="group" aria-label={q.prompt}>
            {q.options.map((o) => (
              <button key={o.value} type="button" className="hx-chip" aria-pressed={q.value === o.value} disabled={busy} onClick={() => submit(o.value)}>{o.label}</button>
            ))}
          </div>
        )
      )}
      {!askPrefill && q.kind === "bool" && (
        <div className="hx-chips">
          <button type="button" className="hx-chip" aria-pressed={q.value === true} disabled={busy} onClick={() => submit(true)}>Yes</button>
          <button type="button" className="hx-chip" aria-pressed={q.value === false} disabled={busy} onClick={() => submit(false)}>No</button>
        </div>
      )}
      {!askPrefill && q.kind === "number" && (
        <form className="hx-stack" onSubmit={(e) => { e.preventDefault(); const n = Number(text); if (text.trim() === "" || !Number.isFinite(n)) { setLocalErr("Enter a number."); return; } submit(lakhs ? inRupees(n) : n); }}>
          <label className="hx-field" style={{ maxWidth: 240 }}>
            <span className="sr">Answer</span>
            <input className="hx-input" type="number" inputMode="decimal" min={0} max={lakhs ? 1000 : (q.max ?? 50)} step={lakhs ? 0.5 : q.key === "expected_salary" ? 1 : 0.5}
              value={text} onChange={(e) => setText(e.target.value)} autoFocus aria-describedby="num-hint" />
          </label>
          <span id="num-hint" className="hx-hint">{lakhs ? (lakhsPreview(text) || "In lakhs per year. Type 12 for 12 lakhs. Enter 0 for no preference.") : q.key === "expected_salary" ? "A yearly amount, numbers only. Enter 0 for no preference." : `Between 0 and ${q.max ?? 50}.`}</span>
          <div><button type="submit" className="hx-pill" disabled={busy} data-t="onboarding-answer">{busy ? <span className="hx-spin" aria-hidden /> : null} Save</button></div>
        </form>
      )}
      {!askPrefill && q.kind === "multi" && q.options && (
        <div className="hx-stack">
          <input className="hx-input" placeholder="Search or type your own" aria-label="Search the list" value={filter} onChange={(e) => setFilter(e.target.value)} />
          <GroupedChoices label={q.prompt} options={q.options} chosen={picked} filter={filter} disabled={busy}
            onPick={(v) => setPicked((p) => (p.includes(v) ? p.filter((x) => x !== v) : p.length >= (q.max ?? 10) ? p : [...p, v]))} />
          {q.key !== "work_countries" && (
            <div>
              <input className="hx-input" placeholder="Not in the list? Type it, press Enter" aria-label="Add your own" value={custom} onChange={(e) => setCustom(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); const c = custom.trim(); if (c && !picked.includes(c)) setPicked([...picked, c].slice(0, q.max ?? 10)); setCustom(""); } }} />
            </div>
          )}
          <div className="hx-row">
            <button type="button" data-t="onboarding-answer" className="hx-pill" disabled={busy || (picked.length === 0 && q.key !== "locations")}
              onClick={() => { const c = custom.trim(); const list = c && !picked.includes(c) ? [...picked, c] : picked; submit(list.slice(0, q.max ?? 10)); }}>
              {busy ? <span className="hx-spin" aria-hidden /> : null} Save {picked.length ? `(${picked.length})` : ""}
            </button>
            <span className="hx-hint">{picked.length} of up to {q.max ?? 10} chosen</span>
          </div>
        </div>
      )}
      {!askPrefill && q.kind === "multi" && !q.options && <p className="hx-error">This question has no choices. Refresh the page.</p>}
      <div className="hx-row">
        {onBack && canBack && <button type="button" className="hx-pill quiet small" onClick={onBack} disabled={busy}>Back</button>}
        {onCancelEdit && <button type="button" className="hx-pill quiet small" onClick={onCancelEdit} disabled={busy}>Cancel edit</button>}
      </div>
      <p className="sr" role="status">{editingNow ? "Editing an earlier answer" : ""}</p>
      <ErrorLine msg={localErr} />
    </div>
  );

  return <div className="hx-stack">{header}{controls}</div>;
}
