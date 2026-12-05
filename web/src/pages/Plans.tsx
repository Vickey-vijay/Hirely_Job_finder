import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { api, errorText, fmtDate, loadRazorpay, rupees, type PlanId, type Subscription } from "../api";
import { useAccount } from "../account";
import { useAuth } from "../auth";
import { AppFrame, ConfirmDialog, CreditsSummary, ErrorLine, Loading, useApp } from "../components/app";
import { BundleNote, PackCard, PlanCards } from "../components/public";
import { CouponBox, ManualPayPanel } from "../components/launch";

const RANK: Record<PlanId, number> = { basic: 0, plus: 1 };
const TEST = "Test payment, no money";

/** Plans and payment. Money only moves through Razorpay; in test mode (testPayments) nothing is charged. */
export default function Plans() {
  const { config, account, refresh } = useAccount();
  const { user } = useAuth();
  const { say, toast, refreshCredits, credits } = useApp();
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

  if (!config || !account) return <AppFrame variant="wide"><Loading label="Loading plans" /></AppFrame>;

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
        say("cheer", "Your plan is on. Let's see your jobs.");
        return;
      }
      await loadRazorpay();
      const rz = new window.Razorpay!({
        key: co.keyId,
        ...(co.mode === "subscription" ? { subscription_id: co.subscriptionId } : { order_id: co.orderId, amount: co.amountPaise, currency: "INR" }),
        name: config.business.name || "Get Me Deployed",
        description: `${co.planName} plan, ${rupees(co.amountPaise)} a month, GST included`,
        prefill: co.prefill,
        theme: { color: "#2f2f2f" },
        modal: { ondismiss: () => { setBusy(null); toast("Payment cancelled. Nothing was charged."); } },
        handler: (r: Record<string, string>) => {
          finish("plan", r).then(() => { setNotice(`Your ${co.planName} plan is active.`); say("happy", "Thank you. Your plan is on."); })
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
        say("cheer", "Credits added. Take your time with them.");
        return;
      }
      await loadRazorpay();
      const rz = new window.Razorpay!({
        key: co.keyId,
        order_id: co.orderId,
        amount: co.amountPaise,
        currency: "INR",
        name: config.business.name || "Get Me Deployed",
        description: `${config.creditPack.name}, ${rupees(co.amountPaise)} one time, GST included`,
        theme: { color: "#2f2f2f" },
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
    if (off) return <button type="button" className="hx-press hx-pill block" disabled>Payments are not switched on yet</button>;
    if (current === p.id && sub?.cancelAtPeriodEnd) return <button type="button" className="hx-press hx-pill block" disabled>Ends at period end</button>;
    if (current === p.id) return <button type="button" className="hx-press hx-pill block" disabled>Your current plan</button>;
    if (current && RANK[p.id] < RANK[current]) return <button type="button" className="hx-press hx-pill block" disabled>To switch down, stop renewal first</button>;
    const verb = current ? "Upgrade to" : "Choose";
    return (
      <button type="button" className={`hx-press hx-pill block ${busy === p.id ? "is-busy" : ""}`} disabled={busy !== null || !user} onClick={() => buyPlan(p.id)}>
        {busy === p.id ? <span className="hx-spin" aria-hidden /> : null} {verb} {p.name}{payLabel}
      </button>
    );
  };

  return (
    <AppFrame variant="wide">
      <main className="hx-main" aria-labelledby="plans-title">
        <header>
          <h1 id="plans-title" className="hx-h1">Plans and payment</h1>
        </header>

        {testMode && <div className="hx-notice test"><b>{TEST}.</b> Your payments are simulated for testing. Nothing is charged to any card or UPI.</div>}
        {off && <div className="hx-notice warn">Payments are not switched on yet. You can read the plans now. Please check back soon.</div>}
        {notice && <div className="hx-notice ok" role="status">{notice}</div>}
        <ErrorLine msg={error} />

        <section className="hx-stack" aria-labelledby="cur-title">
          <h2 id="cur-title" className="hx-h2">Your plan</h2>
          {sub ? (
            <div className="hx-card plain hx-dl" style={{ padding: "4px 18px" }}>
              <div><span>Plan</span><span>{sub.planName}</span></div>
              <div><span>Status</span><span>{sub.cancelAtPeriodEnd ? "Ends at the end of this period" : "Active"}</span></div>
              <div><span>{sub.autoRenews ? "Renews on" : "Access until"}</span><span>{fmtDate(sub.periodEnd)}</span></div>
              <div><span>Renewal</span><span>{endsLine ?? (sub.autoRenews ? "Automatic each month" : "Does not renew automatically")}</span></div>
            </div>
          ) : (
            <p className="hx-sub">You do not have a plan yet. Choose one below. Your alerts and AI features start once a plan is active.</p>
          )}
          {sub?.autoRenews && !sub.cancelAtPeriodEnd && (
            <div><button type="button" className="hx-press hx-pill quiet small" onClick={() => setAskCancel(true)} disabled={busy !== null}>Stop renewal</button></div>
          )}
        </section>

        <section className="hx-stack" aria-labelledby="choose-title">
          <h2 id="choose-title" className="hx-h2">Monthly plans</h2>
          <PlanCards plans={config.plans} action={action} testLabel={testMode} featuredId="plus" />
          <p className="hx-hint">
            Basic gives you {config.trialCredits.credits} AI credits once, valid {config.trialCredits.days} days. Plus gives you {config.plusMonthCredits} AI credits each billing month. Unused credits do not carry over.
          </p>
          <BundleNote config={config} />
        </section>

        <section className="hx-stack" aria-labelledby="pack-title">
          <h2 id="pack-title" className="hx-h2">AI credits pack</h2>
          <PackCard config={config} />
          {credits && credits.granted > 0 && <div className="hx-card plain"><CreditsSummary credits={credits} /></div>}
          {!live && <p className="hx-notice">The pack needs an active Basic or Plus plan.</p>}
          {packFull && <p className="hx-notice warn">Your pack balance is near the {config.creditPack.maxBalance} credit limit, so another pack would go over it. Use some credits first.</p>}
          <div>
            <button type="button" className={`hx-press hx-pill ${busy === "pack" ? "is-busy" : ""}`}
              disabled={off || !live || packFull || busy !== null}
              onClick={buyPack}>
              {busy === "pack" ? <span className="hx-spin" aria-hidden /> : null} Buy the pack, {rupees(config.creditPack.pricePaise)}{payLabel}
            </button>
          </div>
        </section>

        <ManualPayPanel config={config} live={live} />
        <CouponBox />

        <section className="hx-stack" aria-labelledby="refund-title">
          <h2 id="refund-title" className="hx-h2">Refunds</h2>
          <p className="hx-sub">{refundText}</p>
          <p className="hx-hint"><Link className="hx-link" to="/refunds">Full refund and cancellation policy</Link></p>
        </section>

        <section className="hx-stack" aria-labelledby="hist-title">
          <h2 id="hist-title" className="hx-h2">Payments</h2>
          <p className="hx-hint"><Link className="hx-link" to="/receipts">Open my receipts</Link></p>
          {!billing && !error && <Loading label="Loading payments" />}
          {billing && billing.payments.length === 0 && <p className="hx-sub">No payments yet.</p>}
          {billing && billing.payments.length > 0 && (
            <div className="hx-card plain hx-dl" style={{ padding: "4px 18px" }}>
              {billing.payments.map((p) => (
                <div key={p.id}><span>{fmtDate(p.at)}</span><span>{rupees(p.amountPaise)} &middot; {p.status === "captured" ? "Paid" : p.status}{p.id.startsWith("mockpay_") ? " (test)" : ""}</span></div>
              ))}
            </div>
          )}
          <p className="hx-hint">Need help with a payment? Email <a className="hx-link" href={`mailto:${config.supportEmail}`}>{config.supportEmail || "support"}</a> with the date and amount.</p>
        </section>
      </main>

      {askCancel && (
        <ConfirmDialog
          title="Stop renewal?"
          body={<>You keep your plan until {fmtDate(sub?.periodEnd)}. After that it does not renew, and nothing more is charged. AI credits already bought are not affected by this.</>}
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
