import { Component, useEffect, useState, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { ArrowSquareOut, ChatTeardropText, Copy, Ticket, WhatsappLogo } from "@phosphor-icons/react";
import { api, errorText, FEEDBACK_CATEGORIES, fmtDate, rupees, type FeedbackCategory, type ManualOrder, type ManualPayStatus, type PublicConfig } from "../api";
import { useAccount } from "../account";
import { useApp } from "./app";
import { reportBoundary, routeName, track } from "../telemetry";

/* ---------- Copy helper ---------- */

function CopyBox({ value, label }: { value: string; label: string }) {
  const { toast } = useApp();
  const copy = async () => {
    try { await navigator.clipboard.writeText(value); toast(`${label} copied`); }
    catch { toast(`Select the text and copy it by hand`); }
  };
  return (
    <div className="hx-copy">
      <span className="hx-mono-code" aria-label={label}>{value}</span>
      <button type="button" className="hx-press hx-pill quiet small" onClick={copy} aria-label={`Copy ${label}`}><Copy size={16} aria-hidden /> Copy</button>
    </div>
  );
}

/* ---------- "Tell us what was hard": a button in the rail and on Home, and a short form ---------- */

export function FeedbackButton({ className = "hx-tellus", label = "Tell us what was hard" }: { className?: string; label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={`hx-press ${className}`} onClick={() => setOpen(true)} aria-haspopup="dialog">
        <ChatTeardropText size={18} weight="fill" aria-hidden /> {label}
      </button>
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
  const page = routeName(location.pathname); // attached automatically; the person does not type it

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
    <div className="hx-scrim" role="presentation" onClick={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className="hx-dialog wide" role="dialog" aria-modal="true" aria-labelledby="fb-title">
        <h2 id="fb-title" className="hx-h2">Tell us what was hard</h2>
        <p className="hx-sub">A few words is enough. We read every one. The page you are on is sent with it.</p>
        <div>
          <span className="hx-label" id="fb-cat-label">What kind of problem?</span>
          <div className="hx-chips" role="radiogroup" aria-labelledby="fb-cat-label" style={{ marginTop: 8 }}>
            {FEEDBACK_CATEGORIES.map((c) => (
              <button key={c.value} type="button" role="radio" aria-checked={category === c.value} aria-pressed={category === c.value} className="hx-press hx-chip"
                onClick={() => setCategory(c.value)}>{c.label}</button>
            ))}
          </div>
        </div>
        <div>
          <span className="hx-label" id="fb-rating-label">Rating (optional)</span>
          <div className="hx-stars" role="group" aria-labelledby="fb-rating-label" style={{ marginTop: 8 }}>
            {[1, 2, 3, 4, 5].map((n) => (
              <button key={n} type="button" className="hx-press hx-star" aria-pressed={rating === n} aria-label={`${n} out of 5`} onClick={() => setRating(rating === n ? 0 : n)}>{n}</button>
            ))}
          </div>
        </div>
        <label className="hx-field">
          <span>What happened? (optional if you gave a rating)</span>
          <textarea className="hx-input hx-textarea" maxLength={1000} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="For example: I could not find where to add a coupon" />
          <span className="hx-hint">{comment.length}/1000. Do not write phone numbers, addresses or other people's details.</span>
        </label>
        <label className="hx-check">
          <input type="checkbox" checked={quote} onChange={(e) => setQuote(e.target.checked)} />
          <span>You may quote my comment publicly. Leave this off to keep it private.{freeAccess ? " If you quote it, we will say you received free access." : ""}</span>
        </label>
        <ErrorLineInline msg={error} />
        <div className="hx-row" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="hx-press hx-pill quiet small" onClick={onClose} disabled={busy}>Not now</button>
          <button type="button" className={`hx-press hx-pill small ${busy ? "is-busy" : ""}`} onClick={send} disabled={busy || !canSend}>
            {busy ? <span className="hx-spin" aria-hidden /> : null} Send
          </button>
        </div>
      </div>
    </div>
  );
}

function ErrorLineInline({ msg }: { msg: string }) {
  return msg ? <p className="hx-error" role="alert">{msg}</p> : null;
}

/* ---------- Pay by WhatsApp and UPI (India only, hidden once card checkout is live) ---------- */

export function ManualPayPanel({ config, live }: { config: PublicConfig; live: boolean }) {
  const { toast, say } = useApp();
  const [status, setStatus] = useState<ManualPayStatus | null>(null);
  const [product, setProduct] = useState<"basic" | "plus" | "pack">("basic");
  const [order, setOrder] = useState<ManualOrder | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!config.manualPay?.enabled) return;
    api.launch.manualPayStatus().then(setStatus).catch(() => setStatus({ enabled: false, eligible: false, reason: "not_available" }));
  }, [config.manualPay?.enabled]);

  if (!config.manualPay?.enabled || !status || !status.enabled) return null;

  if (!status.eligible) {
    return (
      <section className="hx-stack" aria-labelledby="wa-title">
        <h2 id="wa-title" className="hx-h2">Pay by WhatsApp and UPI</h2>
        <p className="hx-notice">Pay by WhatsApp and UPI is for people in India. Card payment will be available for you when it opens.</p>
      </section>
    );
  }

  const make = async () => {
    setBusy(true); setError("");
    try {
      setOrder(await api.launch.manualOrder(product));
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };

  const productName = product === "basic" ? "Basic" : product === "plus" ? "Plus" : config.creditPack.name;

  return (
    <section className="hx-stack hx-manual" aria-labelledby="wa-title">
      <div>
        <h2 id="wa-title" className="hx-h2">Pay by WhatsApp and UPI</h2>
        <p className="hx-sub">A manual plan. It does not renew by itself, and we switch it on by hand after we see your payment. Nothing is pre-ticked and nothing is charged again automatically.</p>
      </div>

      <div className="hx-card plain hx-stack" style={{ gap: 12 }}>
        <span className="hx-label">What are you paying for?</span>
        <div className="hx-seg wrap" role="radiogroup" aria-label="What you are paying for">
          {(["basic", "plus", "pack"] as const).map((p) => (
            <button key={p} type="button" role="radio" aria-checked={product === p} aria-pressed={product === p} className="hx-press"
              disabled={p === "pack" && !live} onClick={() => { setProduct(p); setOrder(null); }}>
              {p === "basic" ? "Basic" : p === "plus" ? "Plus" : "AI pack"}
            </button>
          ))}
        </div>
        {product === "pack" && !live && <p className="hx-hint">The AI pack needs an active plan first.</p>}
        <p className="hx-hint">{product === "pack" ? `${config.creditPack.name}: ${rupees(config.creditPack.pricePaise)}, one time.` : `${productName}: ${rupees(config.plans.find((p) => p.id === product)?.pricePaise ?? 0)} for one month, no extra charges.`}</p>
        <ErrorLineInline msg={error} />
        <div>
          <button type="button" className={`hx-press hx-pill ${busy ? "is-busy" : ""}`} onClick={make} disabled={busy || (product === "pack" && !live)}>
            {busy ? <span className="hx-spin" aria-hidden /> : null} Get my payment code
          </button>
        </div>
      </div>

      {order && (
        <div className="hx-card plain hx-stack" style={{ gap: 14 }} aria-live="polite">
          <div className="hx-grid2">
            <div className="full">
              <span className="hx-label">Your order code</span>
              <CopyBox value={order.code} label="order code" />
              <p className="hx-hint">Put this code in the payment note and in your WhatsApp message. It matches your payment to your account.</p>
            </div>
            <div className="full">
              <span className="hx-label">Pay {order.priceText} to this UPI ID</span>
              <CopyBox value={order.upiId} label="UPI ID" />
              <p className="hx-hint">Paid to: {order.paidTo}. Payment note: {order.upiNote}</p>
            </div>
          </div>
          <ol className="hx-steps-inline">
            <li>1. Pay {order.priceText} with UPI to the ID above. Use the order code as the note.</li>
            <li>2. Send the WhatsApp message below with your order code and the UPI reference.</li>
            <li>3. {order.afterPayment}</li>
          </ol>
          <div>
            <a className="hx-press hx-pill" href={order.whatsappUrl} target="_blank" rel="noopener noreferrer"
              onClick={() => { track("whatsapp_pay_click", { plan: order.product }); say("happy", "Send the message and I will switch it on."); }}>
              <WhatsappLogo size={18} weight="fill" aria-hidden /> Open WhatsApp <ArrowSquareOut size={14} aria-hidden />
            </a>
          </div>
          <div className="hx-notice">
            <b>Refund rule.</b> {order.refundText || config.manualPay.refundPolicy}
          </div>
          <p className="hx-hint">
            Seller: {order.seller.name}, {order.seller.address}. Contact: {order.seller.contactEmail}. Grievance officer: {order.seller.grievanceName}. Price: {order.priceText}, no extra charges.
          </p>
          <button type="button" className="hx-press hx-pill quiet small" onClick={() => { setOrder(null); toast("Payment code cleared"); }}>Done</button>
        </div>
      )}
    </section>
  );
}

/* ---------- Coupon: "Have a coupon?" on Plans, and on Home when there is no plan ---------- */

export function CouponBox({ id = "coupon" }: { id?: string }) {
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
    <section id={id} className="hx-stack" aria-labelledby="coupon-title">
      <h2 id="coupon-title" className="hx-h2"><Ticket size={18} weight="fill" aria-hidden /> Have a coupon?</h2>
      <p className="hx-sub">A coupon gives you free Plus access for 30 days. We never ask for a card, it never renews, and it does not shorten a plan you already pay for.</p>
      <div className="hx-card plain hx-stack" style={{ gap: 12 }}>
        <label className="hx-field">
          <span>Coupon code</span>
          <input className="hx-input hx-lic-input" value={code} onChange={(e) => setCode(e.target.value)} maxLength={24} autoComplete="off" spellCheck={false}
            placeholder="XXXX-XXXX-XXXX-XXXX" aria-invalid={!!error} />
        </label>
        <ErrorLineInline msg={error} />
        {done && <p className="hx-notice ok" role="status">{done}</p>}
        <div>
          <button type="button" className={`hx-press hx-pill small ${busy ? "is-busy" : ""}`} onClick={redeem} disabled={busy || code.trim().length < 8}>
            {busy ? <span className="hx-spin" aria-hidden /> : null} Use coupon
          </button>
        </div>
      </div>
    </section>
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
      <div className="hx hx-public">
        <div className="hx-site" style={{ paddingTop: 40 }}>
          <div className="hx-sheet">
            <h1 className="hx-h1">Something went wrong on this page</h1>
            <p className="hx-sub">We have been told. Reload the page. If it happens again, use Feedback or email support.</p>
            <div><button type="button" className="hx-press hx-pill" onClick={() => window.location.reload()}>Reload</button></div>
          </div>
        </div>
      </div>
    );
  }
}
