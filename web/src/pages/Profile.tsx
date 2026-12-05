import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { X } from "@phosphor-icons/react";
import { api, errorText, fmtDate, MOBILE_CONSENT_TEXT, mobileKey, type Option } from "../api";
import { useAuth } from "../auth";
import { useAccount } from "../account";
import { AppFrame, ErrorLine, Loading, useApp } from "../components/app";

const ZONES = ["Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Asia/Tokyo", "Australia/Sydney", "Europe/London", "Europe/Berlin", "America/New_York", "America/Chicago", "America/Los_Angeles", "America/Toronto"];
const CURRENCY: Record<string, string> = { IN: "INR", US: "USD", GB: "GBP", CA: "CAD", AU: "AUD", NZ: "NZD", SG: "SGD", AE: "AED", SA: "SAR", JP: "JPY", CH: "CHF", DE: "EUR", FR: "EUR", NL: "EUR", IE: "EUR", ES: "EUR", PT: "EUR", IT: "EUR" };

/** Chosen values as removable chips, with a search box that suggests from a list and accepts your own text. */
function Picker({ label, hint, values, onChange, options, max, custom = true }: {
  label: string; hint?: string; values: string[]; onChange: (v: string[]) => void; options: Option[]; max: number; custom?: boolean;
}) {
  const [text, setText] = useState("");
  const name = (v: string) => options.find((o) => o.value === v)?.label ?? v;
  const q = text.trim().toLowerCase();
  const matches = options.filter((o) => !values.includes(o.value) && (!q || o.label.toLowerCase().includes(q))).slice(0, q ? 30 : 10);
  const full = values.length >= max;
  const add = (v: string) => { if (v && !full && !values.includes(v)) onChange([...values, v]); setText(""); };
  return (
    <div className="hx-field">
      <span>{label} <small className="hx-hint">({values.length} of up to {max})</small></span>
      {values.length > 0 && (
        <div className="hx-chips">
          {values.map((v) => (
            <button key={v} type="button" className="hx-press hx-chip" aria-pressed="true" onClick={() => onChange(values.filter((x) => x !== v))} aria-label={`Remove ${name(v)}`}>
              {name(v)} <X size={12} weight="bold" aria-hidden />
            </button>
          ))}
        </div>
      )}
      {!full && (
        <>
          <input className="hx-input" value={text} placeholder={custom ? "Search, or type your own and press Enter" : "Search the list"} aria-label={`Add to ${label}`}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              const exact = options.find((o) => o.label.toLowerCase() === q);
              if (exact) add(exact.value);
              else if (custom) add(text.trim().slice(0, 60));
              else if (matches[0]) add(matches[0].value);
            }} />
          <div className="hx-chips hx-suggest">
            {matches.map((o) => <button key={o.value} type="button" className="hx-press hx-chip" aria-pressed="false" onClick={() => add(o.value)}>{o.label}</button>)}
            {custom && q && !options.some((o) => o.label.toLowerCase() === q) && (
              <button type="button" className="hx-press hx-chip" aria-pressed="false" onClick={() => add(text.trim().slice(0, 60))}>Add "{text.trim()}"</button>
            )}
          </div>
        </>
      )}
      {hint && <span className="hx-hint">{hint}</span>}
    </div>
  );
}

function Segment({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: [string, string][] }) {
  return (
    <div className="hx-field">
      <span>{label}</span>
      <div className="hx-chips" role="group" aria-label={label}>
        {options.map(([v, l]) => <button key={v} type="button" className="hx-press hx-chip" aria-pressed={value === v} onClick={() => onChange(v)}>{l}</button>)}
      </div>
    </div>
  );
}

const Card = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="hx-card plain hx-stack" style={{ gap: 16, alignContent: "start" }}><h2 className="hx-h2">{title}</h2>{children}</section>
);

export default function Profile() {
  const { user } = useAuth();
  const { account, config, refresh } = useAccount();
  const { toast, say } = useApp();
  const [f, setF] = useState<null | {
    name: string; headline: string; lookingFor: string; roles: string[]; skills: string[]; locations: string[]; years: string;
    homeCountry: string; workCountries: string[]; needsSponsorship: boolean; remotePref: string; salary: string; timezone: string;
    alerts: number | null; mobile: string; mobileConsent: boolean;
  }>(null);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [resumeError, setResumeError] = useState("");
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (f || !account) return;
    const p = account.profile;
    setF({
      name: account.user.name ?? "", headline: p.headline ?? "", lookingFor: p.lookingFor ?? "jobs", roles: p.roles ?? [], skills: p.skills ?? [],
      locations: p.locations ?? [], years: String(p.experienceYears ?? 0), homeCountry: p.homeCountry ?? "", workCountries: p.workCountries ?? [],
      needsSponsorship: !!p.needsSponsorship, remotePref: p.remotePref ?? "any", salary: p.expectedSalary ? String(p.expectedSalary) : "",
      timezone: p.timezone || "Asia/Kolkata", alerts: p.maxAlertsPerDay, mobile: p.mobileNumber ?? "", mobileConsent: false,
    });
  }, [account, f]);

  if (!account || !config || !f) return <AppFrame variant="wide"><Loading label="Opening your profile" /></AppFrame>;

  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => { setF({ ...f, [k]: v }); setDirty(true); };
  const interns = f.lookingFor !== "jobs";
  const roleList = [...new Set([...config.domains.flatMap((d) => d.roles), ...(interns ? config.internshipRoles : [])])];
  const skillList = [...new Set(config.domains.flatMap((d) => d.skills))];
  const opts = (xs: string[]) => xs.map((x) => ({ value: x, label: x }));
  const countryOpts = config.countries.map((c) => ({ value: c.code, label: c.name }));
  const maxRoles = account.subscription ? (config.plans.find((p) => p.id === account.subscription?.plan)?.maxRoles ?? 3) : 3;
  const currency = CURRENCY[f.homeCountry] ?? "USD";
  const zones = ZONES.includes(f.timezone) ? ZONES : [f.timezone, ...ZONES];
  const mobileChanged = mobileKey(f.mobile) !== (account.profile.mobileNumber ?? "") && f.mobile.trim() !== "";

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    const years = Number(f.years);
    const salary = f.salary.trim() === "" ? 0 : Number(f.salary);
    if (!f.roles.length) { setError("Add at least one job role."); return; }
    if (!Number.isFinite(years) || years < 0 || years > 50) { setError("Experience must be between 0 and 50 years."); return; }
    if (!Number.isFinite(salary) || salary < 0) { setError("Salary must be a number, or empty."); return; }
    if (mobileChanged && !f.mobileConsent) { setError("Tick the box to confirm we can use this mobile number."); return; }
    setBusy(true);
    try {
      const domain = config.domains.find((d) => f.roles.some((r) => d.roles.includes(r)))?.name ?? "";
      await api.saveProfile({
        name: f.name, headline: f.headline, domain, lookingFor: f.lookingFor, roles: f.roles, skills: f.skills, locations: f.locations,
        experienceYears: years, homeCountry: f.homeCountry, workCountries: f.workCountries, needsSponsorship: f.needsSponsorship,
        remotePref: f.remotePref, expectedSalary: salary, timezone: f.timezone, maxAlertsPerDay: f.alerts,
        // The number is sent only when one is typed. A new or changed number needs the consent tick.
        ...(f.mobile.trim() ? { mobileNumber: f.mobile, mobileConsent: f.mobileConsent } : {}),
      });
      await refresh();
      setDirty(false);
      toast("Profile saved");
      say("cheer", "Saved. I am looking for jobs that fit your new profile.");
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  };

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true); setResumeError("");
    try { await api.uploadResume(file); await refresh(); toast("Resume updated"); }
    catch (err) { setResumeError(errorText(err)); } finally { setUploading(false); }
  };

  return (
    <AppFrame variant="wide">
      <main className="hx-main onb" aria-labelledby="profile-title">
        <header>
          <div className="hx-who">
            {user?.picture ? <img src={user.picture} alt="" referrerPolicy="no-referrer" /> : <span aria-hidden>{(f.name || "?").slice(0, 1).toUpperCase()}</span>}
            <div>
              <h1 id="profile-title" className="hx-h1">Your profile</h1>
              <p className="hx-sub">{account.user.email}</p>
            </div>
          </div>
          <Link className="hx-press hx-pill quiet small" to="/welcome?review=1">Answer step by step instead</Link>
        </header>

        <form onSubmit={save} className="hx-stack" style={{ gap: 16 }}>
          <div className="hx-cols">
            <Card title="About you">
              <label className="hx-field"><span>Name</span><input className="hx-input" value={f.name} maxLength={80} onChange={(e) => set("name", e.target.value)} /></label>
              <label className="hx-field"><span>Headline</span><input className="hx-input" value={f.headline} maxLength={120} placeholder="for example, Backend developer, 3 years in Java" onChange={(e) => set("headline", e.target.value)} /></label>
              <label className="hx-field"><span>Total experience (years)</span><input className="hx-input" type="number" min={0} max={50} step={0.5} value={f.years} onChange={(e) => set("years", e.target.value)} /></label>
              <label className="hx-field">
                <span>Mobile number</span>
                <input className="hx-input" type="tel" inputMode="tel" autoComplete="tel" value={f.mobile} placeholder="+91 98765 43210" onChange={(e) => set("mobile", e.target.value)} />
                <span className="hx-hint">Start with + and the country code. Needed to finish set-up. Your name comes from Google.</span>
              </label>
              {mobileChanged && (
                <label className="hx-check">
                  <input type="checkbox" checked={f.mobileConsent} onChange={(e) => set("mobileConsent", e.target.checked)} />
                  <span>{MOBILE_CONSENT_TEXT}</span>
                </label>
              )}
              <div className="hx-field">
                <span>Resume</span>
                <p className="hx-hint">{account.profile.hasResume ? `${account.profile.resumeFilename ?? "Resume"}, uploaded ${account.profile.resumeUploadedAt ? fmtDate(account.profile.resumeUploadedAt) : ""}` : "No resume yet."}</p>
                <input className="hx-input hx-file" type="file" aria-label={account.profile.hasResume ? "Replace resume" : "Upload resume"} disabled={uploading}
                  accept=".pdf,.docx,.txt,application/pdf,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                  onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ""; }} />
                <span className="hx-hint">{uploading ? "Reading your resume" : "PDF, DOCX or TXT, up to 5 MB. A new file replaces the old one. It does not change your other fields."}</span>
                <ErrorLine msg={resumeError} />
              </div>
            </Card>

            <Card title="What you want">
              <Segment label="Looking for" value={f.lookingFor} onChange={(v) => set("lookingFor", v)} options={[["jobs", "Jobs"], ["internships", "Internships"], ["both", "Both"]]} />
              <Picker label="Job roles" values={f.roles} onChange={(v) => set("roles", v)} options={opts(roleList)} max={maxRoles}
                hint={maxRoles === 1 ? "Your plan watches one role. Plus watches up to three." : undefined} />
              <label className="hx-field">
                <span>Expected yearly salary ({currency})</span>
                <input className="hx-input" type="number" min={0} step={1} inputMode="numeric" value={f.salary} placeholder="Leave empty for no preference" onChange={(e) => set("salary", e.target.value)} />
                <span className="hx-hint">Saved with your profile. Most employers on our sources do not publish salary, so it does not filter your matches yet.</span>
              </label>
              <Segment label="Work style" value={f.remotePref} onChange={(v) => set("remotePref", v)} options={[["any", "Any"], ["remote", "Remote only"], ["hybrid", "Hybrid"], ["onsite", "On-site"]]} />
            </Card>

            <Card title="Skills">
              <Picker label="Your skills" values={f.skills} onChange={(v) => set("skills", v)} options={opts(skillList)} max={40} />
            </Card>

            <Card title="Places">
              <label className="hx-field"><span>Country you live in</span>
                <select className="hx-input" value={f.homeCountry} onChange={(e) => set("homeCountry", e.target.value)}>
                  <option value="">Choose a country</option>
                  {config.countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
                </select>
              </label>
              <Picker label="Countries you can work in" values={f.workCountries} onChange={(v) => set("workCountries", v)} options={countryOpts} max={10} custom={false} />
              <Picker label="Preferred cities" values={f.locations} onChange={(v) => set("locations", v)} options={opts(config.cities)} max={15} hint="Leave empty for any city." />
              {f.workCountries.some((c) => c !== f.homeCountry) && (
                <Segment label="Do you need visa sponsorship abroad?" value={f.needsSponsorship ? "yes" : "no"} onChange={(v) => set("needsSponsorship", v === "yes")} options={[["yes", "Yes"], ["no", "No"]]} />
              )}
            </Card>

            <Card title="Alerts">
              <div className="hx-field">
                <span>Telegram alerts a day</span>
                <label className="hx-check">
                  <input type="checkbox" checked={f.alerts === null} onChange={(e) => set("alerts", e.target.checked ? null : 10)} />
                  <span>No limit. Each new match that qualifies is sent straight away on Telegram.</span>
                </label>
                {f.alerts !== null && (
                  <label className="hx-field"><span>Up to {f.alerts} a day</span>
                    <input type="range" min={1} max={10} step={1} aria-label="Telegram alerts a day" value={f.alerts} onChange={(e) => set("alerts", Number(e.target.value))} />
                  </label>
                )}
              </div>
              <label className="hx-field"><span>Time zone for the 9 AM summary</span>
                <select className="hx-input" value={f.timezone} onChange={(e) => set("timezone", e.target.value)}>
                  {zones.map((z) => <option key={z} value={z}>{z.replace(/_/g, " ")}</option>)}
                </select>
              </label>
              <p className="hx-hint">Email, Telegram, plan and account options are in <Link className="hx-link" to="/settings">Settings</Link>.</p>
            </Card>
          </div>

          <div className="hx-savebar">
            <ErrorLine msg={error} />
            <span className="hx-hint">{dirty ? "You have changes that are not saved." : ""}</span>
            <button type="submit" className={`hx-press hx-pill ${busy ? "is-busy" : ""}`} disabled={busy}>{busy ? <span className="hx-spin" aria-hidden /> : null} Save profile</button>
          </div>
        </form>
      </main>
    </AppFrame>
  );
}
