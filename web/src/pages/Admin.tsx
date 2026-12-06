import { useEffect, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { Pause, Play, Trash } from "@phosphor-icons/react";
import { api, errorText, fmtDate, rupees } from "../api";
import { useAccount } from "../account";
import { AdminFrame, AppFrame, ConfirmDialog, ErrorLine, Loading, useApp } from "../components/app";
import { AdminPayments } from "./admin/AdminPayments";
import { AdminLicences } from "./admin/AdminLicences";
import { AdminAudit, AdminErrors, AdminFeedback } from "./admin/AdminInsights";
import { AdminAnalytics } from "./admin/AdminAnalytics";

type Status = "open" | "added" | "all";
type Tab = "overview" | "users" | "payments" | "licences" | "feedback" | "analytics" | "errors" | "audit" | "supply";

const TABS: [Tab, string][] = [
  ["overview", "Overview"], ["users", "Users"], ["payments", "Payments"], ["licences", "Coupons"], ["feedback", "Feedback"],
  ["analytics", "Analytics"], ["errors", "Error log"], ["audit", "Audit log"], ["supply", "Sources and niches"],
];

/**
 * Owner-only. Every tab is a server-checked screen; the tab only changes what is shown.
 * On the admin site (ADMIN_HOST) the screens sit in AdminFrame with no member navigation. On the main site they sit in AppFrame.
 */
export default function Admin() {
  const { config } = useAccount();
  const [params, setParams] = useSearchParams();
  const raw = params.get("tab") as Tab | null;
  const tab: Tab = TABS.some(([t]) => t === raw) ? (raw as Tab) : "overview";
  const go = (t: Tab) => setParams(t === "overview" ? {} : { tab: t }, { replace: true });

  const body = (
    <>
      <h1 id="adm-title">Admin</h1>
      <div className="hx-tabs" role="tablist" aria-label="Admin sections">
        {TABS.map(([t, label]) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => go(t)}>{label}</button>
        ))}
      </div>
      {tab === "overview" && <Overview />}
      {tab === "users" && <Users />}
      {tab === "payments" && <AdminPayments />}
      {tab === "licences" && <AdminLicences />}
      {tab === "feedback" && <AdminFeedback />}
      {tab === "analytics" && <AdminAnalytics />}
      {tab === "errors" && <AdminErrors />}
      {tab === "audit" && <AdminAudit />}
      {tab === "supply" && <Supply />}
    </>
  );

  return config?.site?.onAdminHost ? <AdminFrame>{body}</AdminFrame> : <AppFrame wide labelledBy="adm-title">{body}</AppFrame>;
}

/** Every signed-up person, with their mobile number (shown to the owner only). */
function Users() {
  const [users, setUsers] = useState<any[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { api.admin.users().then((r) => setUsers(r.users)).catch((e) => setError(errorText(e))); }, []);
  const { toast } = useApp();
  const [access, setAccess] = useState<"all" | "basic" | "plus" | "none">("all");
  const [del, setDel] = useState<any | null>(null);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const reload = () => api.admin.users().then((r) => setUsers(r.users)).catch((e) => setError(errorText(e)));
  const togglePause = async (u: any) => {
    setError("");
    try { await api.admin.pauseUserAlerts(u.id, !u.alertsPaused); toast(u.alertsPaused ? "Alerts resumed" : "Alerts paused"); await reload(); }
    catch (e) { setError(errorText(e)); }
  };
  const doDelete = async () => {
    if (!del) return;
    setBusy(true); setError("");
    try { await api.admin.deleteUser(del.id, typed.trim()); toast("Person deleted"); setDel(null); setTyped(""); await reload(); }
    catch (e) { setError(errorText(e)); }
    finally { setBusy(false); }
  };
  if (!users && !error) return <Loading label="Loading users" />;
  const all = users ?? [];
  const planOf = (u: any) => String(u.plan ?? "none").toLowerCase();
  const count = (k: string) => (k === "all" ? all.length : all.filter((u) => planOf(u) === k).length);
  const shown = access === "all" ? all : all.filter((u) => planOf(u) === access);
  return (
    <section className="hx-stack" aria-labelledby="users-title">
      <ErrorLine msg={error} />
      <h2 id="users-title" className="hx-h2">Users ({shown.length})</h2>
      <div className="hx-row" role="group" aria-label="Show people by access">
        {([["all", "All"], ["basic", "Basic"], ["plus", "Plus"], ["none", "No plan"]] as const).map(([k, label]) => (
          <button key={k} type="button" className={`hx-pill small${access === k ? "" : " quiet"}`} aria-pressed={access === k} onClick={() => setAccess(k)}>{label} ({count(k)})</button>
        ))}
      </div>
      <p className="hx-hint">Mobile numbers are shown here only, for the owner. They are never written to logs.</p>
      {del && (
        <ConfirmDialog danger busy={busy} title="Delete this person?" confirmLabel="Delete for good" onCancel={() => { if (!busy) setDel(null); }} onConfirm={() => { if (typed.trim().toLowerCase() === String(del.email).toLowerCase()) doDelete(); }}
          body={<>
            <p>This erases <b>{del.email}</b>: profile, resume, matches, alerts, credits and chats. Any plan is cancelled. Payment records stay for the books, without their name or email. It cannot be undone.</p>
            <label className="hx-field"><span>Type their email to confirm</span>
              <input className="hx-input" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} /></label>
            {typed.trim() !== "" && typed.trim().toLowerCase() !== String(del.email).toLowerCase() && <p className="hx-hint">The email does not match yet.</p>}
          </>} />
      )}
      <div className="hx-scroll">
        <table className="hx-table">
          <thead><tr><th>Name</th><th>Email</th><th>Mobile</th><th>Joined</th><th>Plan</th><th>Roles</th><th className="num">Matches</th><th>Control</th></tr></thead>
          <tbody>
            {shown.map((u) => (
              <tr key={u.id}>
                <td>{u.name}</td><td>{u.email}</td><td>{u.mobileNumber ?? "-"}</td><td>{fmtDate(u.createdAt)}</td><td>{u.plan ?? "no plan"}</td>
                <td>{(u.roles ?? []).join(", ") || "-"}</td><td className="num">{u.matches}</td>
                <td><span className="hx-row">
                  <button type="button" className="hx-pill small quiet" onClick={() => togglePause(u)} title={u.alertsPaused ? "Resume alerts" : "Pause alerts"} aria-label={`${u.alertsPaused ? "Resume" : "Pause"} alerts for ${u.email}`}>
                    {u.alertsPaused ? <Play size={18} weight="fill" aria-hidden /> : <Pause size={18} weight="fill" aria-hidden />}
                  </button>
                  <button type="button" className="hx-pill small quiet" onClick={() => { setDel(u); setTyped(""); setError(""); }} title="Delete this person" aria-label={`Delete ${u.email}`}>
                    <Trash size={18} aria-hidden />
                  </button>
                </span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Overview() {
  const [overview, setOverview] = useState<Record<string, any> | null>(null);
  const [ai, setAi] = useState<Awaited<ReturnType<typeof api.admin.ai>> | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    Promise.all([api.admin.overview(), api.admin.ai()])
      .then(([o, a]) => { setOverview(o); setAi(a); })
      .catch((e) => setError(errorText(e)));
  }, []);
  const o = overview ?? {};
  const tiles: [string, string | number][] = overview ? [
    ["Users", o.users], ["Onboarded", o.onboarded], ["Active subscribers", o.activeSubscribers], ["No plan", Math.max(0, (o.users ?? 0) - (o.activeSubscribers ?? 0))],
    ["Revenue this month", rupees(o.revenueThisMonthPaise ?? 0)], ["Open jobs", o.jobs], ["New jobs, 24 h", o.jobs24],
    ["Matches, 24 h", o.matches24], ["Alerts sent, 24 h", o.sent24], ["Alerts failed, 24 h", o.failed24],
    ["Open niche requests", o.openNicheRequests],
  ] : [];
  if (!overview && !error) return <Loading label="Loading the admin overview" />;
  return (
    <div className="hx-stack">
      <ErrorLine msg={error} />
      {overview && (
        <section className="hx-stack" aria-labelledby="ov-title">
          <h2 id="ov-title" className="hx-h2">Overview</h2>
          {o.config?.billingMode && <p className="hx-hint">Billing mode: {o.config.billingMode}</p>}
          <div className="hx-kv">
            {tiles.map(([k, v]) => (<div key={k}><b>{v ?? 0}</b><span>{k}</span></div>))}
          </div>
        </section>
      )}
      {ai && (
        <section className="hx-stack" aria-labelledby="ai-title">
          <h2 id="ai-title" className="hx-h2">AI spend this month ({ai.month})</h2>
          <p className="hx-sub">{rupees(ai.spentRs * 100)} of a {rupees(ai.ceilingRs * 100)} ceiling. {ai.activeCreditUsers} people hold credits. {ai.paused ? "AI is paused for this month." : "AI is running."}</p>
        </section>
      )}
    </div>
  );
}

function Supply() {
  const { toast } = useApp();
  const [sources, setSources] = useState<{ kinds: string[]; sources: any[] } | null>(null);
  const [status, setStatus] = useState<Status>("open");
  const [niches, setNiches] = useState<{ supportEmail: string; mailConfigured: boolean; requests: any[] } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [markId, setMarkId] = useState<string | null>(null);
  const [src, setSrc] = useState({ kind: "", token: "", company: "" });

  const loadSources = async () => { try { setSources(await api.admin.sources()); } catch (e) { setError(errorText(e)); } };
  const loadNiches = async (s: Status) => { try { setNiches(await api.admin.niches(s)); } catch (e) { setError(errorText(e)); } };
  useEffect(() => { void loadSources(); }, []);
  useEffect(() => { void loadNiches(status); }, [status]);

  const markAdded = async () => {
    if (!markId) return;
    setBusy("mark");
    try {
      const r = await api.admin.markAdded(markId);
      setMarkId(null);
      toast(r.emailed ? "Marked added and the person was emailed" : "Marked added. Mail is off, so tell the person yourself.");
      await loadNiches(status);
    } catch (e) { setError(errorText(e)); } finally { setBusy(null); }
  };
  const toggle = async (id: string, enabled: boolean) => {
    setBusy(id);
    try { await api.admin.toggleSource(id, enabled); await loadSources(); } catch (e) { setError(errorText(e)); } finally { setBusy(null); }
  };
  const addSource = async (e: FormEvent) => {
    e.preventDefault();
    setBusy("add");
    try { await api.admin.addSource(src); setSrc({ kind: "", token: "", company: "" }); await loadSources(); toast("Source added"); }
    catch (err) { setError(errorText(err)); } finally { setBusy(null); }
  };

  return (
    <div className="hx-stack">
      <ErrorLine msg={error} />
      <section className="hx-stack" aria-labelledby="niche-title">
        <div className="hx-row between">
          <h2 id="niche-title" className="hx-h2">Niche requests</h2>
          <div className="hx-chips" role="group" aria-label="Filter requests">
            {(["open", "added", "all"] as Status[]).map((s) => (
              <button key={s} type="button" className="hx-chip" aria-pressed={status === s} onClick={() => setStatus(s)}>{s === "open" ? "Open" : s === "added" ? "Added" : "All"}</button>
            ))}
          </div>
        </div>
        {niches && !niches.mailConfigured && <p className="hx-notice warn">Mail is off, so no email goes to the founder or to the person. Tell them yourself when you mark a niche added.</p>}
        {niches && (
          <div>
            {niches.requests.length === 0 && <p className="hx-sub" style={{ padding: "14px 0" }}>No requests here.</p>}
            {niches.requests.map((r) => (
              <div key={r.id} className="hx-switch" style={{ alignItems: "center" }}>
                <div className="txt">
                  <b>{r.niche}</b>
                  <span className="hx-hint">{(r.countries ?? []).join(", ")} &middot; {r.name} ({r.email}) &middot; {fmtDate(r.createdAt)}{r.status === "added" ? ` · added ${fmtDate(r.addedAt)}` : ""}</span>
                </div>
                {r.status === "open" ? (
                  <button type="button" className="hx-pill small" onClick={() => setMarkId(r.id)} disabled={busy !== null}>Mark added</button>
                ) : <span className="hx-hint">Added</span>}
              </div>
            ))}
          </div>
        )}
      </section>

      {sources && (
        <section className="hx-stack" aria-labelledby="src-title">
          <h2 id="src-title" className="hx-h2">Job sources ({sources.sources.length})</h2>
          <form onSubmit={addSource} className="hx-row">
            <label className="hx-field"><span>Kind</span>
              <select className="hx-input" value={src.kind} onChange={(e) => setSrc({ ...src, kind: e.target.value })} required>
                <option value="">Choose</option>{sources.kinds.map((k) => <option key={k} value={k}>{k}</option>)}
              </select></label>
            <label className="hx-field"><span>Board token</span><input className="hx-input" value={src.token} onChange={(e) => setSrc({ ...src, token: e.target.value })} required /></label>
            <label className="hx-field"><span>Company</span><input className="hx-input" value={src.company} onChange={(e) => setSrc({ ...src, company: e.target.value })} /></label>
            <button type="submit" className="hx-pill small" disabled={busy !== null || !src.kind || !src.token}>Add source</button>
          </form>
          <div className="hx-scroll">
            <table className="hx-table">
              <thead><tr><th>Company</th><th>Kind</th><th>Token</th><th className="num">Open jobs</th><th className="num">Failures</th><th>Action</th></tr></thead>
              <tbody>
                {sources.sources.map((s) => (
                  <tr key={s.id}>
                    <td>{s.company}</td><td>{s.kind}</td><td>{s.token}</td><td className="num">{s.jobs}</td><td className="num">{s.failCount ?? 0}</td>
                    <td><button type="button" className="hx-pill quiet small" disabled={busy === s.id} onClick={() => toggle(s.id, !s.enabled)}>{s.enabled ? "Turn off" : "Turn on"}</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {markId && (
        <ConfirmDialog title="Mark this niche as added?" body="The person is emailed that it is now open on Get Me Deployed. Only do this once the niche is live." confirmLabel="Mark added" busy={busy === "mark"} onConfirm={markAdded} onCancel={() => setMarkId(null)} />
      )}
    </div>
  );
}
