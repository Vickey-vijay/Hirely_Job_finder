import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { useAccount } from "../account";
import { useAuth } from "../auth";
import { rupees, type Plan, type PublicConfig } from "../api";

/** Header and footer for pages anyone can open. On the admin site only the brand and sign-in show. */
export function PublicFrame({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  const { user } = useAuth();
  const { config } = useAccount();
  const adminSite = !!config?.site?.onAdminHost;
  return (
    <div className="hx hx-public">
      <div className="hx-site" style={wide ? { width: "min(1180px, calc(100% - 32px))" } : undefined}>
        <header className="hx-topnav">
          <Link to="/" className="hx-brand"><i aria-hidden />{adminSite ? "Get Me Deployed admin" : "Get Me Deployed"}</Link>
          <nav className="hx-navlinks" aria-label="Site">
            {!adminSite && <Link to="/pricing">Pricing</Link>}
            {!adminSite && <Link to="/about">About</Link>}
            {user
              ? <Link to="/jobs" className="hx-pill small">Open my jobs</Link>
              : <Link to="/login" className="hx-pill small">Sign in</Link>}
          </nav>
        </header>
        <main>{children}</main>
        {!adminSite && <Footer />}
      </div>
    </div>
  );
}

export function Footer() {
  return (
    <footer className="hx-foot">
      <Link to="/about">About</Link>
      <Link to="/pricing">Pricing</Link>
      <Link to="/terms">Terms</Link>
      <Link to="/privacy">Privacy</Link>
      <Link to="/refunds">Refunds</Link>
      <Link to="/contact">Contact</Link>
    </footer>
  );
}

/** Plan cards from /api/public/config. Used on the landing page, the pricing page and the plans page. */
export function PlanCards({ plans, action, testLabel = false, featuredId }: {
  plans: Plan[]; action?: (p: Plan) => ReactNode; testLabel?: boolean; featuredId?: string;
}) {
  return (
    <div className="hx-plans">
      {plans.map((p) => (
        <article key={p.id} className={`hx-plan ${featuredId === p.id ? "featured" : ""}`} aria-labelledby={`plan-${p.id}`}>
          <h3 id={`plan-${p.id}`} className="hx-h2">{p.name}</h3>
          <p className="hx-sub" style={{ color: "inherit" }}>{p.tagline}</p>
          <div className="hx-price">{rupees(p.pricePaise)} <small>a month</small></div>
          <ul>{p.features.map((f) => <li key={f}>{f}</li>)}</ul>
          {action && action(p)}
          {testLabel && <span className="hx-badge" style={{ justifySelf: "start" }}>Test payment, no money</span>}
        </article>
      ))}
    </div>
  );
}

/** The bundle explanation: state both parts so nobody is surprised. */
export function BundleNote({ config }: { config: PublicConfig }) {
  const basic = config.plans.find((p) => p.id === "basic");
  const pack = config.creditPack;
  if (!basic) return null;
  return (
    <div className="hx-notice">
      <b>Two separate payments.</b> Basic is {rupees(basic.pricePaise)} for the first month, then renews at {rupees(basic.pricePaise)} a month. The AI pack is {rupees(pack.pricePaise)} one time, and it does not renew.
    </div>
  );
}

export function PackCard({ config }: { config: PublicConfig }) {
  const p = config.creditPack;
  return (
    <div className="hx-card" style={{ display: "grid", gap: 10 }}>
      <h3 className="hx-h2">{p.name}</h3>
      <p className="hx-sub">{rupees(p.pricePaise)} one time. {p.credits} AI credits, valid {p.validDays} days from purchase. Needs an active Basic or Plus plan. It never renews.</p>
      <p className="hx-hint">Credits are spent on: resume check and Build Score ({config.creditCosts.resumeCheck}), tailored resume ({config.creditCosts.tailor}), best-jobs pick ({config.creditCosts.bestJobs}), chat ({config.creditCosts.chatShort} or {config.creditCosts.chatLong}).</p>
    </div>
  );
}

export function usePublicConfig(): PublicConfig | null {
  return useAccount().config;
}
