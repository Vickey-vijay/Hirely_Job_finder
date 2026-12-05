import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, errorText, fmtDate, rupees, type Receipt } from "../api";
import { AppFrame, ErrorLine, Loading } from "../components/app";

const METHOD: Record<string, string> = { upi: "UPI", bank: "Bank transfer", free: "Free launch licence" };

/** Your receipts, newest first. Each receipt opens on its own page. */
export function ReceiptList() {
  const [rows, setRows] = useState<{ id: string; receiptNumber: number; createdAt: string; product: string; method: string; amountPaise: number }[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { api.launch.receipts().then((r) => setRows(r.receipts)).catch((e) => setError(errorText(e))); }, []);

  return (
    <AppFrame variant="wide">
      <main className="hx-main" aria-labelledby="rc-title">
        <header>
          <h1 id="rc-title" className="hx-h1">Receipts</h1>
          <Link className="hx-press hx-pill quiet small" to="/plans">Back to plans</Link>
        </header>
        <ErrorLine msg={error} />
        {!rows && !error && <Loading label="Loading receipts" />}
        {rows && rows.length === 0 && <p className="hx-empty">No receipts yet. A receipt appears here once a payment is switched on.</p>}
        {rows && rows.length > 0 && (
          <div className="hx-card plain hx-stack" style={{ gap: 0, padding: "4px 16px" }}>
            {rows.map((r) => (
              <Link key={r.id} to={`/receipts/${encodeURIComponent(r.id)}`} className="hx-switch hx-press" style={{ textDecoration: "none" }}>
                <div className="txt">
                  <b>Receipt {r.receiptNumber}</b>
                  <span className="hx-hint">{fmtDate(r.createdAt)} &middot; {METHOD[r.method] ?? r.method} &middot; {r.product}</span>
                </div>
                <span className="hx-badge">{rupees(r.amountPaise)}</span>
              </Link>
            ))}
          </div>
        )}
      </main>
    </AppFrame>
  );
}

/** One receipt. Shows the seller, the item, the amount, the method, the reference and the refund rule. */
export function ReceiptView() {
  const { id = "" } = useParams();
  const [r, setR] = useState<Receipt | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { api.launch.receipt(id).then((x) => setR(x.receipt)).catch((e) => setError(errorText(e))); }, [id]);

  return (
    <AppFrame variant="wide">
      <main className="hx-main" aria-labelledby="rv-title">
        <header>
          <h1 id="rv-title" className="hx-h1">{r ? `Receipt ${r.receiptNumber}` : "Receipt"}</h1>
          <div className="hx-row" style={{ justifyContent: "flex-end" }}>
            {r && <button type="button" className="hx-press hx-pill quiet small" onClick={() => window.print()}>Print</button>}
            <Link className="hx-press hx-pill quiet small" to="/receipts">All receipts</Link>
          </div>
        </header>
        <ErrorLine msg={error} />
        {!r && !error && <Loading label="Loading the receipt" />}
        {r && (
          <article className="hx-card plain hx-stack" style={{ gap: 16 }}>
            <p className="hx-sub">{r.title}</p>
            <div className="hx-dl" style={{ padding: "4px 18px" }}>
              <div><span>Receipt number</span><span>{r.receiptNumber}</span></div>
              <div><span>Date (IST)</span><span>{r.issuedAtIst}</span></div>
              <div><span>Account email</span><span>{r.accountEmail ?? "Removed at account deletion"}</span></div>
              <div><span>Item</span><span>{r.item}</span></div>
              <div><span>Amount</span><span>{r.amount}</span></div>
              <div><span>Method</span><span>{METHOD[r.method] ?? r.method}</span></div>
              <div><span>Reference</span><span>{r.reference ?? "None"}</span></div>
              <div><span>Paid to</span><span>{r.paidTo}</span></div>
              {r.plan && <div><span>Plan</span><span>{r.plan}</span></div>}
              {r.periodEnd && <div><span>Access ends</span><span>{fmtDate(r.periodEnd)}</span></div>}
              <div><span>Status</span><span>{r.refunded ? `Refunded${r.refundedOn ? ` on ${fmtDate(r.refundedOn)}` : ""}` : "Paid, not refunded"}</span></div>
            </div>
            <div className="hx-notice"><b>Refund rule.</b> {r.refundPolicy}</div>
            <div className="hx-hint">
              Seller: {r.seller.name}, {r.seller.address}. Email: {r.seller.contactEmail}. Grievance officer: {r.seller.grievanceName}.
            </div>
          </article>
        )}
      </main>
    </AppFrame>
  );
}
