import { useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, errorText, fmtDate, type Profile } from "../api";
import { useAccount } from "../account";
import { useAuth } from "../auth";
import { AppFrame, ConfirmDialog, ErrorLine, useApp } from "../components/app";
import { browserAsksNoTracking } from "../telemetry";

type Dialog = null | "gotjob" | "cancel" | "delete" | "resume";
type Theme = "system" | "light" | "dark";
const THEME_KEY = "hirely-theme";

function readTheme(): Theme {
  try { const t = localStorage.getItem(THEME_KEY); return t === "light" || t === "dark" ? t : "system"; } catch { return "system"; }
}
function applyTheme(t: Theme) {
  try { if (t === "system") localStorage.removeItem(THEME_KEY); else localStorage.setItem(THEME_KEY, t); } catch { /* storage blocked: applies until reload */ }
  if (t === "system") document.documentElement.removeAttribute("data-theme");
  else document.documentElement.setAttribute("data-theme", t);
}

function Toggle({ on, label, onChange, disabled }: { on: boolean; label: string; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} className="hx-press hx-toggle" onClick={() => onChange(!on)} />
  );
}

function Row({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <div className="hx-switch">
      <div className="txt"><b>{title}</b>{hint && <span className="hx-hint">{hint}</span>}</div>
      {children}
    </div>
  );
}

export default function Settings() {
  const nav = useNavigate();
  const { user, signOut } = useAuth();
  const { account, config, refresh } = useAccount();
  const { toast, say } = useApp();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [dialog, setDialog] = useState<Dialog>(null);
  const [deleteText, setDeleteText] = useState("");
  const [theme, setTheme] = useState<Theme>(readTheme);
  const [limit, setLimit] = useState<number | null>(null);
  const [tgLink, setTgLink] = useState<{ url: string; expiresAt: string } | null>(null);
  const [analytics, setAnalytics] = useState<{ enabled: boolean; respectsDoNotTrack: boolean; respectsGpc: boolean } | null>(null);
  useEffect(() => { api.launch.analyticsSettings().then(setAnalytics).catch(() => setAnalytics(null)); }, []);

  if (!account || !config || !user) return null;
  const p: Profile = account.profile;
  const sub = account.subscription;

  const save = async (key: string, body: Parameters<typeof api.alerts>[0], msg: string) => {
    setBusy(key); setError("");
    try {
      await api.alerts(body);
      await refresh();
      toast(msg);
    } catch (e) { setError(errorText(e)); } finally { setBusy(null); }
  };

  const commitLimit = async () => {
    if (limit === null || limit === p.maxAlertsPerDay) return;
    await save("limit", { maxAlertsPerDay: limit }, `Up to ${limit} Telegram alerts a day`);
    setLimit(null);
  };

  const connectTelegram = async () => {
    setBusy("tg"); setError("");
    try { setTgLink(await api.telegramLink()); } catch (e) { setError(errorText(e)); } finally { setBusy(null); }
  };
  const disconnectTelegram = async () => {
    setBusy("tg"); setError("");
    try { await api.telegramDisconnect(); await refresh(); setTgLink(null); toast("Telegram disconnected"); } catch (e) { setError(errorText(e)); } finally { setBusy(null); }
  };

  const gotJob = async () => {
    setBusy("gotjob"); setError("");
    try {
      await api.gotJob();
      await refresh();
      setDialog(null);
      say("happy", "Congratulations. Alerts are off and renewal has stopped.");
    } catch (e) { setError(errorText(e)); } finally { setBusy(null); }
  };
  const lookingAgain = async () => {
    setBusy("again"); setError("");
    try { await api.lookingAgain(); await refresh(); toast("Alerts are back on"); } catch (e) { setError(errorText(e)); } finally { setBusy(null); }
  };
  const stopRenewal = async () => {
    setBusy("cancel"); setError("");
    try { await api.cancelRenewal(); await refresh(); setDialog(null); toast("Renewal is off. Access stays until the period ends."); }
    catch (e) { setError(errorText(e)); } finally { setBusy(null); }
  };
  const removeResume = async () => {
    setBusy("resume"); setError("");
    try { await api.deleteResume(); await refresh(); setDialog(null); toast("Resume deleted"); }
    catch (e) { setError(errorText(e)); } finally { setBusy(null); }
  };
  const deleteAccount = async () => {
    setBusy("delete"); setError("");
    try { await api.deleteAccount(); } catch (e) { setError(errorText(e)); setBusy(null); return; }
    await signOut();
    nav("/", { replace: true });
  };
  const doSignOut = async () => { await signOut(); nav("/", { replace: true }); };

  return (
    <AppFrame variant="wide">
      <main className="hx-main" aria-labelledby="set-title">
        <header><h1 id="set-title" className="hx-h1">Settings</h1></header>
        <ErrorLine msg={error} />

        <section className="hx-card plain hx-stack" aria-labelledby="prof-title" style={{ gap: 12 }}>
          <h2 id="prof-title" className="hx-h2">Profile</h2>
          <div className="hx-dl">
            <div><span>Name</span><span>{user.name}</span></div>
            <div><span>Email</span><span>{user.email}</span></div>
            <div><span>Roles</span><span>{p.roles.join(", ") || "Not set"}</span></div>
            <div><span>Mobile</span><span>{p.mobileNumber ?? "Not added"}</span></div>
            <div><span>Resume</span><span>{p.hasResume ? `${p.resumeFilename ?? "Uploaded"}, ${fmtDate(p.resumeUploadedAt)}` : "No resume"}</span></div>
          </div>
          <p className="hx-hint">Your name comes from how you signed in. To change your answers or your mobile number, open the profile editor.</p>
          <div className="hx-row" style={{ justifyContent: "flex-start" }}>
            <Link className="hx-press hx-pill small" to="/welcome?review=1">Edit my answers</Link>
            {p.hasResume && <button type="button" className="hx-press hx-pill quiet small" onClick={() => setDialog("resume")}>Delete my resume</button>}
          </div>
        </section>

        <section className="hx-card plain" aria-labelledby="alerts-title">
          <h2 id="alerts-title" className="hx-h2" style={{ marginBottom: 4 }}>Alerts</h2>
          <Row title="Pause all alerts" hint="Matches still appear on your dashboard.">
            <Toggle on={p.alertsPaused} label="Pause all alerts" disabled={busy !== null} onChange={(v) => save("paused", { paused: v }, v ? "Alerts paused" : "Alerts on")} />
          </Row>
          <Row title="Daily summary email" hint="One email a day at 9 AM in your time zone, only when there is a new match. Change or turn it off any time.">
            <Toggle on={p.emailDigest} label="Daily summary email" disabled={busy !== null} onChange={(v) => save("digest", { emailDigest: v }, v ? "Summary on" : "Summary off")} />
          </Row>
          {config.telegram.enabled && p.telegramConnected && (
            <Row title="Telegram alerts" hint={`Sent by ${config.telegram.botUsername ? "@" + config.telegram.botUsername : "our bot"}.`}>
              <Toggle on={p.telegramAlerts} label="Telegram alerts" disabled={busy !== null} onChange={(v) => save("tgalerts", { telegramAlerts: v }, v ? "Telegram on" : "Telegram off")} />
            </Row>
          )}
          <div className="hx-switch" style={{ display: "grid", gap: 10 }}>
            <div className="txt"><b>Telegram alerts per day</b><span className="hx-hint">{p.maxAlertsPerDay === null ? "No limit. Each new match that qualifies is sent straight away." : `Up to ${p.maxAlertsPerDay} a day.`}</span></div>
            <label className="hx-check">
              <input type="checkbox" checked={p.maxAlertsPerDay === null} disabled={busy !== null}
                onChange={(e) => save("limit", { maxAlertsPerDay: e.target.checked ? null : 10 }, e.target.checked ? "No limit on Telegram alerts" : "Up to 10 Telegram alerts a day")} />
              <span>No limit</span>
            </label>
            {p.maxAlertsPerDay !== null && (
              <input className="hx-range" type="range" min={1} max={10} step={1} aria-label="Telegram alerts per day" value={limit ?? p.maxAlertsPerDay}
                disabled={busy !== null}
                onChange={(e) => setLimit(Number(e.target.value))}
                onPointerUp={commitLimit} onKeyUp={(e) => { if (e.key.startsWith("Arrow")) void commitLimit(); }} onBlur={commitLimit} />
            )}
          </div>
          <Row title="WhatsApp alerts" hint="Coming soon. Not available yet.">
            <Toggle on={false} label="WhatsApp alerts, coming soon" disabled onChange={() => {}} />
          </Row>
        </section>

        {config.telegram.enabled && (
          <section className="hx-card plain hx-stack" aria-labelledby="tg-title" style={{ gap: 10 }}>
            <h2 id="tg-title" className="hx-h2">Telegram</h2>
            {p.telegramConnected ? (
              <div className="hx-row"><span className="hx-badge">Connected</span><button type="button" className="hx-press hx-pill quiet small" disabled={busy !== null} onClick={disconnectTelegram}>Disconnect</button></div>
            ) : (
              <>
                <p className="hx-sub">Get alerts in Telegram too. Tap the link, press Start in the bot, then come back here.</p>
                {!tgLink ? (
                  <div><button type="button" className={`hx-press hx-pill small ${busy === "tg" ? "is-busy" : ""}`} disabled={busy !== null} onClick={connectTelegram}>Connect Telegram</button></div>
                ) : (
                  <div className="hx-stack" style={{ gap: 8 }}>
                    <a className="hx-press hx-pill small" href={tgLink.url} target="_blank" rel="noreferrer" style={{ width: "fit-content" }}>Open the bot</a>
                    <p className="hx-hint">The link works for 30 minutes. After you press Start, refresh.</p>
                    <div><button type="button" className="hx-press hx-pill quiet small" onClick={() => void refresh()}>I pressed Start, refresh</button></div>
                  </div>
                )}
              </>
            )}
          </section>
        )}

        <section className="hx-card plain" aria-labelledby="promo-title">
          <h2 id="promo-title" className="hx-h2" style={{ marginBottom: 4 }}>Offers</h2>
          <Row title="Send me occasional offers" hint="Off unless you turn it on. At most one email a week, and you can stop at any time.">
            <Toggle on={p.promosOptIn} label="Send me occasional offers" disabled={busy !== null} onChange={(v) => save("promo", { promosOptIn: v }, v ? "Offers on" : "Offers off")} />
          </Row>
        </section>

        <section className="hx-card plain" aria-labelledby="an-title">
          <h2 id="an-title" className="hx-h2" style={{ marginBottom: 4 }}>Usage analytics</h2>
          <Row title="Record which features I use" hint="We record which features you use, such as saving or applying to a job, linked to your account. We use it to fix problems and improve Get Me Deployed. We keep it 180 days. We use no third-party trackers or advertising cookies and never sell your data. Turning this off stops new records.">
            <Toggle on={!!analytics?.enabled} label="Record which features I use" disabled={!analytics || busy !== null}
              onChange={async (v) => {
                setBusy("analytics"); setError("");
                try { const r = await api.launch.setAnalytics(v); setAnalytics((a) => (a ? { ...a, enabled: r.enabled } : a)); toast(r.enabled ? "Feature records are on" : "Feature records are off"); }
                catch (e) { setError(errorText(e)); } finally { setBusy(null); }
              }} />
          </Row>
          {browserAsksNoTracking() && <p className="hx-hint">Your browser asks sites not to track it (Do Not Track or Global Privacy Control). Nothing is recorded while that setting is on.</p>}
        </section>

        <section className="hx-card plain hx-stack" aria-labelledby="bill-title" style={{ gap: 12 }}>
          <h2 id="bill-title" className="hx-h2">Plan and billing</h2>
          {sub ? (
            <div className="hx-dl">
              <div><span>Plan</span><span>{sub.planName}</span></div>
              <div><span>{sub.autoRenews ? "Renews" : "Access until"}</span><span>{fmtDate(sub.periodEnd)}</span></div>
              <div><span>Renewal</span><span>{sub.cancelAtPeriodEnd ? "Off" : sub.autoRenews ? "On" : "Not automatic"}</span></div>
            </div>
          ) : <p className="hx-sub">No plan yet.</p>}
          <div className="hx-row" style={{ justifyContent: "flex-start" }}>
            <Link className="hx-press hx-pill quiet small" to="/plans">Plans and payment</Link>
            {sub?.autoRenews && !sub.cancelAtPeriodEnd && <button type="button" className="hx-press hx-pill quiet small" onClick={() => setDialog("cancel")} disabled={busy !== null}>Stop renewal</button>}
          </div>
          <p className="hx-hint">Refunds: <Link className="hx-link" to="/refunds">see the policy</Link>. Billing questions: {config.supportEmail || "our support email"}.</p>
        </section>

        <section className="hx-card plain hx-stack" aria-labelledby="job-title" style={{ gap: 12 }}>
          <h2 id="job-title" className="hx-h2">{p.gotJobAt ? "You are not looking right now" : "Got a job?"}</h2>
          {p.gotJobAt ? (
            <>
              <p className="hx-sub">Alerts stopped on {fmtDate(p.gotJobAt)}. Congratulations. You can start them again any time.</p>
              <div><button type="button" className={`hx-press hx-pill quiet small ${busy === "again" ? "is-busy" : ""}`} disabled={busy !== null} onClick={lookingAgain}>I am looking again</button></div>
            </>
          ) : (
            <>
              <p className="hx-sub">Tap this and we stop alerts and your next payment straight away. Nothing is refunded and nothing more is charged.</p>
              <div><button type="button" className="hx-press hx-pill quiet small" disabled={busy !== null} onClick={() => setDialog("gotjob")}>I got a job</button></div>
            </>
          )}
        </section>

        <section className="hx-card plain hx-stack" aria-labelledby="data-title" style={{ gap: 12 }}>
          <h2 id="data-title" className="hx-h2">Your data</h2>
          <p className="hx-sub">Download everything we hold about you as one JSON file.</p>
          <div className="hx-row" style={{ justifyContent: "flex-start" }}>
            <a className="hx-press hx-pill quiet small" href={api.exportUrl} download="hirely-my-data.json">Download my data</a>
            <button type="button" className="hx-press hx-pill danger small" onClick={() => setDialog("delete")} disabled={busy !== null}>Delete my account</button>
          </div>
        </section>

        <section className="hx-card plain hx-stack" aria-labelledby="theme-title" style={{ gap: 12 }}>
          <h2 id="theme-title" className="hx-h2">Appearance</h2>
          <div className="hx-seg" role="radiogroup" aria-label="Theme" style={{ margin: 0, maxWidth: 360 }}>
            {(["system", "light", "dark"] as Theme[]).map((t) => (
              <button key={t} type="button" className="hx-press" role="radio" aria-checked={theme === t} aria-pressed={theme === t}
                onClick={() => { setTheme(t); applyTheme(t); }}>{t === "system" ? "Device" : t === "light" ? "Light" : "Dark"}</button>
            ))}
          </div>
        </section>

        <div><button type="button" className="hx-press hx-pill quiet" onClick={doSignOut}>Sign out</button></div>
        <p className="hx-hint">Support: {config.supportEmail || "see the contact page"}. <Link className="hx-link" to="/contact">Contact</Link></p>
      </main>

      {dialog === "gotjob" && <ConfirmDialog title="Stop alerts and renewal?" body="Alerts stop now and your next payment is cancelled. Nothing is refunded." confirmLabel="Yes, I got a job" busy={busy === "gotjob"} onConfirm={gotJob} onCancel={() => setDialog(null)} />}
      {dialog === "cancel" && <ConfirmDialog title="Stop renewal?" body={`You keep your plan until ${fmtDate(sub?.periodEnd)}. After that nothing more is charged.`} confirmLabel="Stop renewal" danger busy={busy === "cancel"} onConfirm={stopRenewal} onCancel={() => setDialog(null)} />}
      {dialog === "resume" && <ConfirmDialog title="Delete your resume?" body="We delete the resume text, your tailored resumes and your Build Score history. Your answers stay." confirmLabel="Delete resume" danger busy={busy === "resume"} onConfirm={removeResume} onCancel={() => setDialog(null)} />}
      {dialog === "delete" && (
        <div className="hx-scrim" role="presentation" onClick={(e) => { if (e.target === e.currentTarget && busy !== "delete") setDialog(null); }}>
          <div className="hx-dialog" role="dialog" aria-modal="true" aria-labelledby="del-title">
            <h2 id="del-title" className="hx-h2">Delete your account?</h2>
            <p className="hx-sub">This deletes your profile, resume, matches and history, and ends your plan. It cannot be undone. Payment records are kept for 8 years, as tax law requires, with your name and email removed. Feedback you sent is deleted too.</p>
            <label className="hx-field"><span>Type DELETE to confirm</span><input className="hx-input" value={deleteText} onChange={(e) => setDeleteText(e.target.value)} autoComplete="off" /></label>
            <div className="hx-row" style={{ justifyContent: "flex-end" }}>
              <button type="button" className="hx-press hx-pill quiet small" onClick={() => setDialog(null)} disabled={busy === "delete"}>Keep my account</button>
              <button type="button" className={`hx-press hx-pill danger small ${busy === "delete" ? "is-busy" : ""}`} disabled={deleteText !== "DELETE" || busy === "delete"} onClick={deleteAccount}>Delete my account</button>
            </div>
          </div>
        </div>
      )}
    </AppFrame>
  );
}
