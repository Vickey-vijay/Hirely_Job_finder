import type { ReactNode } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { useAccount } from "../account";
import { useAuth } from "../auth";
import { rupees, type Plan, type PublicConfig } from "../api";
import { Brand } from "./app";

/** Where billing and help emails go. The address comes from server settings; the domain address is the fallback. */
export const supportAddress = (config: PublicConfig | null | undefined) =>
  config?.business?.contactEmail || config?.supportEmail || "support@getmedeployed.in";

/** Header and footer for pages anyone can open. On the admin site only the brand and sign-in show. */
export function PublicFrame({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { config } = useAccount();
  const { pathname } = useLocation();
  const adminSite = !!config?.site?.onAdminHost;
  return (
    <>
      <a href="#main" className="skip">Skip to content</a>
      <header className="top">
        <Brand to="/">{adminSite ? "Get Me Deployed admin" : "Get Me Deployed"}</Brand>
        <nav className="nav" aria-label="Site">
          {!adminSite && <NavLink to="/pricing" data-t="nav-pricing">Pricing</NavLink>}
          {user
            ? <NavLink to="/jobs" data-t="nav-my-jobs">My jobs</NavLink>
            : pathname !== "/login" && <NavLink to="/login" data-t="nav-signin">Sign in</NavLink>}
        </nav>
      </header>
      <main id="main" tabIndex={-1} className="hx-main">{children}</main>
      {!adminSite && <Footer />}
    </>
  );
}

export function Footer() {
  const { config } = useAccount();
  const email = supportAddress(config);
  return (
    <footer className="foot">
      <Link to="/pricing">Pricing</Link>
      <Link to="/terms">Terms</Link>
      <Link to="/privacy">Privacy</Link>
      <Link to="/refunds">Refunds</Link>
      <Link to="/contact">Contact</Link>
      <Link to="/about">About</Link>
      <p>Help: <a href={`mailto:${email}`}>{email}</a></p>
    </footer>
  );
}

/** Plan choices from /api/public/config. Used on the landing page, the pricing page and the plans page. */
export function PlanCards({ plans, action, featuredId, full = true }: {
  plans: Plan[]; action?: (p: Plan) => ReactNode; featuredId?: string; full?: boolean;
}) {
  return (
    <div className="hx-plans">
      {plans.map((p) => (
        <article key={p.id} className={`hx-plan ${featuredId === p.id ? "featured" : ""}`} aria-labelledby={`plan-${p.id}`}>
          <div className="hx-stack tight">
            <h3 id={`plan-${p.id}`} className="hx-h2">{p.name}</h3>
            <p className="hx-price">{rupees(p.pricePaise)} <small>a month</small></p>
            <p className="hx-sub">{p.tagline}</p>
          </div>
          {full && <ul className="ticks">{p.features.map((f) => <li key={f}>{f}</li>)}</ul>}
          {action && action(p)}
        </article>
      ))}
    </div>
  );
}

/** What the AI credit pack is, and what a credit buys. */
export function PackFacts({ config }: { config: PublicConfig }) {
  const p = config.creditPack;
  const c = config.creditCosts;
  return (
    <div className="hx-stack tight">
      <p><b>{p.name}: {rupees(p.pricePaise)}, one time.</b> {p.credits} AI credits, valid {p.validDays} days from purchase. Needs an active Basic or Plus plan. It never renews.</p>
      <p className="hx-hint"><b>AI tools are coming soon.</b> One resume check will use {c.resumeCheck} credits, one tailored resume {c.tailor}, one best-jobs pick {c.bestJobs}, one chat message {c.chatShort} or {c.chatLong}.</p>
    </div>
  );
}
