import PhoneInput from "../components/PhoneInput";
import { inRupees, lakhsPreview, toLakhs } from "../salary";
import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, errorText, fmtDate, MOBILE_CONSENT_TEXT, mobileKey, type Option } from "../api";
import { useAccount } from "../account";
import { AppFrame, ErrorLine, Loading, More, useApp } from "../components/app";

const ZONES = ["Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Asia/Tokyo", "Australia/Sydney", "Europe/London", "Europe/Berlin", "America/New_York", "America/Chicago", "America/Los_Angeles", "America/Toronto"];
const CURRENCY: Record<string, string> = { IN: "INR", US: "USD", GB: "GBP", CA: "CAD", AU: "AUD", NZ: "NZD", SG: "SGD", AE: "AED", SA: "SAR", JP: "JPY", CH: "CHF", DE: "EUR", FR: "EUR", NL: "EUR", IE: "EUR", ES: "EUR", PT: "EUR", IT: "EUR" };

/** Chosen values as removable chips, with a search box that suggests from a list and accepts your own text. */
function Picker({ label, hint, values, onChange, options, max, custom = true }: {
  label: string; hint?: string; values: string[]; onChange: (v: string[]) => void; options: Option[]; max: number; custom?: boolean;
}) {
  const [text, setText] = useState("");
  const name = (v: string) => options.find((o) => o.value === v)?.label ?? v;
  const q = text.trim().toLowerCase();
  const matches = options.filter((o) => !values.includes(o.value) && (!q || o.label.toLowerCase().includes(q))).slice(0, q ? 20 : 6);
  const full = values.length >= max;
  const add = (v: string) => { if (v && !full && !values.includes(v)) onChange([...values, v]); setText(""); };
  return (
    <div className="hx-field">
      <span>{label} <small className="hx-hint">({values.length} of up to {max})</small></span>
      {values.length > 0 && (
        <div className="hx-chips">
          {values.map((v) => (
            <button key={v} type="button" className="hx-chip" aria-pressed="true" onClick={() => onChange(values.filter((x) => x !== v))} aria-label={`Remove ${name(v)}`}>
              {name(v)} <span aria-hidden>&times;</span>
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
          <div className="hx-chips">
            {matches.map((o) => <button key={o.value} type="button" className="hx-chip" aria-pressed="false" onClick={() => add(o.value)}>{o.label}</button>)}
            {custom && q && !options.some((o) => o.label.toLowerCase() === q) && (
              <button type="button" className="hx-chip" aria-pressed="false" onClick={() => add(text.trim().slice(0, 60))}>Add "{text.trim()}"</button>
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
        {options.map(([v, l]) => <button key={v} type="button" className="hx-chip" aria-pressed={value === v} onClick={() => onChange(v)}>{l}</button>)}
      </div>
    </div>
  );
}

export default function Profile() {
  const { account, config, refresh } = useAccount();
  const { toast } = useApp();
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
      needsSponsorship: !!p.needsSponsorship, remotePref: p.remotePref ?? "any", salary: p.salaryCurrency === "INR" ? toLakhs(p.expectedSalary) : p.expectedSalary ? String(p.expectedSalary) : "",
      timezone: p.timezone || "Asia/Kolkata", alerts: p.maxAlertsPerDay, mobile: p.mobileNumber ?? "", mobileConsent: false,
    });
  }, [account, f]);

  if (!account || !config || !f) return <AppFrame><Loading label="Opening your profile" /></AppFrame>;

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
    const inr = (CURRENCY[f.homeCountry] ?? "USD") === "INR";
    const salaryRaw = f.salary.trim() === "" ? 0 : Number(f.salary);
    const salary = inr ? inRupees(salaryRaw) : salaryRaw;
    if (!f.roles.length) { setError("Add at least one job role."); return; }
    if (!Number.isFinite(years) || years < 0 || years > 50) { setError("Experience must be between 0 and 50 years."); return; }
    if (!Number.isFinite(salaryRaw) || salaryRaw < 0) { setError("Salary must be a number, or empty."); return; }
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
      toast("Profile saved. We are looking for jobs that fit it.");
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  };

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true); setResumeError("");
    try { await api.uploadResume(file); await refresh(); toast("Resume updated"); }
    catch (err) { setResumeError(errorText(err)); } finally { setUploading(false); }
  };

  const list = (xs: string[], none = "Not set") => (xs.length ? `${xs.slice(0, 3).join(", ")}${xs.length > 3 ? ` and ${xs.length - 3} more` : ""}` : none);

  return (
    <AppFrame labelledBy="profile-title">
      <div className="page-head">
        <h1 id="profile-title">Your profile</h1>
        <p className="hx-sub">{account.user.email}</p>
        <p><Link className="hx-link" to="/welcome?review=1" data-t="profile-step-by-step">Answer step by step instead</Link></p>
      </div>

      <form onSubmit={save} className="hx-stack">
        <div className="more-list">
          <More id="want" title="What you want" hint={list(f.roles)} open>
            <Segment label="Looking for" value={f.lookingFor} onChange={(v) => set("lookingFor", v)} options={[["jobs", "Jobs"], ["internships", "Internships"], ["both", "Both"]]} />
            <Picker label="Job roles" values={f.roles} onChange={(v) => set("roles", v)} options={opts(roleList)} max={maxRoles}
              hint={maxRoles === 1 ? "Your plan watches one role. Plus watches up to three." : undefined} />
            <Segment label="Work style" value={f.remotePref} onChange={(v) => set("remotePref", v)} options={[["any", "Any"], ["remote", "Remote only"], ["hybrid", "Hybrid"], ["onsite", "On-site"]]} />
            <label className="hx-field">
              <span>Expected yearly salary ({currency === "INR" ? "lakhs per year, LPA" : currency})</span>
              <input className="hx-input" type="number" min={0} step={currency === "INR" ? 0.5 : 1} inputMode="decimal" value={f.salary} placeholder={currency === "INR" ? "For example 12 for 12 lakhs" : "Leave empty for no preference"} onChange={(e) => set("salary", e.target.value)} />
              <span className="hx-hint">{currency === "INR" && lakhsPreview(f.salary) ? `${lakhsPreview(f.salary)} ` : ""}Most employers do not publish salary, so this does not filter your matches yet.</span>
            </label>
          </More>

          <More id="resume" title="Resume" hint={account.profile.hasResume ? `${account.profile.resumeFilename ?? "Uploaded"}${account.profile.resumeUploadedAt ? `, ${fmtDate(account.profile.resumeUploadedAt)}` : ""}` : "No resume yet"}>
            <label className="hx-field">
              <span>{account.profile.hasResume ? "Replace your resume" : "Upload your resume"}</span>
              <input className="hx-input hx-file" type="file" disabled={uploading}
                accept=".pdf,.docx,.txt,application/pdf,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ""; }} />
              <span className="hx-hint">{uploading ? "Reading your resume" : "PDF, DOCX or TXT, up to 5 MB. A new file replaces the old one. Your other answers stay."}</span>
            </label>
            <ErrorLine msg={resumeError} />
          </More>

          <More id="skills" title="Skills" hint={list(f.skills)}>
            <Picker label="Your skills" values={f.skills} onChange={(v) => set("skills", v)} options={opts(skillList)} max={40} />
          </More>

          <More id="places" title="Places" hint={f.locations.length ? list(f.locations) : "Any city"}>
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
          </More>

          <More id="about" title="About you" hint={[f.name, f.mobile || "no mobile number"].filter(Boolean).join(", ")}>
            <label className="hx-field"><span>Name</span><input className="hx-input" value={f.name} maxLength={80} onChange={(e) => set("name", e.target.value)} /></label>
            <label className="hx-field"><span>Headline</span><input className="hx-input" value={f.headline} maxLength={120} placeholder="for example, Backend developer, 3 years in Java" onChange={(e) => set("headline", e.target.value)} /></label>
            <label className="hx-field"><span>Total experience (years)</span><input className="hx-input" type="number" min={0} max={50} step={0.5} value={f.years} onChange={(e) => set("years", e.target.value)} /></label>
            <label className="hx-field">
              <span>Mobile number</span>
              <PhoneInput value={f.mobile} onChange={(v) => set("mobile", v)} />
              <span className="hx-hint">Start with + and the country code.</span>
            </label>
            {mobileChanged && (
              <label className="hx-check">
                <input type="checkbox" checked={f.mobileConsent} onChange={(e) => set("mobileConsent", e.target.checked)} />
                <span>{MOBILE_CONSENT_TEXT}</span>
              </label>
            )}
          </More>

          <More id="alerts" title="Alerts" hint={f.alerts === null ? "No daily limit on Telegram" : `Up to ${f.alerts} Telegram alerts a day`}>
            <label className="hx-check">
              <input type="checkbox" checked={f.alerts === null} onChange={(e) => set("alerts", e.target.checked ? null : 10)} />
              <span>No limit on Telegram alerts a day</span>
            </label>
            {f.alerts !== null && (
              <label className="hx-field"><span>Up to {f.alerts} a day</span>
                <input type="range" min={1} max={10} step={1} value={f.alerts} onChange={(e) => set("alerts", Number(e.target.value))} />
              </label>
            )}
            <label className="hx-field"><span>Time zone for the 9 AM email</span>
              <select className="hx-input" value={f.timezone} onChange={(e) => set("timezone", e.target.value)}>
                {zones.map((z) => <option key={z} value={z}>{z.replace(/_/g, " ")}</option>)}
              </select>
            </label>
            <p><Link className="hx-link" to="/settings">More alert settings</Link></p>
          </More>
        </div>

        <div className="hx-savebar">
          <div className="hx-stack tight">
            <ErrorLine msg={error} />
            <span className="hx-hint">{dirty ? "Not saved yet." : ""}</span>
          </div>
          <button type="submit" className="hx-pill" disabled={busy} data-t="profile-save">{busy ? <span className="hx-spin" aria-hidden /> : null} Save profile</button>
        </div>
      </form>
    </AppFrame>
  );
}
