import { useEffect, useState, type FormEvent } from "react";
import { api, ApiError, errorText, type LicenceBatch, type PlanId } from "../../api";
import { useAccount } from "../../account";
import { ConfirmDialog, ErrorLine, useApp } from "../../components/app";
import { DataTable } from "./shared";

const MAX_LABELS = 50;

/** Make coupons (launch licence codes). Codes are shown once with a CSV. Only the hash is kept on the server. */
/** A datetime-local value for the moment that is `days` from now, in the browser's own time zone. */
const inDaysLocal = (days: number) => {
  const d = new Date(Date.now() + days * 86_400_000);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

export function AdminLicences() {
  const { toast } = useApp();
  const { config } = useAccount();
  const [plan, setPlan] = useState<PlanId>("plus");
  // Coupon defaults: Plus, 30 days, no AI credits, redeem for 14 days (the server uses the same values if a field is left out).
  const [days, setDays] = useState("30");
  const [credits, setCredits] = useState("0");
  const [redeemBy, setRedeemBy] = useState(() => inDaysLocal(14));
  const [labelsText, setLabelsText] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [batch, setBatch] = useState<LicenceBatch | null>(null);
  const [list, setList] = useState<{ batches: Record<string, unknown>[]; codes: Record<string, unknown>[] } | null>(null);

  const labels = labelsText.split("\n").map((l) => l.trim()).filter(Boolean);
  const creditCap = Math.min(50, config?.plusMonthCredits ?? 50);
  const redeemIso = redeemBy ? new Date(redeemBy).toISOString() : "";
  const valid = labels.length >= 1 && labels.length <= MAX_LABELS && Number(days) >= 1 && Number(days) <= 365
    && Number(credits) >= 0 && Number(credits) <= creditCap && !!redeemIso && new Date(redeemIso) > new Date();

  const loadList = () => { api.admin.licences().then(setList).catch((e) => setError(errorText(e))); };
  useEffect(() => { loadList(); }, []);

  const review = (e: FormEvent) => { e.preventDefault(); setError(""); if (!valid) { setError(`Check the fields. Up to ${MAX_LABELS} labels, credits 0 to ${creditCap}, and a future redeem-by date.`); return; } setConfirm(true); };

  const create = async () => {
    setBusy(true); setError("");
    try {
      const b = await api.admin.createLicences({ plan, days: Number(days), credits: Number(credits), redeemBy: redeemIso, labels });
      setBatch(b); setConfirm(false); setLabelsText("");
      toast(`${b.codes.length} codes made. Save the CSV now.`);
      loadList();
    } catch (err) {
      setConfirm(false);
      setError(err instanceof ApiError && err.code === "too_many_codes" ? err.message : errorText(err));
    } finally { setBusy(false); }
  };

  const download = () => {
    if (!batch) return;
    const blob = new Blob([batch.csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `coupons-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const disable = async (id: string) => {
    setError("");
    try { await api.admin.disableLicence(id); toast("Code turned off"); loadList(); }
    catch (e) { setError(errorText(e)); }
  };

  return (
    <div className="hx-stack" style={{ gap: 22 }}>
      <section className="hx-stack" aria-labelledby="mk-title">
        <h2 id="mk-title" className="hx-h2">Make coupons</h2>
        <p className="hx-sub">A coupon is free, needs no card, and never renews. The defaults are Plus for 30 days, no AI credits, and redeemable for 14 days. Give each coupon to a named person, not a public post.</p>
        <ErrorLine msg={error} />
        <form onSubmit={review} className="hx-card plain hx-stack" style={{ gap: 14 }}>
          <div className="hx-grid2">
            <label className="hx-field"><span>Plan</span>
              <select className="hx-input" value={plan} onChange={(e) => setPlan(e.target.value as PlanId)}><option value="plus">Plus</option><option value="basic">Basic</option></select></label>
            <label className="hx-field"><span>Days (1 to 365)</span>
              <input className="hx-input" type="number" min={1} max={365} value={days} onChange={(e) => setDays(e.target.value)} /></label>
            <label className="hx-field"><span>AI credits per code (0 to {creditCap})</span>
              <input className="hx-input" type="number" min={0} max={creditCap} value={credits} onChange={(e) => setCredits(e.target.value)} />
              <span className="hx-hint">Capped at one Plus month.</span></label>
            <label className="hx-field"><span>Redeem by</span>
              <input className="hx-input" type="datetime-local" value={redeemBy} onChange={(e) => setRedeemBy(e.target.value)} /></label>
            <label className="hx-field full" style={{ gridColumn: "1 / -1" }}><span>Labels, one per code (who it is for). {labels.length} of {MAX_LABELS}</span>
              <textarea className="hx-input hx-textarea" rows={5} value={labelsText} onChange={(e) => setLabelsText(e.target.value)} placeholder={"Reviewer 1\nReviewer 2\nTester 3"} />
              <span className="hx-hint">Labels are kept with the batch. Do not use a public handle or a full phone number.</span></label>
          </div>
          <div><button type="submit" className="hx-press hx-pill" disabled={busy || !valid}>Review and make codes</button></div>
        </form>
      </section>

      {batch && (
        <section className="hx-stack" aria-labelledby="once-title">
          <h2 id="once-title" className="hx-h2">Codes (shown once)</h2>
          <div className="hx-warnbox">{batch.warning || "These codes are shown once. The CSV holds live coupons. Store it somewhere private. Anyone with a code can use the coupon."}</div>
          <ul className="hx-codes">
            {batch.codes.map((c) => <li key={c.code}><b>{c.code}</b><span>{c.label}</span></li>)}
          </ul>
          <div className="hx-row" style={{ justifyContent: "flex-start" }}>
            <button type="button" className="hx-press hx-pill small" onClick={download}>Download CSV</button>
            <button type="button" className="hx-press hx-pill quiet small" onClick={() => setBatch(null)}>I have saved them, clear the screen</button>
          </div>
        </section>
      )}

      <section className="hx-stack" aria-labelledby="lst-title">
        <h2 id="lst-title" className="hx-h2">Coupon batches</h2>
        {list && <DataTable rows={list.batches} empty="No batches yet." hide={["codes"]} />}
      </section>
      <section className="hx-stack" aria-labelledby="codes-title">
        <h2 id="codes-title" className="hx-h2">Coupon codes</h2>
        {list && (
          <DataTable rows={list.codes} empty="No codes yet."
            action={(row) => (row.id && !row.disabled && !row.redeemedAt ? (
              <button type="button" className="hx-press hx-pill quiet small" onClick={() => disable(String(row.id))}>Turn off</button>
            ) : null)} />
        )}
      </section>

      {confirm && (
        <ConfirmDialog
          title="Make these codes?"
          body={<p>{labels.length} codes for {plan === "plus" ? "Plus" : "Basic"}, {days} days each, {credits} AI credits each, usable until {new Date(redeemIso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST. Each code works once and for one account. The codes are shown once after this.</p>}
          confirmLabel="Make codes"
          busy={busy}
          onConfirm={create}
          onCancel={() => setConfirm(false)}
        />
      )}
    </div>
  );
}
