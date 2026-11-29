import { useEffect, useState, type FormEvent } from "react";
import { api, errorText, fmtDate, rupees } from "../api";
import { AppFrame, ConfirmDialog, ErrorLine, Loading, useApp } from "../components/app";

type Status = "open" | "added" | "all";

export default function Admin() {
  const { toast } = useApp();
  const [overview, setOverview] = useState<Record<string, any> | null>(null);
  const [ai, setAi] = useState<Awaited<ReturnType<typeof api.admin.ai>> | null>(null);
  const [niches, setNiches] = useState<{ supportEmail: string; mailConfigured: boolean; requests: any[] } | null>(null);
  const [status, setStatus] = useState<Status>("open");
  const [sources, setSources] = useState<{ kinds: string[]; sources: any[] } | null>(null);
  const [users, setUsers] = useState<any[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [markId, setMarkId] = useState<string | null>(null);
  const [src, setSrc] = useState({ kind: "", token: "", company: "" });

  const loadAll = async () => {
    setError("");
    try {
      const [o, a, s, u] = await Promise.all([api.admin.overview(), api.admin.ai(), api.admin.sources(), api.admin.users()]);
      setOverview(o); setAi(a); setSources(s); setUsers(u.users);
    } catch (e) { setError(errorText(e)); }
  };
  const loadNiches = async (s: Status) => {
    try { setNiches(await api.admin.niches(s)); } catch (e) { setError(errorText(e)); }
  };
  useEffect(() => { void loadAll(); }, []);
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
    try { await api.admin.toggleSource(id, enabled); await loadAll(); } catch (e) { setError(errorText(e)); } finally { setBusy(null); }
  };

  const addSource = async (e: FormEvent) => {
    e.preventDefault();
    setBusy("add");
    try { await api.admin.addSource(src); setSrc({ kind: "", token: "", company: "" }); await loadAll(); toast("Source added"); }
    catch (err) { setError(errorText(err)); } finally { setBusy(null); }
  };

  if (!overview && !error) return <AppFrame variant="wide"><Loading label="Loading the admin page" /></AppFrame>;

  const o = overview ?? {};
  const tiles: [string, string | number][] = overview ? [
    ["Users", o.users], ["Onboarded", o.onboarded], ["Active subscribers", o.activeSubscribers],
    ["Revenue this month", rupees(o.revenueThisMonthPaise ?? 0)], ["Open jobs", o.jobs], ["New jobs, 24 h", o.jobs24],
    ["Matches, 24 h", o.matches24], ["Alerts sent, 24 h", o.sent24], ["Alerts failed, 24 h", o.failed24],
    ["Open niche requests", o.openNicheRequests],
  ] : [];

  return (
    <AppFrame variant="wide">
      <main className="hx-main" aria-labelledby="adm-title">
        <header><h1 id="adm-title" className="hx-h1">Admin</h1>{overview && <span className="hx-badge">Billing: {o.config?.billingMode}</span>}</header>
        <ErrorLine msg={error} />

        {overview && (
          <section className="hx-stack" aria-labelledby="ov-title">
            <h2 id="ov-title" className="hx-h2">Overview</h2>
            <div className="hx-plans" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))" }}>
              {tiles.map(([k, v]) => (
                <div key={k} className="hx-card plain" style={{ display: "grid", gap: 4 }}>
                  <span className="hx-hint">{k}</span>
                  <b className="hx-h2" style={{ fontSize: 20 }}>{v ?? 0}</b>
                </div>
              ))}
            </div>
          </section>
        )}

        {ai && (
          <section className="hx-card plain hx-stack" aria-labelledby="ai-title" style={{ gap: 8 }}>
            <h2 id="ai-title" className="hx-h2">AI spend this month ({ai.month})</h2>
            <p className="hx-sub">{rupees(ai.spentRs * 100)} of a {rupees(ai.ceilingRs * 100)} ceiling. {ai.activeCreditUsers} people hold credits. {ai.paused ? "AI is paused for this month." : "AI is running."}</p>
          </section>
        )}

        <section className="hx-stack" aria-labelledby="niche-title">
          <div className="hx-row">
            <h2 id="niche-title" className="hx-h2">Niche requests</h2>
            <div className="hx-seg" role="group" aria-label="Filter requests" style={{ margin: 0, maxWidth: 300 }}>
              {(["open", "added", "all"] as Status[]).map((s) => (
                <button key={s} type="button" className="hx-press" aria-pressed={status === s} onClick={() => setStatus(s)}>{s === "open" ? "Open" : s === "added" ? "Added" : "All"}</button>
              ))}
            </div>
          </div>
          {niches && !niches.mailConfigured && <p className="hx-notice warn">Mail is off, so no email goes to the founder or to the person. Tell them yourself when you mark a niche added.</p>}
          {niches && (
            <div className="hx-card plain hx-stack" style={{ gap: 0, padding: "4px 16px" }}>
              {niches.requests.length === 0 && <p className="hx-sub" style={{ padding: "14px 0" }}>No requests here.</p>}
              {niches.requests.map((r) => (
                <div key={r.id} className="hx-switch" style={{ alignItems: "center" }}>
                  <div className="txt">
                    <b>{r.niche}</b>
                    <span className="hx-hint">{(r.countries ?? []).join(", ")} &middot; {r.name} ({r.email}) &middot; {fmtDate(r.createdAt)}{r.status === "added" ? ` &middot; added ${fmtDate(r.addedAt)}` : ""}</span>
                  </div>
                  {r.status === "open" ? (
                    <button type="button" className="hx-press hx-pill small" onClick={() => setMarkId(r.id)} disabled={busy !== null}>Mark added</button>
                  ) : <span className="hx-badge">Added</span>}
                </div>
              ))}
            </div>
          )}
        </section>

        {sources && (
          <section className="hx-stack" aria-labelledby="src-title">
            <h2 id="src-title" className="hx-h2">Job sources ({sources.sources.length})</h2>
            <form onSubmit={addSource} className="hx-row" style={{ justifyContent: "flex-start", alignItems: "flex-end" }}>
              <label className="hx-field" style={{ width: 150 }}><span>Kind</span>
                <select className="hx-input" value={src.kind} onChange={(e) => setSrc({ ...src, kind: e.target.value })} required>
                  <option value="">Choose</option>{sources.kinds.map((k) => <option key={k} value={k}>{k}</option>)}
                </select></label>
              <label className="hx-field" style={{ width: 180 }}><span>Board token</span><input className="hx-input" value={src.token} onChange={(e) => setSrc({ ...src, token: e.target.value })} required /></label>
              <label className="hx-field" style={{ width: 180 }}><span>Company</span><input className="hx-input" value={src.company} onChange={(e) => setSrc({ ...src, company: e.target.value })} /></label>
              <button type="submit" className="hx-press hx-pill small" disabled={busy !== null || !src.kind || !src.token}>Add source</button>
            </form>
            <div className="hx-card plain" style={{ padding: "4px 16px", overflowX: "auto" }}>
              {sources.sources.map((s) => (
                <div key={s.id} className="hx-switch" style={{ alignItems: "center" }}>
                  <div className="txt"><b>{s.company}</b><span className="hx-hint">{s.kind} &middot; {s.token} &middot; {s.jobs} open jobs{s.failCount ? ` · ${s.failCount} failures` : ""}</span></div>
                  <button type="button" className="hx-press hx-pill quiet small" disabled={busy === s.id} onClick={() => toggle(s.id, !s.enabled)}>{s.enabled ? "Turn off" : "Turn on"}</button>
                </div>
              ))}
            </div>
          </section>
        )}

        {users && (
          <section className="hx-stack" aria-labelledby="users-title">
            <h2 id="users-title" className="hx-h2">Latest users ({users.length})</h2>
            <div className="hx-card plain" style={{ padding: "4px 16px", overflowX: "auto" }}>
              {users.map((u) => (
                <div key={u.id} className="hx-switch" style={{ alignItems: "center" }}>
                  <div className="txt"><b>{u.name}</b><span className="hx-hint">{u.email} &middot; {fmtDate(u.createdAt)} &middot; {u.plan ?? "no plan"} &middot; {u.matches} matches</span></div>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>

      {markId && (
        <ConfirmDialog title="Mark this niche as added?" body="The person is emailed that it is now open on Get Me Deployed. Only do this once the niche is live." confirmLabel="Mark added" busy={busy === "mark"} onConfirm={markAdded} onCancel={() => setMarkId(null)} />
      )}
    </AppFrame>
  );
}
