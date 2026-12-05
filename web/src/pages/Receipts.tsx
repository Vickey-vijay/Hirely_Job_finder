import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, errorText, fmtDate, rupees, type Receipt } from "../api";
import { AppFrame, ErrorLine, Loading } from "../components/app";

const METHOD: Record<string, string> = { upi: "UPI", bank: "Bank transfer", free: "Free coupon" };

/** Your receipts, newest first. Each receipt opens on its own page. */
export function ReceiptList() {
  const [rows, setRows] = useState<{ id: string; receiptNumber: number; createdAt: string; product: string; method: string; amountPaise: number }[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { api.launch.receipts().then((r) => setRows(r.receipts)).catch((e) => setError(errorText(e))); }, []);

  return (
    <AppFrame labelledBy="rc-title">
        <div className="page-head">
          <h1 id="rc-title">Receipts</h1>
          <p><Link className="hx-link" to="/plans">Back to plans</Link></p>
        </div>
        <ErrorLine msg={error} />
        {!rows && !error && <Loading label="Loading receipts" />}
        {rows && rows.length === 0 && <p className="hx-empty">No receipts yet. A receipt appears here once a payment is switched on.</p>}
        {rows && rows.length > 0 && (
          <ul className="rows">
            {rows.map((r) => (
              <li key={r.id}>
                <Link to={`/receipts/${encodeURIComponent(r.id)}`} className="item" data-t="receipt-open">
                  <span><b>Receipt {r.receiptNumber}</b></span>
                  <span className="hx-sub">{fmtDate(r.createdAt)} · {METHOD[r.method] ?? r.method} · {r.product}</span>
                  <span className="end">{rupees(r.amountPaise)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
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
    <AppFrame labelledBy="rv-title">
        <div className="page-head">
          <h1 id="rv-title">{r ? `Receipt ${r.receiptNumber}` : "Receipt"}</h1>
          <p className="no-print"><Link className="hx-link" to="/receipts">All receipts</Link></p>
        </div>
        <ErrorLine msg={error} />
        {!r && !error && <Loading label="Loading the receipt" />}
        {r && (
          <article className="hx-stack">
            <p className="hx-sub">{r.title}</p>
            <div className="hx-dl">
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
            <div className="no-print"><button type="button" className="hx-pill" onClick={() => window.print()} data-t="receipt-print">Print or save as PDF</button></div>
          </article>
        )}
    </AppFrame>
  );
}
