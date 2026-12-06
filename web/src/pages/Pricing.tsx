import { Link } from "react-router-dom";
import { useAccount } from "../account";
import { useAuth } from "../auth";
import { rupees, type PublicConfig } from "../api";
import { Loading } from "../components/app";
import { PackFacts, PlanCards, PublicFrame, supportAddress } from "../components/public";

/** True when online card payment (Razorpay) is switched on. */
export const cardLive = (c: PublicConfig) => c.billingMode === "subscription" || c.billingMode === "pass";

/** Billing period, renewal, delivery, cancellation and refund, in the same words everywhere. */
export function BillingFacts({ config }: { config: PublicConfig }) {
  const email = supportAddress(config);
  const upi = !!config.manualPay?.enabled;
  return (
    <dl className="hx-doc hx-stack">
      <div><dt><b>Billing period</b></dt><dd>Basic and Plus are billed for one month at a time. The AI credits pack is paid once.</dd></div>
      <div>
        <dt><b>Renewal</b></dt>
        <dd>
          {config.billingMode === "pass"
            ? "A card payment buys one month. It does not renew automatically."
            : `A monthly card plan renews automatically every month until you stop it.${cardLive(config) ? "" : " Card payment is not open yet."}`}
          {upi ? " A plan paid by WhatsApp and UPI does not renew by itself." : ""} The AI pack never renews.
        </dd>
      </div>
      <div>
        <dt><b>Delivery</b></dt>
        <dd>This is an online service; nothing is shipped. After an online payment your plan or credits show in your account instantly.{upi ? " With WhatsApp and UPI, we switch it on by hand after we see your payment." : ""}</dd>
      </div>
      <div><dt><b>Cancellation</b></dt><dd>Stop renewal any time in Account, under Plans and payment. You keep access until the period you paid for ends.</dd></div>
      <div>
        <dt><b>Refunds</b></dt>
        <dd>Approved refunds reach your original payment method within 5 to 7 working days. Ask at <a href={`mailto:${email}`}>{email}</a>. <Link to="/refunds">Read when a refund is given</Link>.</dd>
      </div>
      <div><dt><b>No guarantee</b></dt><dd>We do not guarantee a job, an interview or a number of matches.</dd></div>
    </dl>
  );
}

export default function Pricing() {
  const { user } = useAuth();
  const { config } = useAccount();
  return (
    <PublicFrame>
      <div className="page-head">
        <h1>Pricing</h1>
        <p className="lead">Two monthly plans. Prices in Indian rupees, no extra charges.</p>
      </div>
      {!config && <Loading label="Loading prices" />}
      {config && (
        <>
          <PlanCards plans={config.plans} />
          <div><Link className="hx-pill" to={user ? "/plans" : "/login"} data-t="pricing-choose">{user ? "Choose a plan" : "Sign in to choose a plan"}</Link></div>
          <section className="section" aria-labelledby="extra-title">
            <h2 id="extra-title">Extra AI credits (optional)</h2>
            <PackFacts config={config} />
            <p className="hx-hint">
              Basic includes {config.trialCredits.credits} AI credits once, valid {config.trialCredits.days} days. Plus includes {config.plusMonthCredits} AI credits each billing month. Unused plan credits do not carry over.
              The first payment for Basic is {rupees(config.plans.find((p) => p.id === "basic")?.pricePaise ?? 9900)}; the pack is a separate payment.
            </p>
          </section>
          <section className="section" aria-labelledby="bill-title">
            <h2 id="bill-title">Billing, delivery and refunds</h2>
            <BillingFacts config={config} />
          </section>
        </>
      )}
    </PublicFrame>
  );
}
