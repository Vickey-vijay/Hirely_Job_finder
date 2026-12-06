import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { api, errorText, fmtDate, loadRazorpay, rupees, type PlanId, type Subscription } from "../api";
import { useAccount } from "../account";
import { useAuth } from "../auth";
import { AppFrame, ConfirmDialog, CreditsLine, ErrorLine, Loading, More, useApp } from "../components/app";
import { PackFacts, PlanCards, supportAddress } from "../components/public";
import { BillingFacts } from "./Pricing";
import { CouponBox, ManualPayPanel } from "../components/launch";

const RANK: Record<PlanId, number> = { basic: 0, plus: 1 };
const TEST = "Test payment, no money";

/** Plans and payment. Money only moves through Razorpay; in test mode (testPayments) nothing is charged. */
export default function Plans() {
  const { config, account, refresh } = useAccount();
  const { user } = useAuth();
  const { toast, refreshCredits, credits } = useApp();
  const [billing, setBilling] = useState<Awaited<ReturnType<typeof api.billing>> | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [askCancel, setAskCancel] = useState(false);
  const location = useLocation();

  // "Have a coupon?" is linked from Home as /plans#coupon. The plans load after the page, so scroll once they are here.
  useEffect(() => {
    if (location.hash === "#coupon" && account) document.getElementById("coupon")?.scrollIntoView({ block: "start" });
  }, [account, location.hash]);

  const load = async () => {
    try { setBilling(await api.billing()); } catch (e) { setError(errorText(e)); }
  };
  useEffect(() => { void load(); }, []);

  if (!config || !account) return <AppFrame><Loading label="Loading plans" /></AppFrame>;

  const testMode = account.testPayments;
  const off = config.billingMode === "off" && !testMode;
  const sub: Subscription | null = account.subscription;
  const live = !!sub;
  const current: PlanId | null = sub ? sub.plan : null;
  const payLabel = testMode ? ` (${TEST})` : "";

  /** Opens Razorpay (or completes a test payment) and confirms with the server. */
  const finish = async (kind: "plan" | "pack", resp: Record<string, string>) => {
    if (kind === "plan") await api.confirmPlan(resp);
    else await api.confirmPack(resp);
    await refresh();
    await refreshCredits();
    await load();
  };

  const buyPlan = async (plan: PlanId) => {
    setBusy(plan); setError(""); setNotice("");
    let opened = false;
    try {
      const co = await api.checkout(plan);
      if (co.mode === "mock") {
        await api.confirmPlan({ ref: co.ref! });
        await refresh(); await load();
        setNotice(`${TEST}. Your ${co.planName} plan is active.`);
        return;
      }
      await loadRazorpay();
      const rz = new window.Razorpay!({
        key: co.keyId,
        ...(co.mode === "subscription" ? { subscription_id: co.subscriptionId } : { order_id: co.orderId, amount: co.amountPaise, currency: "INR" }),
        name: config.business.name || "Get Me Deployed",
        description: `${co.planName} plan, ${rupees(co.amountPaise)} a month`,
        prefill: co.prefill,
        theme: { color: "#1d6a46" },
        modal: { ondismiss: () => { setBusy(null); toast("Payment cancelled. Nothing was charged."); } },
        handler: (r: Record<string, string>) => {
          finish("plan", r).then(() => setNotice(`Your ${co.planName} plan is active.`))
            .catch((e) => setError(errorText(e))).finally(() => setBusy(null));
        },
      });
      opened = true;
      rz.open();
    } catch (e) {
      setError(errorText(e));
    } finally {
      if (!opened) setBusy(null);
    }
  };

  const buyPack = async () => {
    setBusy("pack"); setError(""); setNotice("");
    let opened = false;
    try {
      const co = await api.packCheckout();
      if (co.mode === "mock") {
        await api.confirmPack({ ref: co.ref! });
        await refreshCredits(); await refresh();
        setNotice(`${TEST}. ${co.credits} AI credits added. They last 90 days.`);
        return;
      }
      await loadRazorpay();
      const rz = new window.Razorpay!({
        key: co.keyId,
        order_id: co.orderId,
        amount: co.amountPaise,
        currency: "INR",
        name: config.business.name || "Get Me Deployed",
        description: `${config.creditPack.name}, ${rupees(co.amountPaise)} one time`,
        theme: { color: "#1d6a46" },
        modal: { ondismiss: () => { setBusy(null); toast("Payment cancelled. Nothing was charged."); } },
        handler: (r: Record<string, string>) => {
          finish("pack", r).then(() => setNotice(`${co.credits} AI credits added. They last 90 days.`))
            .catch((e) => setError(errorText(e))).finally(() => setBusy(null));
        },
      });
      opened = true;
      rz.open();
    } catch (e) {
      setError(errorText(e));
    } finally {
      if (!opened) setBusy(null);
    }
  };

  const stopRenewal = async () => {
    setBusy("cancel"); setError("");
    try {
      await api.cancelRenewal();
      await refresh(); await load();
      setAskCancel(false);
      toast("Renewal is off. You keep access until the period ends.");
    } catch (e) { setError(errorText(e)); } finally { setBusy(null); }
  };

  // One refund policy on this page: the manual rule when WhatsApp and UPI pay is on, otherwise the card wording.
  const refundText = config.manualPay?.enabled ? config.manualPay.refundPolicy : config.refund.text;
  const manualPlan = sub?.provider === "manual";
  const couponPlan = sub?.provider === "launch";
  const endsLine = manualPlan ? `Manual plan, does not renew, ends on ${fmtDate(sub?.periodEnd)}` : couponPlan ? `Free coupon access, ends ${fmtDate(sub?.periodEnd)}` : null;

  const packFull = !!credits && credits.packBalance + config.creditPack.credits > config.creditPack.maxBalance;

  const action = (p: (typeof config.plans)[number]) => {
    if (off) return <button type="button" className="hx-pill block quiet" disabled>Payments are not switched on yet</button>;
    if (current === p.id && sub?.cancelAtPeriodEnd) return <button type="button" className="hx-pill block quiet" disabled>Ends at period end</button>;
    if (current === p.id) return <button type="button" className="hx-pill block quiet" disabled>Your current plan</button>;
    if (current && RANK[p.id] < RANK[current]) return <button type="button" className="hx-pill block quiet" disabled>To switch down, stop renewal first</button>;
    const verb = current ? "Upgrade to" : "Choose";
    return (
      <button type="button" className={`hx-pill block ${p.id === "plus" ? "" : "quiet"}`} disabled={busy !== null || !user} onClick={() => buyPlan(p.id)} data-t={`plans-choose-${p.id}`}>
        {busy === p.id ? <span className="hx-spin" aria-hidden /> : null} {verb} {p.name}{payLabel}
      </button>
    );
  };

  const support = supportAddress(config);

  return (
    <AppFrame labelledBy="plans-title">
      <div className="page-head">
        <h1 id="plans-title">Plans and payment</h1>
        <p className="lead">
          {sub ? `You are on ${sub.planName}. ${endsLine ?? (sub.cancelAtPeriodEnd ? `It ends on ${fmtDate(sub.periodEnd)}.` : sub.autoRenews ? `It renews each month, next on ${fmtDate(sub.periodEnd)}.` : `It does not renew. Access until ${fmtDate(sub.periodEnd)}.`)}`
            : "You do not have a plan yet. Alerts and AI tools start once a plan is active."}
        </p>
        {sub?.autoRenews && !sub.cancelAtPeriodEnd && (
          <div><button type="button" className="hx-pill quiet small" onClick={() => setAskCancel(true)} disabled={busy !== null} data-t="plans-stop-renewal">Stop renewal</button></div>
        )}
      </div>

      {testMode && <p className="hx-notice"><b>{TEST}.</b> Payments are simulated. Nothing is charged to any card or UPI.</p>}
      {off && <p className="hx-notice warn">Payments are not switched on yet. Please check back soon.</p>}
      {notice && <p className="hx-notice ok" role="status">{notice}</p>}
      <ErrorLine msg={error} />

      <section className="hx-stack" aria-label="Monthly plans">
        <PlanCards plans={config.plans} action={action} featuredId="plus" />
        <p className="hx-hint">
          Billed monthly. Basic includes {config.trialCredits.credits} AI credits once, valid {config.trialCredits.days} days. Plus includes {config.plusMonthCredits} AI credits each billing month. Unused credits do not carry over.
        </p>
      </section>

      <div className="more-list">
        <More title="Have a coupon?" hint="Free Plus for 30 days" id="coupon" open={location.hash === "#coupon"} t="plans-coupon">
          <CouponBox />
        </More>

        {config.manualPay?.enabled && (
          <More title="Pay by WhatsApp and UPI" hint="For people in India" t="plans-upi">
            <ManualPayPanel config={config} live={live} />
          </More>
        )}

        <More id="credits" title="Extra AI credits" hint={`${config.creditPack.credits} credits for ${rupees(config.creditPack.pricePaise)}, one time`} t="plans-pack">
          <PackFacts config={config} />
          <CreditsLine credits={credits} />
          {!live && <p className="hx-notice">The pack needs an active Basic or Plus plan.</p>}
          {packFull && <p className="hx-notice warn">Your pack balance is near the {config.creditPack.maxBalance} credit limit. Use some credits first.</p>}
          <div>
            <button type="button" className="hx-pill quiet" disabled={off || !live || packFull || busy !== null} onClick={buyPack} data-t="plans-buy-pack">
              {busy === "pack" ? <span className="hx-spin" aria-hidden /> : null} Buy the pack, {rupees(config.creditPack.pricePaise)}{payLabel}
            </button>
          </div>
        </More>

        <More title="Payments and receipts" hint={billing ? (billing.payments.length ? `${billing.payments.length} so far` : "No payments yet") : undefined}>
          <p><Link className="hx-link" to="/receipts" data-t="plans-receipts">Open my receipts</Link></p>
          {!billing && !error && <Loading label="Loading payments" />}
          {billing && billing.payments.length > 0 && (
            <div className="hx-dl">
              {billing.payments.map((p) => (
                <div key={p.id}><span>{fmtDate(p.at)}</span><span>{rupees(p.amountPaise)}, {p.status === "captured" ? "Paid" : p.status}{p.id.startsWith("mockpay_") ? " (test)" : ""}</span></div>
              ))}
            </div>
          )}
          <p className="hx-hint">Help with a payment: email <a href={`mailto:${support}`}>{support}</a> with the date and amount.</p>
        </More>

        <More title="Billing, delivery and refunds">
          <BillingFacts config={config} />
          <p className="hx-notice"><b>Refund rule.</b> {refundText}</p>
          <p><Link className="hx-link" to="/refunds">Full refund and cancellation policy</Link></p>
        </More>
      </div>

      {askCancel && (
        <ConfirmDialog
          title="Stop renewal?"
          body={<>You keep your plan until {fmtDate(sub?.periodEnd)}. After that it does not renew, and nothing more is charged. AI credits already bought are not affected.</>}
          confirmLabel="Stop renewal"
          danger
          busy={busy === "cancel"}
          onConfirm={stopRenewal}
          onCancel={() => setAskCancel(false)}
        />
      )}
    </AppFrame>
  );
}
