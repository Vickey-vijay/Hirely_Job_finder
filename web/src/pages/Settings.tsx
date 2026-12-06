import { useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, errorText, fmtDate, type Profile } from "../api";
import { useAccount } from "../account";
import { useAuth } from "../auth";
import { AppFrame, ConfirmDialog, Dialog, ErrorLine, More, useApp } from "../components/app";
import { supportAddress } from "../components/public";
import { browserAsksNoTracking, setUsageConsent } from "../telemetry";

type Ask = null | "gotjob" | "cancel" | "delete" | "resume";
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
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} className="hx-toggle" onClick={() => onChange(!on)} />
  );
}

function Row({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <div className="hx-switch">
      <div className="txt"><span>{title}</span>{hint && <span className="hx-hint">{hint}</span>}</div>
      {children}
    </div>
  );
}

export default function Settings() {
  const nav = useNavigate();
  const { user, signOut } = useAuth();
  const { account, config, refresh } = useAccount();
  const { toast } = useApp();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [dialog, setDialog] = useState<Ask>(null);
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
      toast("Congratulations. Alerts are off and renewal has stopped.");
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

  const support = supportAddress(config);

  return (
    <AppFrame labelledBy="set-title">
      <div className="page-head">
        <h1 id="set-title">Alerts and settings</h1>
        <p className="hx-sub">Changes save as soon as you make them.</p>
      </div>
      <ErrorLine msg={error} />

      <section aria-label="Alerts" id="alerts">
        <Row title="Pause all alerts" hint="Matches still appear in Jobs.">
          <Toggle on={p.alertsPaused} label="Pause all alerts" disabled={busy !== null} onChange={(v) => save("paused", { paused: v }, v ? "Alerts paused" : "Alerts on")} />
        </Row>
        <Row title="Daily email" hint="At 9 AM your time, only when there is a new match.">
          <Toggle on={p.emailDigest} label="Daily summary email" disabled={busy !== null} onChange={(v) => save("digest", { emailDigest: v }, v ? "Summary on" : "Summary off")} />
        </Row>
        {config.telegram.enabled && p.telegramConnected && (
          <>
            <Row title="Telegram alerts" hint={`Sent by ${config.telegram.botUsername ? "@" + config.telegram.botUsername : "our bot"}.`}>
              <Toggle on={p.telegramAlerts} label="Telegram alerts" disabled={busy !== null} onChange={(v) => save("tgalerts", { telegramAlerts: v }, v ? "Telegram on" : "Telegram off")} />
            </Row>
            <p><button type="button" className="hx-link" disabled={busy !== null} onClick={disconnectTelegram} data-t="settings-telegram-off">Disconnect Telegram</button></p>
          </>
        )}
      </section>

      {config.telegram.enabled && !p.telegramConnected && (
        <section className="hx-stack" aria-labelledby="tg-title">
          <h2 id="tg-title">Get alerts on Telegram</h2>
          <p className="hx-sub">Open the link, press Start in the bot, then come back here.</p>
          {!tgLink ? (
            <div><button type="button" className="hx-pill" disabled={busy !== null} onClick={connectTelegram} data-t="settings-telegram-connect">Connect Telegram</button></div>
          ) : (
            <>
              <div className="hx-row">
                <a className="hx-pill" href={tgLink.url} target="_blank" rel="noreferrer" data-t="settings-telegram-bot">Open the bot</a>
                <button type="button" className="hx-pill quiet" onClick={() => void refresh()}>I pressed Start</button>
              </div>
              <p className="hx-hint">The link works for 30 minutes.</p>
            </>
          )}
        </section>
      )}

      <div className="more-list">
        <More id="limit" title="Telegram alerts per day" hint={p.maxAlertsPerDay === null ? "No limit" : `Up to ${p.maxAlertsPerDay}`}>
          <label className="hx-check">
            <input type="checkbox" checked={p.maxAlertsPerDay === null} disabled={busy !== null}
              onChange={(e) => save("limit", { maxAlertsPerDay: e.target.checked ? null : 10 }, e.target.checked ? "No limit on Telegram alerts" : "Up to 10 Telegram alerts a day")} />
            <span>No limit. Each new match that qualifies is sent straight away.</span>
          </label>
          {p.maxAlertsPerDay !== null && (
            <label className="hx-field"><span>Up to {limit ?? p.maxAlertsPerDay} a day</span>
              <input type="range" min={1} max={10} step={1} value={limit ?? p.maxAlertsPerDay} disabled={busy !== null}
                onChange={(e) => setLimit(Number(e.target.value))}
                onPointerUp={commitLimit} onKeyUp={(e) => { if (e.key.startsWith("Arrow")) void commitLimit(); }} onBlur={commitLimit} />
            </label>
          )}
          <p className="hx-hint">WhatsApp alerts are coming soon and are not available yet.</p>
        </More>

        <More id="renewal" title="Plan and renewal" hint={sub ? `${sub.planName}, ${sub.autoRenews && !sub.cancelAtPeriodEnd ? "renews" : "ends"} ${fmtDate(sub.periodEnd)}` : "No plan yet"}>
          <div className="hx-row">
            <Link className="hx-link" to="/plans">Plans and payment</Link>
            <Link className="hx-link" to="/refunds">Refund policy</Link>
          </div>
          {sub?.autoRenews && !sub.cancelAtPeriodEnd && <div><button type="button" className="hx-pill quiet" onClick={() => setDialog("cancel")} disabled={busy !== null} data-t="settings-stop-renewal">Stop renewal</button></div>}
          <p className="hx-hint">Billing questions: <a href={`mailto:${support}`}>{support}</a></p>
        </More>

        <More id="gotjob" title={p.gotJobAt ? "You are not looking right now" : "Got a job?"} hint={p.gotJobAt ? `Alerts stopped on ${fmtDate(p.gotJobAt)}` : "Stop alerts and payments"}>
          {p.gotJobAt ? (
            <>
              <p>Congratulations. You can start alerts again any time.</p>
              <div><button type="button" className="hx-pill quiet" disabled={busy !== null} onClick={lookingAgain} data-t="settings-looking-again">I am looking again</button></div>
            </>
          ) : (
            <>
              <p>We stop alerts and your next payment straight away. Nothing is refunded and nothing more is charged.</p>
              <div><button type="button" className="hx-pill quiet" disabled={busy !== null} onClick={() => setDialog("gotjob")} data-t="settings-got-job">I got a job</button></div>
            </>
          )}
        </More>

        <More id="privacy" title="Privacy and your data" hint="Usage records, offers, download, delete">
          <div>
            <Row title="Record which features I use" hint="Pages and buttons, never what you type. Kept to fix problems. Turning this off stops new records. The sign-in security log is always kept.">
              <Toggle on={!!analytics?.enabled} label="Record which features I use" disabled={!analytics || busy !== null}
                onChange={async (v) => {
                  setBusy("analytics"); setError("");
                  if (!v) setUsageConsent(false);
                  try { const r = await api.launch.setAnalytics(v); setAnalytics((a) => (a ? { ...a, enabled: r.enabled } : a)); setUsageConsent(r.enabled); toast(r.enabled ? "Feature records are on" : "Feature records are off"); }
                  catch (e) { setError(errorText(e)); } finally { setBusy(null); }
                }} />
            </Row>
            <Row title="Send me occasional offers" hint="At most one email a week. Off unless you turn it on.">
              <Toggle on={p.promosOptIn} label="Send me occasional offers" disabled={busy !== null} onChange={(v) => save("promo", { promosOptIn: v }, v ? "Offers on" : "Offers off")} />
            </Row>
          </div>
          {browserAsksNoTracking() && <p className="hx-hint">Your browser asks sites not to track it (Do Not Track or Global Privacy Control). No feature records are made while that is on.</p>}
          <div className="hx-row">
            <a className="hx-pill quiet" href={api.exportUrl} download="hirely-my-data.json" data-t="settings-download">Download my data</a>
            {p.hasResume && <button type="button" className="hx-pill quiet" onClick={() => setDialog("resume")} data-t="settings-delete-resume">Delete my resume</button>}
            <button type="button" className="hx-pill danger" onClick={() => setDialog("delete")} disabled={busy !== null} data-t="settings-delete-account">Delete my account</button>
          </div>
        </More>

        <More id="appearance" title="Appearance" hint={theme === "system" ? "Same as your device" : theme === "light" ? "Light" : "Dark"}>
          <div className="hx-chips" role="radiogroup" aria-label="Theme">
            {(["system", "light", "dark"] as Theme[]).map((t) => (
              <button key={t} type="button" className="hx-chip" role="radio" aria-checked={theme === t} aria-pressed={theme === t}
                onClick={() => { setTheme(t); applyTheme(t); }}>{t === "system" ? "Device" : t === "light" ? "Light" : "Dark"}</button>
            ))}
          </div>
        </More>
      </div>

      {dialog === "gotjob" && <ConfirmDialog title="Stop alerts and renewal?" body="Alerts stop now and your next payment is cancelled. Nothing is refunded." confirmLabel="Yes, I got a job" busy={busy === "gotjob"} onConfirm={gotJob} onCancel={() => setDialog(null)} />}
      {dialog === "cancel" && <ConfirmDialog title="Stop renewal?" body={`You keep your plan until ${fmtDate(sub?.periodEnd)}. After that nothing more is charged.`} confirmLabel="Stop renewal" danger busy={busy === "cancel"} onConfirm={stopRenewal} onCancel={() => setDialog(null)} />}
      {dialog === "resume" && <ConfirmDialog title="Delete your resume?" body="We delete the resume text, your tailored resumes and your Build Score history. Your answers stay." confirmLabel="Delete resume" danger busy={busy === "resume"} onConfirm={removeResume} onCancel={() => setDialog(null)} />}
      {dialog === "delete" && (
        <Dialog labelledBy="del-title" onClose={() => { if (busy !== "delete") setDialog(null); }}>
          <h2 id="del-title">Delete your account?</h2>
          <p>This deletes your profile, resume, matches and history, and ends your plan. It cannot be undone. Payment records are kept for 8 years, as tax law requires, with your name and email removed. Feedback you sent is deleted too.</p>
          <label className="hx-field"><span>Type DELETE to confirm</span><input className="hx-input" value={deleteText} onChange={(e) => setDeleteText(e.target.value)} autoComplete="off" /></label>
          <div className="hx-row end">
            <button type="button" className="hx-pill quiet small" onClick={() => setDialog(null)} disabled={busy === "delete"}>Cancel</button>
            <button type="button" className="hx-pill danger small" disabled={deleteText !== "DELETE" || busy === "delete"} onClick={deleteAccount}>Delete my account</button>
          </div>
        </Dialog>
      )}
    </AppFrame>
  );
}
