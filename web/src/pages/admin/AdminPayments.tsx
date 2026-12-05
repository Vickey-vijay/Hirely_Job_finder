import { useEffect, useState, type FormEvent } from "react";
import { api, ApiError, errorText, fmtDate, rupees } from "../../api";
import { ConfirmDialog, ErrorLine, useApp } from "../../components/app";

type Product = "basic" | "plus" | "pack";
type Method = "upi" | "bank" | "free";
type Lookup = Awaited<ReturnType<typeof api.admin.lookup>>;
type LedgerRow = Lookup["ledger"][number];

/** Plain words for the server's error codes. Anything else shows the server's own message. */
const ERR: Record<string, string> = {
  invalid_method: "Only UPI, bank or free can be granted. Cash is not allowed.",
  upi_reference_must_be_12_digits: "A UPI reference is 12 digits. Copy it from the bank or UPI app.",
  bank_reference_invalid: "Enter the bank reference exactly as the statement shows it.",
  duplicate_reference: "This reference was already used for another payment. Check before granting.",
  price_note_required: "The amount differs from the list price. Add a note that explains why.",
  india_only: "This account is outside India. Manual payment is for India only.",
  order_code_not_found: "No order has that code.",
  order_code_used: "That order code was already used.",
  order_product_mismatch: "That order code is for a different product.",
  auto_renewing_plan_active: "This account has an auto-renewing plan. Stop its renewal first.",
  pack_balance_limit: "This pack would take the balance over the limit.",
  days_out_of_range: "Days must be between 1 and 365.",
  free_must_be_zero: "A free grant must have an amount of 0.",
  confirmation_required: "The email you typed does not match. Type it again exactly.",
  user_not_found: "No account has that email.",
  already_revoked: "This grant was already revoked.",
  already_refunded: "This payment was already refunded.",
  refund_window_closed: "The 7-day refund window has closed for this payment.",
  credits_used: "AI credits were used, so this payment is not refundable.",
  free_is_not_refundable: "A free grant cannot be refunded.",
  reason_required: "Give a short reason.",
};
const fail = (e: unknown) => (e instanceof ApiError && ERR[e.code] ? ERR[e.code] : errorText(e));

const normRef = (s: string) => s.trim().toUpperCase().replace(/\s+/g, "");

/** Grant, revoke and refund. Every call is checked on the server against ADMIN_EMAILS and needs the typed email. */
export function AdminPayments() {
  const { toast } = useApp();
  const [email, setEmail] = useState("");
  const [product, setProduct] = useState<Product>("basic");
  const [days, setDays] = useState("30");
  const [method, setMethod] = useState<Method>("upi");
  const [reference, setReference] = useState("");
  const [orderCode, setOrderCode] = useState("");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [result, setResult] = useState("");
  const [pending, setPending] = useState(false); // confirm step
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [lookup, setLookup] = useState<Lookup | null>(null);
  const [action, setAction] = useState<{ kind: "revoke" | "refund"; row: LedgerRow } | null>(null);
  const [actionText, setActionText] = useState({ reason: "", reference: "", note: "", typed: "", sameAccount: false });
  const [summary, setSummary] = useState<Awaited<ReturnType<typeof api.admin.paymentSummary>> | null>(null);

  const target = email.trim().toLowerCase();
  const paise = method === "free" ? 0 : Math.round(Number(amount || 0) * 100);

  const loadSummary = () => { api.admin.paymentSummary().then(setSummary).catch((e) => setError(fail(e))); };
  useEffect(() => { loadSummary(); }, []);

  const find = async () => {
    if (!target.includes("@")) { setError("Enter the account email first."); return; }
    setBusy(true); setError("");
    try { setLookup(await api.admin.lookup(target)); }
    catch (e) { setLookup(null); setError(fail(e)); }
    finally { setBusy(false); }
  };

  const review = (e: FormEvent) => {
    e.preventDefault();
    setError(""); setResult("");
    if (!target.includes("@")) { setError("Enter the account email."); return; }
    if (method !== "free" && !normRef(reference)) { setError("A payment reference is required for UPI and bank."); return; }
    if (method !== "free" && (!amount || Number(amount) < 0)) { setError("Enter the amount received, in rupees."); return; }
    setTyped(""); setPending(true);
  };

  const grant = async () => {
    setBusy(true); setError("");
    try {
      const r = await api.admin.grant({
        email: target, confirmEmail: target, confirmed: true, method,
        ...(product === "pack" ? { pack: true as const } : { plan: product, days: Number(days) }),
        reference: method === "free" ? undefined : normRef(reference),
        orderCode: orderCode.trim().toUpperCase() || undefined,
        amountPaise: paise,
        note: note.trim() || undefined,
      });
      setPending(false);
      setResult(`Granted. Receipt ${r.receiptNumber}. ${r.pack ? `${r.credits} credits added.` : `${r.plan} until ${fmtDate(r.periodEnd)}.`}`);
      toast("Access granted and recorded");
      setReference(""); setOrderCode(""); setAmount(""); setNote("");
      if (lookup) await find();
      loadSummary();
    } catch (e) { setPending(false); setError(fail(e)); } finally { setBusy(false); }
  };

  const runAction = async () => {
    if (!action || !lookup) return;
    const addr = lookup.user.email;
    setBusy(true); setError("");
    try {
      if (action.kind === "revoke") {
        const r = await api.admin.revoke({ grantId: action.row.id, reason: actionText.reason.trim(), confirmEmail: addr, confirmed: true });
        setResult(`Access revoked. Receipt ${r.receiptNumber}.`);
      } else {
        const r = await api.admin.refund({ grantId: action.row.id, reference: normRef(actionText.reference), note: actionText.note.trim() || undefined, confirmEmail: addr, confirmed: true, sameAccount: true });
        setResult(`Refund recorded. Receipt ${r.receiptNumber}. Send the money back by ${fmtDate(r.refundDueBy)}.`);
      }
      setAction(null);
      await find();
      loadSummary();
    } catch (e) { setError(fail(e)); } finally { setBusy(false); }
  };

  const amountOk = method === "free" || (amount !== "" && Number(amount) >= 0);
  const typeOk = (want: string) => typed.trim().toLowerCase() === want.toLowerCase();

  return (
    <div className="hx-stack" style={{ gap: 22 }}>
      <section className="hx-stack" aria-labelledby="grant-title">
        <h2 id="grant-title" className="hx-h2">Grant access by hand</h2>
        <p className="hx-sub">Only after the money is in your bank or UPI app. Record the 12-digit UPI reference. Cash is not an option. Free grants are for named testers and launch reviewers.</p>
        <ErrorLine msg={error} />
        {result && <p className="hx-notice ok" role="status">{result}</p>}

        <form onSubmit={review} className="hx-card plain hx-stack" style={{ gap: 14 }}>
          <div className="hx-grid2">
            <label className="hx-field full" style={{ gridColumn: "1 / -1" }}><span>Account email</span>
              <div className="hx-row" style={{ flexWrap: "nowrap" }}>
                <input className="hx-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="off" />
                <button type="button" className="hx-press hx-pill quiet small" onClick={find} disabled={busy}>Look up</button>
              </div>
            </label>
            <label className="hx-field"><span>Product</span>
              <select className="hx-input" value={product} onChange={(e) => setProduct(e.target.value as Product)}>
                <option value="basic">Basic plan</option><option value="plus">Plus plan</option><option value="pack">AI credit pack</option>
              </select></label>
            <label className="hx-field"><span>Days</span>
              <input className="hx-input" type="number" min={1} max={365} value={days} onChange={(e) => setDays(e.target.value)} disabled={product === "pack"} /></label>
            <label className="hx-field"><span>Method</span>
              <select className="hx-input" value={method} onChange={(e) => setMethod(e.target.value as Method)}>
                <option value="upi">UPI</option><option value="bank">Bank transfer</option><option value="free">Free (no money)</option>
              </select></label>
            <label className="hx-field"><span>{method === "bank" ? "Bank reference" : "UPI reference (12 digits)"}</span>
              <input className="hx-input" value={reference} onChange={(e) => setReference(e.target.value)} disabled={method === "free"} required={method !== "free"} autoComplete="off" spellCheck={false} /></label>
            <label className="hx-field"><span>Order code (optional)</span>
              <input className="hx-input" value={orderCode} onChange={(e) => setOrderCode(e.target.value)} placeholder="GMD-XXXXXX" autoComplete="off" spellCheck={false} /></label>
            <label className="hx-field"><span>Amount received (rupees)</span>
              <input className="hx-input" type="number" min={0} step={1} inputMode="numeric" value={method === "free" ? "0" : amount} onChange={(e) => setAmount(e.target.value)} disabled={method === "free"} /></label>
            <label className="hx-field"><span>Note (needed if the amount is not the list price)</span>
              <input className="hx-input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} /></label>
          </div>
          <p className="hx-hint">Days apply from the current end date, if the account already has a plan. A grant never shortens a paid plan. Amount is {rupees(paise)}.</p>
          <div><button type="submit" className="hx-press hx-pill" disabled={busy || !target || !amountOk}>Review and confirm</button></div>
        </form>
      </section>

      {pending && (
        <ConfirmDialog
          title="Confirm this grant"
          body={<div className="hx-stack" style={{ gap: 10 }}>
            <p>Email: <b>{target}</b></p>
            <p>Product: <b>{product === "pack" ? "AI credit pack" : `${product === "basic" ? "Basic" : "Plus"}, ${days} days`}</b></p>
            <p>Amount: <b>{rupees(paise)}</b> by {method === "free" ? "free grant" : method.toUpperCase()}{reference ? `, reference ${normRef(reference)}` : ""}</p>
            <p>This is written to the payments ledger and cannot be edited. Type the email to confirm.</p>
            <label className="hx-field"><span>Type the account email</span>
              <input className="hx-input" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} /></label>
          </div>}
          confirmLabel="Grant access"
          busy={busy}
          onConfirm={() => { if (typeOk(target)) void grant(); else setError("The email does not match. Type it exactly."); }}
          onCancel={() => setPending(false)}
        />
      )}

      {lookup && (
        <section className="hx-stack" aria-labelledby="look-title">
          <h2 id="look-title" className="hx-h2">{lookup.user.name || lookup.user.email}</h2>
          <div className="hx-kv">
            <div><b>{lookup.liveSubscription ? lookup.liveSubscription.plan : "None"}</b><span>Live plan</span></div>
            <div><b>{lookup.liveSubscription?.periodEnd ? fmtDate(lookup.liveSubscription.periodEnd) : "-"}</b><span>Ends</span></div>
            <div><b>{lookup.aiCreditsLeft}</b><span>AI credits left</span></div>
            <div><b>{lookup.user.analyticsOff ? "Off" : "On"}</b><span>Feature records</span></div>
          </div>
          <div className="hx-scroll">
            <table className="hx-table">
              <thead><tr><th>Receipt</th><th>Date</th><th>Kind</th><th>Product</th><th>Method</th><th className="num">Amount</th><th>Reference</th><th>Action</th></tr></thead>
              <tbody>
                {lookup.ledger.length === 0 && <tr><td colSpan={8}>No ledger rows.</td></tr>}
                {lookup.ledger.map((row) => (
                  <tr key={row.id}>
                    <td>{row.receiptNumber}</td><td>{fmtDate(row.createdAt)}</td><td>{row.kind}</td><td>{row.product ?? "-"}</td><td>{row.method}</td>
                    <td className="num">{rupees(row.amountPaise)}</td><td>{row.reference ?? "-"}</td>
                    <td>
                      {row.kind === "grant" && (
                        <div className="hx-row" style={{ justifyContent: "flex-start", gap: 6 }}>
                          <button type="button" className="hx-press hx-pill quiet small" onClick={() => { setAction({ kind: "revoke", row }); setActionText({ reason: "", reference: "", note: "", typed: "", sameAccount: false }); }}>Revoke</button>
                          <button type="button" className="hx-press hx-pill quiet small" onClick={() => { setAction({ kind: "refund", row }); setActionText({ reason: "", reference: "", note: "", typed: "", sameAccount: false }); }}>Refund</button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {action && lookup && (
        <div className="hx-scrim" role="presentation" onClick={(e) => { if (e.target === e.currentTarget && !busy) setAction(null); }}>
          <div className="hx-dialog wide" role="dialog" aria-modal="true" aria-labelledby="act-title">
            <h2 id="act-title" className="hx-h2">{action.kind === "revoke" ? "Revoke this access" : "Record a refund"}</h2>
            <p className="hx-sub">Receipt {action.row.receiptNumber}, {rupees(action.row.amountPaise)}, {action.row.product ?? "grant"} for {lookup.user.email}.</p>
            {action.kind === "revoke" ? (
              <label className="hx-field"><span>Reason (kept in the audit log)</span>
                <input className="hx-input" value={actionText.reason} onChange={(e) => setActionText({ ...actionText, reason: e.target.value })} maxLength={300} /></label>
            ) : (
              <>
                <div className="hx-warnbox">Refund only if the person has used no AI credits and asked within 7 days. Send the money to the same UPI ID or account, within 7 working days. Record it after you have sent it. Revoking alone is not a refund.</div>
                <label className="hx-field"><span>Refund payment reference</span>
                  <input className="hx-input" value={actionText.reference} onChange={(e) => setActionText({ ...actionText, reference: e.target.value })} autoComplete="off" spellCheck={false} /></label>
                <label className="hx-field"><span>Note (optional)</span>
                  <input className="hx-input" value={actionText.note} onChange={(e) => setActionText({ ...actionText, note: e.target.value })} maxLength={300} /></label>
                <label className="hx-check"><input type="checkbox" checked={actionText.sameAccount} onChange={(e) => setActionText({ ...actionText, sameAccount: e.target.checked })} />
                  <span>I sent the refund to the same UPI ID or bank account that paid.</span></label>
              </>
            )}
            <label className="hx-field"><span>Type the account email to confirm</span>
              <input className="hx-input" value={actionText.typed} onChange={(e) => setActionText({ ...actionText, typed: e.target.value })} autoComplete="off" spellCheck={false} /></label>
            <ErrorLine msg={error} />
            <div className="hx-row" style={{ justifyContent: "flex-end" }}>
              <button type="button" className="hx-press hx-pill quiet small" onClick={() => setAction(null)} disabled={busy}>Keep it</button>
              <button type="button" className={`hx-press hx-pill small ${action.kind === "revoke" ? "danger" : ""}`} disabled={busy || actionText.typed.trim().toLowerCase() !== lookup.user.email.toLowerCase()
                || (action.kind === "revoke" ? actionText.reason.trim().length < 3 : !actionText.sameAccount || normRef(actionText.reference).length < 6)}
                onClick={runAction}>
                {busy ? <span className="hx-spin" aria-hidden /> : null} {action.kind === "revoke" ? "Revoke access" : "Record refund"}
              </button>
            </div>
          </div>
        </div>
      )}

      <section className="hx-stack" aria-labelledby="sum-title">
        <div className="hx-row">
          <h2 id="sum-title" className="hx-h2">Monthly totals (IST)</h2>
          <a className="hx-press hx-pill quiet small" href={api.admin.ledgerCsvUrl} download>Download ledger CSV</a>
        </div>
        <p className="hx-hint">Totals only. Reconcile each month against your bank statement. {summary?.note ?? ""}</p>
        {summary && (
          <div className="hx-scroll">
            <table className="hx-table">
              <thead><tr><th>Month</th><th className="num">Payments</th><th className="num">Net</th><th className="num">Refunds</th></tr></thead>
              <tbody>
                {summary.months.length === 0 && <tr><td colSpan={4}>No payments yet.</td></tr>}
                {summary.months.map((m) => (
                  <tr key={m.month}><td>{m.month}</td><td className="num">{m.payments}</td><td className="num">{rupees(Number(m.netPaise))}</td><td className="num">{m.refunds}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
