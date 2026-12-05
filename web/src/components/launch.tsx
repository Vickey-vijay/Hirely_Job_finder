import { Component, useEffect, useState, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { api, errorText, FEEDBACK_CATEGORIES, fmtDate, rupees, type FeedbackCategory, type ManualOrder, type ManualPayStatus, type PublicConfig } from "../api";
import { useAccount } from "../account";
import { Dialog, ErrorLine, useApp } from "./app";
import { pageName, reportBoundary, track } from "../telemetry";

/* ---------- Copy helper ---------- */

function CopyBox({ value, label }: { value: string; label: string }) {
  const { toast } = useApp();
  const copy = async () => {
    try { await navigator.clipboard.writeText(value); toast(`${label} copied`); }
    catch { toast("Select the text and copy it by hand"); }
  };
  return (
    <div className="hx-copy">
      <span className="hx-mono-code" aria-label={label}>{value}</span>
      <button type="button" className="hx-pill quiet small" onClick={copy} aria-label={`Copy ${label}`}>Copy</button>
    </div>
  );
}

/* ---------- "Tell us what was hard": a button and a short form ---------- */

export function FeedbackButton({ className = "hx-link", label = "Tell us what was hard" }: { className?: string; label?: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)} aria-haspopup="dialog" data-t="feedback-open">{label}</button>
      {open && <FeedbackDialog onClose={() => setOpen(false)} />}
    </>
  );
}

export function FeedbackDialog({ onClose }: { onClose: () => void }) {
  const { toast } = useApp();
  const { account } = useAccount();
  const location = useLocation();
  const [category, setCategory] = useState<FeedbackCategory | "">("");
  const [rating, setRating] = useState(0); // optional
  const [comment, setComment] = useState("");
  const [quote, setQuote] = useState(false); // never pre-ticked: quoting is a separate, optional choice
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const page = pageName(location.pathname); // attached automatically; the person does not type it

  const canSend = !!category && (rating > 0 || comment.trim().length > 0);

  const send = async () => {
    if (!category) { setError("Pick what kind of problem it was first."); return; }
    if (!canSend) { setError("Add a rating or a few words so we know what happened."); return; }
    setBusy(true); setError("");
    try {
      await api.launch.sendFeedback({ category, rating: rating || undefined, comment: comment.trim() || undefined, page, consentQuote: quote });
      toast("Thank you. We read every one.");
      onClose();
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };

  const freeAccess = !!account?.subscription && account.subscription.provider === "launch";

  return (
    <Dialog labelledBy="fb-title" wide onClose={() => { if (!busy) onClose(); }}>
      <h2 id="fb-title">Tell us what was hard</h2>
      <p className="hx-sub">A few words is enough. The page you are on is sent with it.</p>
      <div className="hx-field">
        <span id="fb-cat-label">What kind of problem?</span>
        <div className="hx-chips" role="radiogroup" aria-labelledby="fb-cat-label">
          {FEEDBACK_CATEGORIES.map((c) => (
            <button key={c.value} type="button" role="radio" aria-checked={category === c.value} aria-pressed={category === c.value} className="hx-chip"
              onClick={() => setCategory(c.value)}>{c.label}</button>
          ))}
        </div>
      </div>
      <label className="hx-field">
        <span>What happened?</span>
        <textarea className="hx-input hx-textarea" maxLength={1000} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="For example: I could not find where to add a coupon" />
        <span className="hx-hint">Do not write phone numbers, addresses or other people's details.</span>
      </label>
      <div className="hx-field">
        <span id="fb-rating-label">Rating, from 1 to 5 (optional)</span>
        <div className="hx-chips" role="group" aria-labelledby="fb-rating-label">
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} type="button" className="hx-chip" aria-pressed={rating === n} aria-label={`${n} out of 5`} onClick={() => setRating(rating === n ? 0 : n)}>{n}</button>
          ))}
        </div>
      </div>
      <label className="hx-check">
        <input type="checkbox" checked={quote} onChange={(e) => setQuote(e.target.checked)} />
        <span>You may quote my comment publicly. Leave this off to keep it private.{freeAccess ? " If you quote it, we will say you received free access." : ""}</span>
      </label>
      <ErrorLine msg={error} />
      <div className="hx-row end">
        <button type="button" className="hx-pill quiet small" onClick={onClose} disabled={busy}>Cancel</button>
        <button type="button" className="hx-pill small" onClick={send} disabled={busy || !canSend} data-t="feedback-send">
          {busy ? <span className="hx-spin" aria-hidden /> : null} Send
        </button>
      </div>
    </Dialog>
  );
}

/* ---------- Pay by WhatsApp and UPI (India only, hidden once card checkout is live) ---------- */

/** The panel's contents. The caller decides whether to show it (config.manualPay.enabled). */
export function ManualPayPanel({ config, live }: { config: PublicConfig; live: boolean }) {
  const { toast } = useApp();
  const [status, setStatus] = useState<ManualPayStatus | null>(null);
  const [product, setProduct] = useState<"basic" | "plus" | "pack">("basic");
  const [order, setOrder] = useState<ManualOrder | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!config.manualPay?.enabled) return;
    api.launch.manualPayStatus().then(setStatus).catch(() => setStatus({ enabled: false, eligible: false, reason: "not_available" }));
  }, [config.manualPay?.enabled]);

  if (!config.manualPay?.enabled || !status) return null;
  if (!status.enabled) return <p className="hx-sub">This is not available right now.</p>;
  if (!status.eligible) return <p className="hx-notice">Pay by WhatsApp and UPI is for people in India. Card payment will be available for you when it opens.</p>;

  const make = async () => {
    setBusy(true); setError("");
    try { setOrder(await api.launch.manualOrder(product)); } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };

  const productName = product === "basic" ? "Basic" : product === "plus" ? "Plus" : config.creditPack.name;

  return (
    <div className="hx-stack">
      <p className="hx-sub">This does not renew by itself. We switch it on by hand after we see your payment.</p>
      <div className="hx-field">
        <span>What are you paying for?</span>
        <div className="hx-chips" role="radiogroup" aria-label="What you are paying for">
          {(["basic", "plus", "pack"] as const).map((p) => (
            <button key={p} type="button" role="radio" aria-checked={product === p} aria-pressed={product === p} className="hx-chip"
              disabled={p === "pack" && !live} onClick={() => { setProduct(p); setOrder(null); }}>
              {p === "basic" ? "Basic" : p === "plus" ? "Plus" : "AI pack"}
            </button>
          ))}
        </div>
      </div>
      <p className="hx-hint">
        {product === "pack" ? `${config.creditPack.name}: ${rupees(config.creditPack.pricePaise)}, one time.` : `${productName}: ${rupees(config.plans.find((p) => p.id === product)?.pricePaise ?? 0)} for one month, no extra charges.`}
        {!live && " The AI pack needs an active plan first."}
      </p>
      <ErrorLine msg={error} />
      <div>
        <button type="button" className="hx-pill quiet" onClick={make} disabled={busy || (product === "pack" && !live)} data-t="pay-upi-code">
          {busy ? <span className="hx-spin" aria-hidden /> : null} Get my payment code
        </button>
      </div>

      {order && (
        <div className="hx-stack" aria-live="polite">
          <div className="hx-field">
            <span>Your order code</span>
            <CopyBox value={order.code} label="order code" />
          </div>
          <div className="hx-field">
            <span>UPI ID to pay. Amount: {order.priceText}.</span>
            <CopyBox value={order.upiId} label="UPI ID" />
            <span className="hx-hint">Paid to: {order.paidTo}. Payment note: {order.upiNote}</span>
          </div>
          <ol className="numbered">
            <li>Pay {order.priceText} with UPI to the ID above. Use the order code as the note.</li>
            <li>Send the WhatsApp message below with your order code and the UPI reference.</li>
            <li>{order.afterPayment}</li>
          </ol>
          <div className="hx-row">
            <a className="hx-pill" href={order.whatsappUrl} target="_blank" rel="noopener noreferrer" data-t="pay-upi-whatsapp"
              onClick={() => track("whatsapp_pay_click", { plan: order.product })}>Open WhatsApp</a>
            <button type="button" className="hx-pill quiet" onClick={() => { setOrder(null); toast("Payment code cleared"); }}>Done</button>
          </div>
          <p className="hx-notice"><b>Refund rule.</b> {order.refundText || config.manualPay.refundPolicy}</p>
          <p className="hx-hint">
            Seller: {order.seller.name}, {order.seller.address}. Contact: {order.seller.contactEmail}. Grievance officer: {order.seller.grievanceName}. Price: {order.priceText}, no extra charges.
          </p>
        </div>
      )}
    </div>
  );
}

/* ---------- Coupon ---------- */

export function CouponBox() {
  const { toast } = useApp();
  const { refresh } = useAccount();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  const redeem = async () => {
    setBusy(true); setError(""); setDone("");
    try {
      const r = await api.launch.redeemLicence(code.trim().toUpperCase());
      setDone(r.endsAt ? `Free coupon access, ends ${fmtDate(r.endsAt)}.` : "Free coupon access added.");
      setCode("");
      await refresh();
      toast("Coupon added");
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };

  return (
    <form className="hx-stack" onSubmit={(e) => { e.preventDefault(); void redeem(); }}>
      <p className="hx-sub">A coupon gives you free Plus access for 30 days. No card, it never renews, and it does not shorten a plan you already pay for.</p>
      <label className="hx-field">
        <span>Coupon code</span>
        <input className="hx-input hx-mono-code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={24} autoComplete="off" spellCheck={false}
          placeholder="XXXX-XXXX-XXXX-XXXX" aria-invalid={!!error} />
      </label>
      <ErrorLine msg={error} />
      {done && <p className="hx-notice ok" role="status">{done}</p>}
      <div>
        <button type="submit" className="hx-pill quiet" disabled={busy || code.trim().length < 8} data-t="coupon-use">
          {busy ? <span className="hx-spin" aria-hidden /> : null} Use coupon
        </button>
      </div>
    </form>
  );
}

/* ---------- Error boundary: a plain message, and the error is reported without personal data ---------- */

export class AppBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(err: unknown) { reportBoundary(err); }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="hx-main">
        <h1>Something went wrong on this page</h1>
        <p className="hx-sub">We have been told. Reload the page. If it happens again, email support.</p>
        <div><button type="button" className="hx-pill" onClick={() => window.location.reload()}>Reload</button></div>
      </main>
    );
  }
}
